//! Everglide SparkLink v2. See PROTOCOL.md for packet layout and verification.
mod extras;
use super::{AdvancedSpec, Change, CodeChange, Command, RATES, SensorPreset, Transport, curves};
use crate::{Board, Capabilities, Key, Led, Light, Result, Snapshot, Strip, Travel};
use serde_json::{Value, json};

type Frame = [u8; 64];

pub(super) fn capabilities(protocol_minor: u8, effects: u8) -> Capabilities {
    Capabilities {
        actuation: true,
        rapid_trigger: true,
        interval_trigger: protocol_minor >= 3,
        dead_zones: true,
        remap: true,
        lighting: effects > 0,
        live_depth: true,
    }
}

const STALE: &str = "Профиль или настройки изменились. Считайте данные заново.";
const INVALID: &str = "Недопустимые параметры. Проверьте ход клавиш и мёртвые зоны.";
const VERIFY: &str = "Клавиатура не подтвердила изменение. Считайте настройки заново.";

#[derive(PartialEq)]
struct State {
    view: Snapshot,
    // Keep the original sensor identity and calibration state for every edit.
    device: Frame,
    sensors: Vec<Frame>,
    palette: Frame,
    strip_palette: Frame,
}

pub(super) struct SparkLink<T> {
    board: Board,
    io: T,
    state: Option<State>,
    macro_cache: Option<(u8, u8, super::MacroSlot)>,
    calibrating: bool,
}

fn word(f: &Frame, i: usize) -> u16 {
    u16::from_le_bytes([f[i], f[i + 1]])
}

fn travel(f: &Frame) -> Travel {
    Travel {
        mode: f[4],
        press: word(f, 5),
        release: word(f, 7),
        first: word(f, 9),
        down: word(f, 11),
        up: word(f, 13),
        top: word(f, 15),
        bottom: word(f, 17),
    }
}

fn lighting(f: &Frame) -> Light {
    Light {
        power: f[4],
        effect: f[5],
        brightness: f[6],
        speed: f[7],
        direction: f[8],
        slot: f[9],
    }
}

fn colors(f: &Frame) -> [[u8; 3]; 8] {
    std::array::from_fn(|i| {
        let o = 4 + i * 4;
        [f[o + 2], f[o + 1], f[o]]
    })
}

fn version(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(u8::to_string)
        .collect::<Vec<_>>()
        .join(".")
}

fn report(bytes: &[u8]) -> Frame {
    let mut out = [0; 64];
    out[..bytes.len()].copy_from_slice(bytes);
    out
}

// SU66 Max acknowledges writes before the new LED page becomes readable.
// Only reads are retried. Never repeat a write or a flash commit.
#[cfg(not(target_arch = "wasm32"))]
async fn settle(ms: u32) {
    std::thread::sleep(std::time::Duration::from_millis(ms.into()));
}
#[cfg(target_arch = "wasm32")]
async fn settle(ms: u32) {
    use wasm_bindgen::prelude::*;
    #[wasm_bindgen]
    extern "C" {
        #[wasm_bindgen(js_name = setTimeout)]
        fn schedule(callback: &js_sys::Function, delay: u32) -> JsValue;
    }
    let delay = js_sys::Promise::new(&mut |f, _| {
        schedule(&f, ms);
    });
    let _ = wasm_bindgen_futures::JsFuture::from(delay).await;
}
fn read_led(bytes: &[u8; 4]) -> Led {
    // In effect mode the device returns the instantaneous animation frame.
    // Only a live override owns its RGB bytes.
    let custom = bytes[3] == 0xff;
    let [b, g, r] = if custom {
        [bytes[0], bytes[1], bytes[2]]
    } else {
        [0; 3]
    };
    Led { r, g, b, custom }
}

impl<T: Transport> SparkLink<T> {
    pub fn new(board: Board, io: T) -> Self {
        Self {
            board,
            io,
            state: None,
            macro_cache: None,
            calibrating: false,
        }
    }

    async fn send(&mut self, request: &[u8], echo: usize) -> Result<Frame> {
        let answer = self.io.exchange(0, &report(request)).await?;
        if answer.len() != 64 || answer[..echo] != request[..echo] {
            return Err(format!(
                "Неожиданный ответ USB на {:02X} {:02X}. Переподключите клавиатуру.",
                request[0], request[1]
            ));
        }
        Ok(answer.try_into().unwrap())
    }

    async fn get(&mut self, request: &[u8]) -> Result<Frame> {
        self.send(request, request.len()).await
    }

    async fn identify(&mut self) -> Result<Frame> {
        let info = self.get(&[1, 2]).await?;
        if info[2] != 1 || info[4..8] != self.board.board_id.to_be_bytes() || info[16] != 0 {
            return Err("Неизвестная ревизия или клавиатура в режиме загрузчика.".into());
        }
        Ok(info)
    }

    async fn active(&mut self) -> Result<u8> {
        Ok(self.get(&[2, 3, 1]).await?[3])
    }

    // 02 0A = two banks on a shared colour bus. Only 02 12 advertises
    // independently addressable north/south frames (family 13 hex).
    async fn banks(&mut self) -> (bool, Option<bool>) {
        if !self.get(&[2, 10, 0]).await.is_ok_and(|f| f[3] == 1) {
            return (false, None);
        }
        if !self.get(&[2, 18, 0]).await.is_ok_and(|f| f[3] == 1) {
            return (true, None);
        }
        let enabled = self
            .get(&[19, 7, 1])
            .await
            .ok()
            .filter(|f| f[3] <= 1)
            .map(|f| f[3] == 1);
        (true, enabled)
    }

    // Read the volatile RGB frame only on request. Never cache this as an override.
    async fn light_frame(&mut self, area: u8) -> Result<Value> {
        let view = &self.state.as_ref().ok_or(STALE)?.view;
        let count = match area {
            0 if view.capabilities.lighting => view.leds.len(),
            2 => view.lower.as_ref().ok_or(INVALID)?.len(),
            1 => view.strip.as_ref().ok_or(INVALID)?.leds.len(),
            _ => return Err(INVALID.into()),
        };
        let (family, id) = if area != 1 && view.lower.is_some() {
            (19, u8::from(area == 2))
        } else {
            (5, area)
        };
        let mut rgb = Vec::with_capacity(count);
        for page in 0..count.div_ceil(15) {
            let data = self.get(&[family, 3, id, page as u8]).await?;
            for [b, g, r, _] in data[4..].as_chunks::<4>().0.iter().take(count - rgb.len()) {
                rgb.push([*r, *g, *b]);
            }
        }
        Ok(json!(rgb))
    }

    async fn read_zone(&mut self, area: u8, count: usize) -> Result<(Light, Frame, Vec<Led>)> {
        let base = lighting(&self.get(&[5, 1, area, 0]).await?);
        if base.slot >= 8 {
            return Err("Неизвестная палитра подсветки.".into());
        }
        let palette = self.get(&[5, 1, area, 1]).await?;
        let leds = self.pixels(5, area, count).await?;
        Ok((base, palette, leds))
    }
    async fn pixels(&mut self, family: u8, area: u8, count: usize) -> Result<Vec<Led>> {
        let mut leds = Vec::with_capacity(count);
        for page in 0..count.div_ceil(15) {
            let data = self.get(&[family, 3, area, page as u8]).await?;
            let remaining = count - leds.len();
            leds.extend(
                data[4..]
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .take(remaining)
                    .map(read_led),
            );
        }
        Ok(leds)
    }

    async fn read(&mut self) -> Result<State> {
        let device = self.identify().await?;
        let v = self.get(&[1, 1]).await?;
        if v[2] != 1 {
            return Err("Эта версия протокола не поддерживается.".into());
        }
        let count = self.get(&[2, 3, 0]).await?[3];
        let profile = self.active().await?;
        if !(1..=16).contains(&count) || profile >= count {
            return Err("Не удалось прочитать список профилей.".into());
        }
        let mut profiles = Vec::new();
        for index in 0..count {
            let f = self.get(&[2, 3, 3, index]).await?;
            let name: String = String::from_utf8_lossy(&f[4..36])
                .chars()
                .take_while(|c| *c != '\0' && *c != '\u{fffd}')
                .filter(|c| !c.is_control())
                .collect();
            profiles.push(if name.trim().is_empty() {
                format!("Профиль {}", index + 1)
            } else {
                name
            });
        }
        let available = self.get(&[2, 5, 0]).await?;
        let mut rates = Vec::new();
        if let Some(list) = available.get(4..4 + usize::from(available[3])) {
            for &i in list {
                if let Some(&hz) = RATES.get(usize::from(i))
                    && !rates.contains(&hz)
                {
                    rates.push(hz);
                }
            }
        }
        let rate = self.get(&[2, 5, 1]).await?[3];
        let hz = RATES.get(rate as usize).copied().unwrap_or(0);
        let step = u16::from(self.get(&[2, 12, 0]).await?[3]).max(1);
        let system_mode = self.get(&[2, 4, 1]).await?[3];
        let switch_writable = v[3] >= 1 && self.get(&[2, 7, 0]).await.is_ok_and(|f| f[3] == 0);
        let areas = self.get(&[2, 8, 0]).await?;
        let shape = |id: u8| {
            areas[4..]
                .as_chunks::<4>()
                .0
                .iter()
                .take(usize::from(areas[3]))
                .find(|a| a[0] == id)
        };
        let effects = shape(0).map_or(0, |a| a[1]);
        let capabilities = capabilities(v[3], effects);
        let (light, palette, mut leds) = if capabilities.lighting {
            self.read_zone(0, 126).await?
        } else {
            (lighting(&[0; 64]), [0; 64], Vec::new())
        };
        let (double_led, split_enabled) = if capabilities.lighting {
            self.banks().await
        } else {
            (false, None)
        };
        let lower = if split_enabled == Some(true) {
            leds = self.pixels(19, 0, 126).await?;
            Some(self.pixels(19, 1, 126).await?)
        } else {
            None
        };
        let mut strip_palette = [0; 64];
        let mut strip = None;
        if let Some(area) = shape(1)
            && area[1] > 0
            && area[2] == 1
            && (1..=126).contains(&area[3])
        {
            let (light, pal, leds) = self.read_zone(1, area[3] as usize).await?;
            strip_palette = pal;
            strip = Some(Strip {
                light,
                palette: colors(&pal),
                effects: area[1],
                leds,
            });
        }
        let layout = self.board.layout();
        let mut keys = Vec::with_capacity(layout.len());
        let mut sensors = Vec::with_capacity(layout.len());
        let mut layers = vec![vec![0u16; layout.len()]; 4];
        for row in layout[0].row..=5 {
            let style = self.get(&[3, 5, row]).await?;
            let codes = self.get(&[3, 1, 0, row]).await?;
            let codes1 = self.get(&[3, 1, 1, row]).await?;
            let codes2 = self.get(&[3, 1, 2, row]).await?;
            let codes3 = self.get(&[3, 1, 3, row]).await?;
            for (index, &pos) in layout.iter().enumerate().filter(|(_, p)| p.row == row) {
                let col = usize::from(pos.col);
                if word(&style, 3 + 2 * col) & 15 == 0 {
                    return Err(format!(
                        "Раскладка платы не совпадает с {}.",
                        self.board.name
                    ));
                }
                let code = word(&codes, 4 + 2 * col);
                layers[0][index] = code;
                layers[1][index] = word(&codes1, 4 + 2 * col);
                layers[2][index] = word(&codes2, 4 + 2 * col);
                layers[3][index] = word(&codes3, 4 + 2 * col);
                let f = self.get(&[4, 1, row, pos.col]).await?;
                let range = match word(&f, 23) {
                    0 => 4000,
                    n => n.min(4000),
                };
                keys.push(Key {
                    pos,
                    code,
                    travel: travel(&f),
                    range,
                    axis: Some(word(&f, 21)),
                    coefficient: Some(word(&f, 25)),
                    curve: curves::identify(word(&f, 23), word(&f, 25), word(&f, 21)),
                    mappable: code != 0xf101 && pos.original != 0xf101,
                });
                sensors.push(f);
            }
        }
        if self.active().await? != profile {
            return Err(STALE.into());
        }
        let view = Snapshot {
            board: self.board,
            capabilities,
            switch_writable,
            strip,
            double_led,
            split_enabled,
            lower,
            pad: None,
            firmware: version(&device[8..12]),
            protocol: version(&v[2..6]),
            profile,
            profiles,
            hz,
            rates,
            step,
            keys,
            light,
            effects,
            palette: colors(&palette),
            system_mode,
            layers,
            leds,
        };
        Ok(State {
            view,
            device,
            sensors,
            palette,
            strip_palette,
        })
    }

    async fn depth(&mut self) -> Result<Value> {
        let layout = self.board.layout();
        let mut values = Vec::with_capacity(layout.len());
        for row in layout[0].row..=5 {
            let raw = self.get(&[4, 3, 1, row]).await?;
            for key in layout.iter().filter(|p| p.row == row) {
                values.push(word(&raw, 4 + 2 * usize::from(key.col)));
            }
        }
        Ok(json!(values))
    }

    pub async fn execute(&mut self, cmd: Command) -> Result<Value> {
        if self.calibrating
            && !matches!(&cmd, Command::CalibrateRead | Command::CalibrateStop { .. })
        {
            return Err("Сначала завершите или отмените калибровку.".into());
        }
        if !matches!(
            &cmd,
            Command::MacroSet { .. }
                | Command::MacroRead { .. }
                | Command::Depth
                | Command::ActiveProfile
        ) {
            self.macro_cache = None;
        }
        let mut expected_profile = None;
        match cmd {
            Command::LightFrame { area } => return self.light_frame(area).await,
            Command::OptionsRead => return Ok(json!(self.options().await?)),
            Command::OptionsSet {
                profile,
                before,
                next,
            } => return self.set_options(profile, before, next).await,
            Command::MacroRead { slot } => return self.read_slot(slot).await,
            Command::MacroSet {
                profile,
                slot,
                data,
            } => return self.set_slot(profile, slot, data).await,
            Command::ActiveProfile => {
                return Ok(json!({"profile": self.active().await?}));
            }
            Command::Read => {
                self.state = None;
            }
            Command::Depth => {
                if self.state.is_none() {
                    return Err(STALE.into());
                }
                return self.depth().await;
            }
            Command::Rate { hz } => {
                let before = self.state.as_ref().ok_or(STALE)?;
                if !before.view.rates.contains(&hz) || before.view.hz == hz {
                    return Err("Выберите доступную частоту опроса.".into());
                }
                let index = RATES.iter().position(|r| *r == hz).ok_or(INVALID)? as u8;
                let before = self.state.take().unwrap();
                if before != self.read().await? {
                    return Err(STALE.into());
                }
                // The device can re-enumerate before the reply. Never retry this
                // write. The caller must reopen it and verify the observed Hz.
                let reply = self.send(&[2, 5, 2, index], 2).await;
                return Ok(json!({"reconnect":true,"ack":reply.is_ok()}));
            }
            Command::SplitLighting { enabled } => {
                self.check_snapshot().await?;
                if self.state.as_ref().ok_or(STALE)?.view.split_enabled != Some(!enabled) {
                    return Err(INVALID.into());
                }
                self.state = None;
                self.send(&[19, 7, 0, u8::from(enabled)], 4).await?;
                settle(50).await;
                if self.get(&[19, 7, 1]).await?[3] != u8::from(enabled) {
                    return Err(VERIFY.into());
                }
            }
            Command::Switch { profile } => {
                let previous = self.state.take().ok_or(STALE)?;
                if profile as usize >= previous.view.profiles.len()
                    || self.identify().await? != previous.device
                    || self.active().await? != previous.view.profile
                {
                    return Err(STALE.into());
                }
                self.send(&[2, 3, 2, profile], 2).await?;
                // The selector can update before the LED pages are loaded.
                settle(75).await;
                if self.active().await? != profile {
                    return Err(VERIFY.into());
                }
                expected_profile = Some(profile);
            }
            Command::Apply {
                profile,
                transient,
                keys,
                codes,
                system,
                light,
                palette,
                leds,
                strip,
                lower,
                pad,
                fn_leds,
            } => {
                if pad.is_some() || fn_leds.is_some() {
                    return Err(INVALID.into());
                }
                if system.is_some_and(|mode| mode > 1) {
                    return Err(INVALID.into());
                }
                let cached = self.state.take().ok_or(STALE)?;
                if cached.view.profile != profile || self.read().await? != cached {
                    return Err(STALE.into());
                }
                // Construct and validate ALL edits before the first write.
                let mut edits = plan(&cached, keys, &codes, light, palette, leds.as_deref())?;
                if cached.view.lower.is_some() {
                    for edit in &mut edits {
                        if edit.write[..2] == [5, 4] {
                            edit.write[0] = 19;
                            edit.check[0] = 19;
                        }
                    }
                }
                if let Some(bank) = lower {
                    let old = cached.view.lower.as_ref().ok_or(INVALID)?;
                    plan_pixels(&mut edits, 19, 1, old, &bank)?;
                }
                if let Some(next) = strip {
                    let old = cached.view.strip.as_ref().ok_or(INVALID)?;
                    if next.effects != old.effects {
                        return Err(INVALID.into());
                    }
                    plan_zone(
                        &mut edits,
                        1,
                        Zone {
                            light: &old.light,
                            effects: old.effects,
                            palette: &cached.strip_palette,
                            leds: &old.leds,
                        },
                        Some(next.light),
                        Some(next.palette),
                        Some(&next.leds),
                    )?;
                }
                self.apply(&edits, profile, transient).await?;
                if let Some(mode) = system
                    && mode != cached.view.system_mode
                {
                    if self.active().await? != profile {
                        return Err(STALE.into());
                    }
                    self.send(&[2, 4, 2, mode], 2).await?;
                    if self.get(&[2, 4, 1]).await?[3] != mode {
                        return Err(VERIFY.into());
                    }
                }
                expected_profile = Some(profile);
            }
            Command::RenameProfile { profile, name } => {
                let cached = self.state.as_ref().ok_or(STALE)?;
                if usize::from(profile) >= cached.view.profiles.len() {
                    return Err(INVALID.into());
                }
                let bytes = name.as_bytes();
                if name.trim().is_empty() || bytes.len() > 32 || name.chars().any(char::is_control)
                {
                    return Err("Имя профиля должно быть от 1 до 32 байт.".into());
                }
                self.check_snapshot().await?;
                let mut request = vec![2, 3, 4, profile];
                request.extend_from_slice(bytes);
                self.send(&request, 2).await?;
                let reply = self.get(&[2, 3, 3, profile]).await?;
                let got: String = String::from_utf8_lossy(&reply[4..36])
                    .chars()
                    .take_while(|c| *c != '\0' && *c != '\u{fffd}')
                    .filter(|c| !c.is_control())
                    .collect();
                if got != name {
                    return Err(VERIFY.into());
                }
                self.state = None;
            }
            Command::AdvancedRead => {
                if self.state.is_none() {
                    return Err(STALE.into());
                }
                let layout = self.board.layout();
                let mut out = Vec::with_capacity(layout.len());
                for pos in layout {
                    let f = self.send(&[6, 1, pos.row, pos.col, 0], 4).await?;
                    out.push(advanced_json(&f));
                }
                return Ok(json!(out));
            }
            Command::AdvancedSet { row, col, record } => {
                let cached = self.state.take().ok_or(STALE)?;
                let layout = self.board.layout();
                let index = |r: u8, c: u8| {
                    layout
                        .iter()
                        .position(|p| p.row == r && p.col == c)
                        .ok_or(INVALID)
                };
                let first = index(row, col)?;
                let limit = cached.view.keys[first].range;
                let mut frames = Vec::new();
                match record {
                    AdvancedSpec::None => frames.push(adv_clear(row, col)),
                    AdvancedSpec::Dks {
                        keycodes,
                        travels,
                        deadzones,
                    } => {
                        if deadzones[1] > limit {
                            return Err(INVALID.into());
                        }
                        frames.push(adv_dks(row, col, keycodes, travels, deadzones)?);
                    }
                    AdvancedSpec::Mpt { keycodes, depths } => {
                        if !(depths[0] > 0
                            && depths[0] < depths[1]
                            && depths[1] < depths[2]
                            && depths[2] <= limit)
                        {
                            return Err(INVALID.into());
                        }
                        frames.push(adv_mpt(row, col, keycodes, depths));
                    }
                    AdvancedSpec::Mt { keycodes, time } => {
                        if time == 0 {
                            return Err(INVALID.into());
                        }
                        frames.push(adv_simple(row, col, 3, &keycodes, time));
                    }
                    AdvancedSpec::Tgl { keycode, time } => {
                        if time == 0 {
                            return Err(INVALID.into());
                        }
                        frames.push(adv_simple(row, col, 4, &[keycode], time));
                    }
                    AdvancedSpec::End { keycodes, delay } => {
                        if delay == 0 {
                            return Err(INVALID.into());
                        }
                        frames.push(adv_simple(row, col, 5, &keycodes, delay));
                    }
                    AdvancedSpec::Socd {
                        paired_row,
                        paired_col,
                        keycodes,
                        delay,
                        mode,
                    } => {
                        if mode > 3 || delay > 50 || (paired_row == row && paired_col == col) {
                            return Err(INVALID.into());
                        }
                        index(paired_row, paired_col)?;
                        let modes = [[0u8, 0u8], [1, 2], [2, 1], [3, 3]];
                        let [ma, mb] = modes[usize::from(mode)];
                        let mut a = vec![6, 2, row, col, 6, paired_row, paired_col];
                        a.extend_from_slice(&keycodes[0].to_le_bytes());
                        a.extend_from_slice(&keycodes[1].to_le_bytes());
                        a.extend_from_slice(&delay.to_le_bytes());
                        a.push(ma);
                        let mut b = vec![6, 2, paired_row, paired_col, 6, row, col];
                        b.extend_from_slice(&keycodes[1].to_le_bytes());
                        b.extend_from_slice(&keycodes[0].to_le_bytes());
                        b.extend_from_slice(&delay.to_le_bytes());
                        b.push(mb);
                        frames.push((frame_of(&a), 14));
                        frames.push((frame_of(&b), 14));
                    }
                    AdvancedSpec::Rs {
                        paired_row,
                        paired_col,
                        keycodes,
                        delay,
                    } => {
                        if delay > 50 || (paired_row == row && paired_col == col) {
                            return Err(INVALID.into());
                        }
                        index(paired_row, paired_col)?;
                        let mut a = vec![6, 2, row, col, 7, paired_row, paired_col];
                        a.extend_from_slice(&keycodes[0].to_le_bytes());
                        a.extend_from_slice(&keycodes[1].to_le_bytes());
                        a.extend_from_slice(&delay.to_le_bytes());
                        let mut b = vec![6, 2, paired_row, paired_col, 7, row, col];
                        b.extend_from_slice(&keycodes[1].to_le_bytes());
                        b.extend_from_slice(&keycodes[0].to_le_bytes());
                        b.extend_from_slice(&delay.to_le_bytes());
                        frames.push((frame_of(&a), 13));
                        frames.push((frame_of(&b), 13));
                    }
                }
                self.write_advanced(frames, &cached).await?;
            }
            Command::AdvancedClear { row, col } => {
                let cached = self.state.take().ok_or(STALE)?;
                self.write_advanced(vec![adv_clear(row, col)], &cached)
                    .await?;
            }
            Command::CalibrateStart => {
                self.check_snapshot().await?;
                self.send(&[2, 6, 0], 2).await?;
                self.calibrating = true;
                return Ok(json!({"started": true}));
            }
            Command::CalibrateRead => {
                if self.state.is_none() {
                    return Err(STALE.into());
                }
                let layout = self.board.layout();
                let mut rows: Vec<u8> = layout.iter().map(|p| p.row).collect();
                rows.sort_unstable();
                rows.dedup();
                let mut adc = vec![0u16; layout.len()];
                let mut route = vec![0u16; layout.len()];
                let mut status = vec![0u16; layout.len()];
                for row in rows {
                    let a = self.get(&[4, 3, 0, row]).await?;
                    let r = self.get(&[4, 3, 1, row]).await?;
                    let s = self.get(&[4, 3, 2, row]).await?;
                    for (i, key) in layout.iter().enumerate() {
                        if key.row == row {
                            let o = 4 + 2 * usize::from(key.col);
                            adc[i] = word(&a, o);
                            route[i] = word(&r, o);
                            status[i] = word(&s, o);
                        }
                    }
                }
                return Ok(json!({"adc": adc, "route": route, "status": status}));
            }
            Command::CalibrateStop { save } => {
                if !self.calibrating {
                    return Err(STALE.into());
                }
                self.send(&[2, 6, 1], 2).await?;
                self.calibrating = false;
                self.state = None;
                if save {
                    self.send(&[2, 2, 1], 2).await?;
                }
            }
        }
        let state = self.read().await?;
        if expected_profile.is_some_and(|profile| profile != state.view.profile) {
            return Err(STALE.into());
        }
        let result = json!(state.view);
        self.state = Some(state);
        Ok(result)
    }

    async fn check_snapshot(&mut self) -> Result<()> {
        let fresh = self.read().await?;
        if self.state.as_ref() != Some(&fresh) {
            return Err(STALE.into());
        }
        Ok(())
    }

    async fn write_advanced(
        &mut self,
        mut writes: Vec<(Frame, usize)>,
        cached: &State,
    ) -> Result<()> {
        if self.read().await? != *cached {
            return Err(STALE.into());
        }
        let profile = cached.view.profile;
        let sensor = |r, c| {
            let i = cached
                .view
                .keys
                .iter()
                .position(|k| k.pos.row == r && k.pos.col == c)
                .ok_or(INVALID)?;
            Ok::<Frame, String>(cached.sensors[i])
        };
        // Clear the other half of an old pair only when both sides point
        // to each other. A stale or one-sided link must not erase a new binding.
        let mut orphaned = Vec::new();
        for (frame, _) in &writes {
            let (r, c) = (frame[2], frame[3]);
            sensor(r, c)?;
            let old = self.get(&[6, 1, r, c]).await?;
            if !matches!(old[4], 6 | 7) {
                continue;
            }
            let (x, y) = (old[5], old[6]);
            if writes.iter().any(|(f, _)| f[2..4] == [x, y]) {
                continue;
            }
            sensor(x, y)?;
            let other = self.get(&[6, 1, x, y]).await?;
            if other[4] == old[4] && other[5..7] == [r, c] {
                orphaned.push(adv_clear(x, y));
            }
        }
        orphaned.append(&mut writes);
        let writes = orphaned;
        for (frame, end) in &writes {
            if self.active().await? != profile {
                return Err(STALE.into());
            }
            self.send(&frame[..*end], 2).await?;
        }
        for (frame, end) in &writes {
            let r = frame[2];
            let c = frame[3];
            let read = self.send(&[6, 1, r, c, 0], 4).await?;
            if read[4..*end] != frame[4..*end] {
                return Err(VERIFY.into());
            }
        }
        let mut restored = false;
        for (frame, _) in &writes {
            let (r, c) = (frame[2], frame[3]);
            let after = self.get(&[4, 1, r, c]).await?;
            let original = sensor(r, c)?;
            if after[19..27] != original[19..27] {
                return Err("Advanced-назначение изменило калибровку клавиши.".into());
            }
            if after[4..19] != original[4..19] {
                if self.active().await? != profile {
                    return Err(STALE.into());
                }
                let mut write = original;
                write[0] = 4;
                write[1] = 2;
                write[2] = r;
                write[3] = c;
                write[19..27].copy_from_slice(&after[19..27]);
                self.send(&write[..27], 2).await?;
                let check = self.get(&[4, 1, r, c]).await?;
                if check[4..27] != write[4..27] {
                    return Err(VERIFY.into());
                }
                restored = true;
            }
        }
        if self.active().await? != profile {
            return Err(STALE.into());
        }
        self.send(&[2, 2, 5], 2).await?;
        if restored {
            self.send(&[2, 2, 2], 2).await?;
        }
        if self.active().await? != profile {
            return Err(STALE.into());
        }
        for (f, end) in writes {
            let check = self.get(&[6, 1, f[2], f[3]]).await?;
            if check[4..end] != f[4..end] {
                return Err(VERIFY.into());
            }
        }
        Ok(())
    }

    async fn apply(&mut self, edits: &[Edit], profile: u8, transient: bool) -> Result<()> {
        for group in [2, 3, 4] {
            let mut changed = false;
            for edit in edits.iter().filter(|e| e.group == group) {
                if self.active().await? != profile {
                    return Err(STALE.into());
                }
                let mut payload = edit.write;
                if matches!(payload[..2], [5 | 19, 4]) && edit.end < 64 {
                    // A partial page can expose the start of the next zone.
                    // Preserve its tail without comparing the running animation.
                    let live = self.get(&edit.check).await?;
                    payload[edit.end..].copy_from_slice(&live[edit.end..]);
                }
                self.send(&payload, 2).await?;
                self.verify(edit).await?;
                changed = true;
            }
            if changed && !transient {
                if self.active().await? != profile {
                    return Err(STALE.into());
                }
                self.send(&[2, 2, group], 2).await?;
            }
        }
        if self.active().await? != profile {
            return Err(STALE.into());
        }
        for edit in edits {
            self.verify(edit).await?;
        }
        Ok(())
    }

    async fn verify(&mut self, edit: &Edit) -> Result<()> {
        let start = edit.check.len();
        let led = matches!(edit.write[..2], [5 | 19, 4]);
        for ms in [0, 14, 36, 75, 150] {
            if ms > 0 {
                settle(ms).await;
            }
            let read = self.get(&edit.check).await?;
            let got = &read[start..edit.end];
            let want = &edit.write[start..edit.end];
            if if led {
                got.as_chunks::<4>().0.iter().map(read_led).eq(want
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .map(read_led))
            } else {
                got == want
            } {
                return Ok(());
            }
            if !matches!(edit.group, 2 | 3) {
                break;
            }
        }
        Err(if led {
            format!(
                "Цвет не подтверждён. Зона {}, страница {}.",
                edit.write[2],
                edit.write[3] + 1
            )
        } else if edit.group == 2 {
            format!(
                "Клавиатура не подтвердила параметры датчика в позиции {}, {}.",
                edit.write[2], edit.write[3]
            )
        } else {
            VERIFY.into()
        })
    }
}

fn frame_of(bytes: &[u8]) -> Frame {
    let mut frame = [0u8; 64];
    frame[..bytes.len()].copy_from_slice(bytes);
    frame
}

fn adv_clear(row: u8, col: u8) -> (Frame, usize) {
    (frame_of(&[6, 2, row, col, 0]), 5)
}

fn adv_dks(
    row: u8,
    col: u8,
    keycodes: [u16; 4],
    travels: [u8; 4],
    deadzones: [u16; 2],
) -> Result<(Frame, usize)> {
    if deadzones[0] >= deadzones[1] || deadzones[1] > 4000 {
        return Err(INVALID.into());
    }
    let mut b = vec![6, 2, row, col, 1];
    for k in keycodes {
        b.extend_from_slice(&k.to_le_bytes());
    }
    b.extend_from_slice(&travels);
    for d in deadzones {
        b.extend_from_slice(&d.to_le_bytes());
    }
    Ok((frame_of(&b), 21))
}

fn adv_mpt(row: u8, col: u8, keycodes: [u16; 3], depths: [u16; 3]) -> (Frame, usize) {
    let mut b = vec![6, 2, row, col, 2];
    for k in keycodes {
        b.extend_from_slice(&k.to_le_bytes());
    }
    for d in depths {
        b.extend_from_slice(&d.to_le_bytes());
    }
    (frame_of(&b), 17)
}

fn adv_simple(row: u8, col: u8, mode: u8, keycodes: &[u16], time: u16) -> (Frame, usize) {
    let mut b = vec![6, 2, row, col, mode];
    for k in keycodes {
        b.extend_from_slice(&k.to_le_bytes());
    }
    b.extend_from_slice(&time.to_le_bytes());
    (frame_of(&b), b.len())
}

fn advanced_json(f: &Frame) -> Value {
    let row = f[2];
    let col = f[3];
    let mode = f[4];
    match mode {
        0 => json!({"row":row,"col":col,"mode":0,"type":"NONE"}),
        1 => json!({
            "row":row,"col":col,"mode":1,"type":"DKS",
            "keycodes":[word(f,5),word(f,7),word(f,9),word(f,11)],
            "travels":[f[13],f[14],f[15],f[16]],
            "deadzones":[word(f,17),word(f,19)]
        }),
        2 => json!({
            "row":row,"col":col,"mode":2,"type":"MPT",
            "keycodes":[word(f,5),word(f,7),word(f,9)],
            "depths":[word(f,11),word(f,13),word(f,15)]
        }),
        3 => {
            json!({"row":row,"col":col,"mode":3,"type":"MT","keycodes":[word(f,5),word(f,7)],"time":word(f,9)})
        }
        4 => {
            json!({"row":row,"col":col,"mode":4,"type":"TGL","keycode":word(f,5),"time":word(f,7)})
        }
        5 => {
            json!({"row":row,"col":col,"mode":5,"type":"END","keycodes":[word(f,5),word(f,7)],"delay":word(f,9)})
        }
        6 => json!({
            "row":row,"col":col,"mode":6,"type":"SOCD",
            "pairedRow":f[5],"pairedCol":f[6],
            "keycodes":[word(f,7),word(f,9)],"delay":word(f,11),"socdMode":f[13]
        }),
        7 => json!({
            "row":row,"col":col,"mode":7,"type":"RS",
            "pairedRow":f[5],"pairedCol":f[6],
            "keycodes":[word(f,7),word(f,9)],"delay":word(f,11)
        }),
        _ => json!({"row":row,"col":col,"mode":mode,"type":"UNKNOWN"}),
    }
}

struct Edit {
    group: u8,
    write: Frame,
    check: Vec<u8>,
    end: usize,
}

fn sensor_edit(
    state: &State,
    idx: usize,
    next: Travel,
    preset: Option<SensorPreset>,
) -> Result<Edit> {
    let key = &state.view.keys[idx];
    let old = key.travel;
    let mut limit = key.range;
    let mut write = report(&[4, 2, key.pos.row, key.pos.col, next.mode]);
    // Hysteresis edits preserve the entire axis block. The hub may change R and c only.
    write[19..27].copy_from_slice(&state.sensors[idx][19..27]);
    if let Some(p) = preset {
        if !state.view.switch_writable
            || word(&write, 21) < 4096
            || word(&write, 25) < 4096
            || !(1000..=5000).contains(&word(&write, 23))
        {
            return Err("Эта ревизия не подтвердила поддержку настройки хода свитча.".into());
        }
        let coefficient = curves::coefficient(p.curve, p.range, word(&write, 25)).ok_or(INVALID)?;
        limit = p.range;
        write[23..25].copy_from_slice(&limit.to_le_bytes());
        write[25..27].copy_from_slice(&coefficient.to_le_bytes());
    }
    let distances = |t: Travel| [t.press, t.release, t.first, t.down, t.up, t.top, t.bottom];
    for (i, (value, before)) in distances(next).into_iter().zip(distances(old)).enumerate() {
        if (value != before || limit != key.range)
            && (value > limit || (i < 5 && value < state.view.step))
        {
            return Err(INVALID.into());
        }
        write[5 + i * 2..7 + i * 2].copy_from_slice(&value.to_le_bytes());
    }
    let start = if next.mode == 0 {
        next.press
    } else {
        next.first
    };
    if next.mode > 2
        || (next.mode == 2 && !state.view.capabilities.interval_trigger && old.mode != 2)
        || start == 0
        || start < next.top
        || start > limit.saturating_sub(next.bottom)
        || next.top.saturating_add(next.bottom) >= limit
        || (next.mode != 0 && (next.down == 0 || next.up == 0))
    {
        return Err(INVALID.into());
    }
    Ok(Edit {
        group: 2,
        write,
        check: vec![4, 1, key.pos.row, key.pos.col],
        end: 27,
    })
}

fn plan(
    state: &State,
    keys: Vec<Change>,
    codes: &[CodeChange],
    light: Option<Light>,
    palette: Option<[[u8; 3]; 8]>,
    leds: Option<&[Led]>,
) -> Result<Vec<Edit>> {
    let view = &state.view;
    let mut edits = Vec::new();
    let mut used = vec![false; view.keys.len()];
    let mut used_codes = std::collections::BTreeSet::new();
    for change in keys {
        let (idx, key) = view
            .keys
            .iter()
            .enumerate()
            .find(|(_, k)| (k.pos.row, k.pos.col) == (change.row, change.col))
            .ok_or(INVALID)?;
        if used[idx] {
            return Err(INVALID.into());
        }
        used[idx] = true;
        if change.travel != key.travel || change.preset.is_some() {
            let edit = sensor_edit(state, idx, change.travel, change.preset)?;
            if edit.write[4..27] != state.sensors[idx][4..27] {
                edits.push(edit);
            }
        }
        if change.code != key.code {
            used_codes.insert((0, idx));
            if !matches!(change.code, 4..=0xa4 | 224..=231 | 0xf100..=0xf103 | 0xf201..=0xf209)
                || change.code == 0xf101
                || key.pos.original == 0xf101
                || key.code == 0xf101
            {
                return Err("Нельзя переназначить эту клавишу.".into());
            }
            let [lo, hi] = change.code.to_le_bytes();
            edits.push(Edit {
                group: 4,
                write: report(&[3, 4, 0, change.row, change.col, lo, hi]),
                check: vec![3, 3, 0, change.row, change.col],
                end: 7,
            });
        }
    }
    for change in codes {
        if change.layer >= 4 {
            return Err(INVALID.into());
        }
        let idx = view
            .keys
            .iter()
            .position(|k| (k.pos.row, k.pos.col) == (change.row, change.col))
            .ok_or(INVALID)?;
        if !used_codes.insert((change.layer, idx))
            || !(change.code == 0 || change.code == 1 || matches!(change.code, 4..=0xa4 | 224..=231 | 0xf100..=0xf103 | 0xf201..=0xf209 | 0xf300..=0xf318 | 0xf500..=0xf50f)) {
            return Err(INVALID.into());
        }
        let current = view
            .layers
            .get(usize::from(change.layer))
            .and_then(|layer| layer.get(idx))
            .copied()
            .ok_or(INVALID)?;
        if change.code != current {
            let [lo, hi] = change.code.to_le_bytes();
            edits.push(Edit {
                group: 4,
                write: report(&[3, 4, change.layer, change.row, change.col, lo, hi]),
                check: vec![3, 3, change.layer, change.row, change.col],
                end: 7,
            });
        }
    }
    plan_zone(
        &mut edits,
        0,
        Zone {
            light: &view.light,
            effects: view.effects,
            palette: &state.palette,
            leds: &view.leds,
        },
        light,
        palette,
        leds,
    )?;
    Ok(edits)
}
struct Zone<'a> {
    light: &'a Light,
    effects: u8,
    palette: &'a Frame,
    leds: &'a [Led],
}
fn plan_zone(
    edits: &mut Vec<Edit>,
    area: u8,
    zone: Zone<'_>,
    light: Option<Light>,
    palette: Option<[[u8; 3]; 8]>,
    leds: Option<&[Led]>,
) -> Result<()> {
    if let Some(want) = leds {
        plan_pixels(edits, 5, area, zone.leds, want)?;
    }
    let old = colors(zone.palette);
    if let Some(rgb) = palette.filter(|p| p != &old) {
        if rgb[0] != old[0] || zone.effects == 0 {
            return Err(INVALID.into());
        }
        let mut write = report(&[5, 2, area, 1]);
        write[4..36].copy_from_slice(&zone.palette[4..36]);
        for (i, [r, g, b]) in rgb.into_iter().enumerate() {
            write[4 + i * 4..7 + i * 4].copy_from_slice(&[b, g, r]);
        }
        edits.push(Edit {
            group: 3,
            write,
            check: vec![5, 1, area, 1],
            end: 36,
        });
    }
    if let Some(l) = light.filter(|l| l != zone.light) {
        if l.power > 3
            || l.effect >= zone.effects
            || l.brightness > 100
            || l.speed > 100
            || l.direction > 1
            || l.slot > 7
        {
            return Err("Параметры подсветки вне диапазона.".into());
        }
        edits.push(Edit {
            group: 3,
            write: report(&[
                5,
                2,
                area,
                0,
                l.power,
                l.effect,
                l.brightness,
                l.speed,
                l.direction,
                l.slot,
            ]),
            check: vec![5, 1, area, 0],
            end: 10,
        });
    }
    Ok(())
}

fn plan_pixels(
    edits: &mut Vec<Edit>,
    family: u8,
    area: u8,
    previous: &[Led],
    want: &[Led],
) -> Result<()> {
    if want.len() != previous.len() || want.is_empty() {
        return Err(INVALID.into());
    }
    for (index, (rows, old)) in want.chunks(15).zip(previous.chunks(15)).enumerate() {
        if rows == old {
            continue;
        }
        let page = index as u8;
        let mut write = report(&[family, 4, area, page]);
        for (data, led) in write[4..].as_chunks_mut::<4>().0.iter_mut().zip(rows) {
            data.copy_from_slice(&[led.b, led.g, led.r, if led.custom { 255 } else { 0 }]);
        }
        edits.push(Edit {
            group: 3,
            write,
            check: vec![family, 3, area, page],
            end: 4 + rows.len() * 4,
        });
    }
    Ok(())
}
