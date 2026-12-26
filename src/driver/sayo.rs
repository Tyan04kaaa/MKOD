//! SayoDevice O3C stock API v2. Frame lengths include the command header.
//! Only single, complete commands are accepted. See PROTOCOL.md for sources.
use super::{Command, Transport};
use crate::{Board, Capabilities, Led, Pad, PadOptions, Result, Snapshot, Travel, preview};
use serde_json::{Value, json};

pub(super) const CAPABILITIES: Capabilities = Capabilities {
    actuation: false,
    rapid_trigger: false,
    interval_trigger: false,
    dead_zones: false,
    remap: true,
    lighting: false,
    live_depth: true,
};
const BAD: &str = "Некорректный ответ SayoDevice API v2.";
const STALE: &str = "Перечитайте настройки O3C перед записью.";
const UNSUPPORTED: &str = "Команда недоступна для этой ревизии O3C.";
const VERIFY: &str = "O3C не подтвердила запись. Перечитайте назначения.";

pub(super) struct Sayo<T> {
    board: Board,
    io: T,
    state: Option<State>,
}

#[derive(PartialEq)]
struct State {
    view: Snapshot,
    records: Vec<Vec<u8>>,
    options: Vec<u8>,
    lamps: Vec<Vec<u8>>,
    sensors: Vec<Vec<u8>>,
}

fn u16_at(data: &[u8], i: usize) -> u16 {
    u16::from_le_bytes([data[i], data[i + 1]])
}

// API v2 uses a 16-bit additive checksum including the HID report ID.
fn sum(data: &[u8]) -> u16 {
    data.as_chunks::<2>()
        .0
        .iter()
        .enumerate()
        .filter(|(i, _)| *i != 1)
        .fold(0u16, |v, (_, b)| v.wrapping_add(u16_at(b, 0)))
}

fn binding(data: &[u8]) -> Option<u16> {
    if data[16] != 0 || data[22..24] != [0, 0] {
        return None;
    }
    match (data[20], data[21]) {
        (0, key @ (0 | 4..=0xe7)) => Some(key.into()),
        (m, 0) if m.is_power_of_two() => Some(224 + m.trailing_zeros() as u16),
        _ => None,
    }
}

impl<T: Transport> Sayo<T> {
    pub fn new(board: Board, io: T) -> Self {
        Self {
            board,
            io,
            state: None,
        }
    }

    async fn request(&mut self, command: u8, index: u8, data: &[u8]) -> Result<Vec<u8>> {
        let (id, size) = if self.board.usage_page == 0xff12 {
            (0x22, 1024)
        } else {
            (0x21, 64)
        };
        if data.len() + 8 > size {
            return Err(UNSUPPORTED.into());
        }
        let echo = if command == 0x15 { 0x12 } else { 0x13 };
        let mut frame = vec![0; size];
        let length = (4 + data.len()) as u16;
        frame[0] = id;
        frame[1] = echo;
        frame[4..6].copy_from_slice(&length.to_le_bytes());
        frame[6] = command;
        frame[7] = index;
        frame[8..8 + data.len()].copy_from_slice(data);
        let checksum = sum(&frame);
        frame[2..4].copy_from_slice(&checksum.to_le_bytes());
        let reply = self.io.exchange(id, &frame[1..]).await?;
        if reply.len() < 7
            || reply.len() >= size
            || reply[0] != echo
            || reply[5..7] != [command, index]
        {
            return Err(BAD.into());
        }
        frame[1..=reply.len()].copy_from_slice(&reply);
        let len = usize::from(u16_at(&frame, 4));
        let end = 4 + len;
        let padded = (end + 1) & !1;
        if len < 4 || padded > reply.len() + 1 || sum(&frame[..padded]) != u16_at(&frame, 2) {
            return Err(BAD.into());
        }
        Ok(frame[8..end].to_vec())
    }

    async fn depth(&mut self) -> Result<[u16; 3]> {
        let data = self.request(0x15, 1, &[0]).await?;
        let values = match data.len() {
            6 => std::array::from_fn(|i| u16_at(&data, 2 * i)),
            3 => std::array::from_fn(|i| u16::from(data[i]) * 50),
            _ => {
                return Err(format!(
                    "O3C · датчики 15/01 вернули {} байт вместо 3 или 6.",
                    data.len()
                ));
            }
        };
        if values.iter().any(|v| *v > 8000) {
            return Err(BAD.into());
        }
        Ok(values)
    }

    async fn read(&mut self) -> Result<State> {
        let mut info = self.request(0, 0, &[]).await?;
        if info.len() < 4 || u16_at(&info, 0) != 9 {
            // Some revisions return an empty acknowledgement before DeviceInfo.
            // Retry the read only, never send the date/time initialisation payload.
            info = self.request(0, 0, &[]).await?;
        }
        let model = info.get(..2).map_or(0, |b| u16_at(b, 0));
        let ver = info.get(2..4).map_or(0, |b| u16_at(b, 0));
        let api = info.get(12..).unwrap_or_default();
        let sys = if model != 9 || api.contains(&2) {
            self.request(2, 0, &[]).await.unwrap_or_default()
        } else {
            Vec::new()
        };
        let sys_matches = sys.len() >= 16
            && u16_at(&sys, 12) == self.board.vendor_id
            && u16_at(&sys, 14) == self.board.product_id;
        let confirmed = model == 9 && info.len() >= 4;
        // SystemInfo is independent of DeviceInfo. A different explicit model
        // never obtains write access even when USB identifiers are shared.
        // Early units can omit the model word. In that case a known HID
        // collection, all three depth channels and exact KeyInfo geometry
        // below are mandatory, and the whole session stays read-only.
        let missing_id = model == 0 || model == u16::MAX;
        let has_config = api.contains(&16) && api.contains(&21);
        if !sys_matches && (sys.len() >= 16 || (!confirmed && !missing_id && !has_config)) {
            return Err(format!(
                "O3C · HID {:04X}, DeviceInfo {:04X} ({} байт), версия {}.{} · SysInfo {}. Закройте SayoDevice и повторите подключение.",
                self.board.usage_page,
                model,
                info.len(),
                ver >> 8,
                ver & 255,
                if sys.len() >= 16 {
                    format!("{:04X}:{:04X}", u16_at(&sys, 12), u16_at(&sys, 14))
                } else {
                    "нет ответа".into()
                }
            ));
        }
        self.depth().await?;
        let mut view = preview(self.board);
        view.firmware = format!("{}.{}", ver >> 8, ver & 255);
        view.protocol = "2".into();
        view.capabilities = CAPABILITIES;
        view.leds.clear();
        view.effects = 0;
        view.rates.clear();
        view.hz = 0;
        let mut pad = Pad {
            analog: 0,
            model,
            read_only: !confirmed,
            cpu: 0,
            adc: [0; 2],
            options: None,
            limits: None,
            editable: vec![vec![false; 3]; 5],
            fn_leds: Vec::new(),
        };
        if sys_matches && sys.len() >= 42 {
            let dword = |pos: usize| u32::from_le_bytes(sys[pos..pos + 4].try_into().unwrap());
            let pos = if (1_000_000..=600_000_000).contains(&dword(18)) {
                18
            } else {
                20
            };
            if sys.len() >= pos + 24 && (1_000_000..=600_000_000).contains(&dword(pos)) {
                pad.cpu = dword(pos);
                pad.adc = [dword(pos + 16), dword(pos + 20)];
            }
        }
        let mut records = Vec::new();
        for (i, key) in view.keys.iter_mut().enumerate() {
            let data = self.request(0x10, i as u8, &[]).await?;
            if !geometry(&data, i) {
                return Err(format!(
                    "O3C · раскладка v1 не подтверждена. Код {model:04X}, запись {} ({} байт).",
                    i + 1,
                    data.len()
                ));
            }
            for (layer, codes) in view.layers.iter_mut().enumerate() {
                let code = binding(&data[8 * layer..]);
                codes[i] = code.unwrap_or_default();
                pad.editable[layer][i] = confirmed && code.is_some();
            }
            key.code = view.layers[0][i];
            key.mappable = pad.editable[0][i];
            records.push(data);
        }
        let mut options = Vec::new();
        if api.contains(&3)
            && let Ok(b) = self.request(3, 0, &[]).await
            && (24..=56).contains(&b.len())
        {
            pad.options = Some(options_at(&b, false));
            pad.limits = Some(options_at(&b, true));
            if let Some(&hz) = USB.get(b[22] as usize)
                && b[22] <= b[23]
                && b[23] <= 3
            {
                view.hz = hz;
                if confirmed && b[23] > 0 {
                    view.rates = USB[..=b[23] as usize].to_vec();
                    view.rates.sort_unstable_by(|a, b| b.cmp(a));
                }
            }
            options = b;
        }
        let mut sensors = Vec::new();
        let cmd = if api.contains(&28) {
            28
        } else if api.contains(&20) && ver < 120 {
            20
        } else {
            0
        };
        if cmd != 0 {
            for i in 0..3 {
                let Ok(data) = self.request(cmd, i, &[]).await else {
                    break;
                };
                let Some((t, range)) = decode_travel(cmd, &data) else {
                    break;
                };
                sensors.push((data, t, range));
            }
            if sensors.len() == 3 {
                pad.analog = cmd;
                view.capabilities.actuation = true;
                view.capabilities.rapid_trigger = true;
                view.capabilities.dead_zones = true;
                view.step = if cmd == 20 { 50 } else { 1 };
                for (k, (_, t, r)) in view.keys.iter_mut().zip(&sensors) {
                    k.travel = *t;
                    k.range = *r;
                }
            } else {
                sensors.clear();
            }
        }
        let mut lamps = Vec::new();
        if api.contains(&17) {
            for i in 0..3 {
                let Ok(data) = self.request(17, i, &[]).await else {
                    break;
                };
                if !geometry(&data, usize::from(i)) {
                    break;
                }
                lamps.push(data);
            }
            if lamps.len() == 3 {
                view.capabilities.lighting = true;
                view.effects = 1;
                view.light.slot = 0;
                view.light.brightness = 100;
                let layer = |n: usize| {
                    lamps
                        .iter()
                        .map(|bytes| {
                            let b = &bytes[16 + n * 8..];
                            Led {
                                r: b[4],
                                g: b[5],
                                b: b[6],
                                custom: b[0] == 0 && b[1] == 0,
                            }
                        })
                        .collect::<Vec<Led>>()
                };
                let mut layers = (0..5).map(layer);
                view.leds = layers.next().ok_or(BAD)?;
                pad.fn_leds = layers.collect();
            } else {
                lamps.clear();
            }
        }
        view.pad = Some(pad);
        Ok(State {
            view,
            records,
            options,
            lamps,
            sensors: sensors.into_iter().map(|(b, _, _)| b).collect(),
        })
    }

    async fn fresh(&mut self) -> Result<State> {
        let old = self.state.take().ok_or(STALE)?;
        if old.view.pad.as_ref().is_none_or(|p| p.read_only) {
            return Err(UNSUPPORTED.into());
        }
        let current = self.read().await?;
        if old.view != current.view
            || old.records != current.records
            || old.options != current.options
            || old.lamps != current.lamps
            || !old
                .sensors
                .iter()
                .zip(&current.sensors)
                .all(|(a, b)| sensor_equal(old.view.pad.as_ref().unwrap().analog, a, b))
        {
            return Err(STALE.into());
        }
        Ok(current)
    }

    async fn commit(&mut self, edits: Vec<(u8, u8, Vec<u8>)>) -> Result<()> {
        for (cmd, i, data) in &edits {
            self.request(*cmd, *i, data).await?;
            let got = self.request(*cmd, *i, &[]).await?;
            if !sensor_equal(*cmd, &got, data) {
                return Err(VERIFY.into());
            }
        }
        if !edits.is_empty() {
            self.request(13, 0, &[]).await?;
        }
        let after = self.read().await?;
        for (cmd, i, data) in edits {
            let got = match cmd {
                3 => Some(&after.options),
                16 => after.records.get(i as usize),
                17 => after.lamps.get(i as usize),
                20 | 28 => after.sensors.get(i as usize),
                _ => None,
            }
            .ok_or(VERIFY)?;
            if !sensor_equal(cmd, got, &data) {
                return Err(VERIFY.into());
            }
        }
        self.state = Some(after);
        Ok(())
    }

    pub async fn execute(&mut self, command: Command) -> Result<Value> {
        match command {
            Command::Read => self.state = None,
            Command::Depth => {
                self.state.as_ref().ok_or(STALE)?;
                return Ok(json!(self.depth().await?));
            }
            Command::Rate { hz } => {
                let view = &self.state.as_ref().ok_or(STALE)?.view;
                if !view.rates.contains(&hz) || view.hz == hz {
                    return Err(UNSUPPORTED.into());
                }
                let mut data = self.fresh().await?.options;
                data[22] = USB.iter().position(|n| *n == hz).ok_or(UNSUPPORTED)? as u8;
                self.request(3, 0, &data).await?;
                if self.request(3, 0, &[]).await? != data {
                    return Err(VERIFY.into());
                }
                let ack = self.request(13, 0, &[]).await.is_ok();
                return Ok(json!({"reconnect":true,"ack":ack}));
            }
            Command::Apply {
                profile: 0,
                keys,
                codes,
                system: None,
                light: None,
                palette: None,
                leds,
                strip: None,
                lower: None,
                pad,
                fn_leds,
            } => {
                let old = self.fresh().await?;
                let meta = old.view.pad.as_ref().ok_or(STALE)?;
                let mut edits = Vec::new();
                let mut records = old.records.clone();
                let mut seen = [[false; 3]; 5];
                for c in keys {
                    let i = usize::from(c.col);
                    let key = old.view.keys.get(i).ok_or(UNSUPPORTED)?;
                    if c.row != 0 || seen[0][i] {
                        return Err(UNSUPPORTED.into());
                    }
                    seen[0][i] = true;
                    if c.code != key.code {
                        if !key.mappable {
                            return Err(UNSUPPORTED.into());
                        }
                        write_binding(&mut records[i], c.code)?;
                    }
                    let range = match c.preset {
                        Some(p)
                            if meta.analog == 28
                                && p.curve == 0
                                && (1000..=4000).contains(&p.range)
                                && p.range % 50 == 0 =>
                        {
                            p.range
                        }
                        Some(_) => return Err(UNSUPPORTED.into()),
                        None => key.range,
                    };
                    if c.travel != key.travel || range != key.range {
                        let mut data = old.sensors.get(i).ok_or(UNSUPPORTED)?.clone();
                        if range != key.range {
                            data[8] = (range / 50) as u8;
                        }
                        encode_travel(meta.analog, &mut data, c.travel, range)?;
                        edits.push((meta.analog, c.col, data));
                    }
                }
                for c in codes {
                    let i = usize::from(c.col);
                    let l = usize::from(c.layer);
                    if !(1..=4).contains(&l)
                        || c.row != 0
                        || i > 2
                        || seen[l][i]
                        || !meta.editable[l][i]
                    {
                        return Err(UNSUPPORTED.into());
                    }
                    seen[l][i] = true;
                    write_binding(&mut records[i][8 * l..], c.code)?;
                }
                for (i, b) in records.into_iter().enumerate() {
                    if b != old.records[i] {
                        edits.push((16, i as u8, b));
                    }
                }
                if leds.is_some() || fn_leds.is_some() {
                    if old.lamps.len() != 3
                        || leds.as_ref().is_some_and(|v| v.len() != 3)
                        || fn_leds
                            .as_ref()
                            .is_some_and(|v| v.len() != 4 || v.iter().any(|l| l.len() != 3))
                    {
                        return Err(UNSUPPORTED.into());
                    }
                    // One write per lamp even if multiple FN layers change.
                    // Preserve the geometry and all unedited effects.
                    for (i, original) in old.lamps.iter().enumerate() {
                        let mut bytes = original.clone();
                        for layer in 0..5 {
                            let (prev, proposed) = if layer == 0 {
                                (&old.view.leds, leds.as_ref())
                            } else {
                                (
                                    &meta.fn_leds[layer - 1],
                                    fn_leds.as_ref().map(|v| &v[layer - 1]),
                                )
                            };
                            let Some(proposed) = proposed else { continue };
                            let v = proposed[i];
                            if prev[i] == v {
                                continue;
                            }
                            if !v.custom {
                                return Err(UNSUPPORTED.into());
                            }
                            let start = 16 + layer * 8;
                            bytes[start..start + 2].fill(0);
                            bytes[start + 4..start + 7].copy_from_slice(&[v.r, v.g, v.b]);
                        }
                        if bytes != *original {
                            edits.push((17, i as u8, bytes));
                        }
                    }
                }
                if let Some(values) = pad {
                    let mut data = old.options.clone();
                    set_options(
                        &mut data,
                        meta.options.ok_or(UNSUPPORTED)?,
                        meta.limits.ok_or(UNSUPPORTED)?,
                        values,
                    )?;
                    if data != old.options {
                        edits.push((3, 0, data));
                    }
                }
                self.commit(edits).await?;
            }
            _ => return Err(UNSUPPORTED.into()),
        }
        if self.state.is_none() {
            self.state = Some(self.read().await?);
        }
        Ok(json!(self.state.as_ref().ok_or(STALE)?.view))
    }
}

const USB: [u16; 4] = [1000, 8000, 4000, 2000];

fn geometry(b: &[u8], i: usize) -> bool {
    b.len() == 56
        && b[0] == 1
        && u16_at(b, 4) == 1000 + 2000 * i as u16
        && u16_at(b, 6) == 3000
        && u16_at(b, 8) == 1800
        && u16_at(b, 10) == 1800
}
fn write_binding(b: &mut [u8], code: u16) -> Result<()> {
    if !matches!(code,0|4..=164|224..=231) {
        return Err(UNSUPPORTED.into());
    }
    (b[20], b[21]) = if code >= 224 {
        (1u8 << (code - 224), 0)
    } else {
        (0, code as u8)
    };
    Ok(())
}
fn options_at(b: &[u8], limit: bool) -> PadOptions {
    let i = usize::from(limit);
    let byte = |p: usize| b.get(p + i).copied().unwrap_or(0);
    PadOptions {
        press_delay: if b.len() >= 28 {
            u16_at(b, 24 + 2 * i)
        } else {
            0
        },
        release_delay: byte(8),
        screen: byte(10),
        dim: byte(34),
        off: byte(36),
        samples: byte(32),
        disable_led: byte(4) & 8 != 0,
        no_bottom: byte(20) & 1 != 0,
    }
}
fn set_options(b: &mut [u8], prev: PadOptions, max: PadOptions, next: PadOptions) -> Result<()> {
    if next.press_delay != prev.press_delay {
        if b.len() < 28 || max.press_delay == 0 || next.press_delay > max.press_delay {
            return Err(UNSUPPORTED.into());
        }
        b[24..26].copy_from_slice(&next.press_delay.to_le_bytes());
    }
    for (p, v, old, cap) in [
        (8, next.release_delay, prev.release_delay, max.release_delay),
        (10, next.screen, prev.screen, max.screen),
        (32, next.samples, prev.samples, max.samples),
        (34, next.dim, prev.dim, max.dim),
        (36, next.off, prev.off, max.off),
    ] {
        if v != old {
            if cap == 0 || v > cap || p >= b.len() {
                return Err(UNSUPPORTED.into());
            }
            b[p] = v;
        }
    }
    for (p, bit, v, old, cap) in [
        (4, 8, next.disable_led, prev.disable_led, max.disable_led),
        (20, 1, next.no_bottom, prev.no_bottom, max.no_bottom),
    ] {
        if v != old {
            if !cap {
                return Err(UNSUPPORTED.into());
            }
            b[p] = (b[p] & !bit) | if v { bit } else { 0 };
        }
    }
    Ok(())
}

// Raw ADC and live depth change while editing. Zero, calibration curve and
// every other stable field must match, including the returned record length.
fn sensor_equal(cmd: u8, a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    match cmd {
        28 if a.len() >= 24 => a[4..] == b[4..],
        20 if a.len() >= 16 => a[1..8] == b[1..8] && a[10..12] == b[10..12] && a[14..] == b[14..],
        _ => a == b,
    }
}
fn decode_travel(cmd: u8, b: &[u8]) -> Option<(Travel, u16)> {
    let (mode, range, levels) = match cmd {
        20 if matches!(b.len(), 16 | 96) && u16_at(b, 10) != u16::MAX => {
            (1, 4000, std::array::from_fn(|i| u16::from(b[2 + i]) * 50))
        }
        28 if matches!(b.len(), 24 | 104)
            && (1..=100).contains(&b[8])
            && b[9] <= 127
            && u16_at(b, 6) != u16::MAX =>
        {
            (
                b[9],
                u16::from(b[8]) * 50,
                std::array::from_fn(|i| u16_at(b, 12 + i * 2)),
            )
        }
        _ => return None,
    };
    let [press, release, top, bottom, down, up] = levels;
    if press == 0
        || [press, release, top, bottom, down, up]
            .iter()
            .any(|v| *v > range)
    {
        return None;
    }
    Some((
        Travel {
            mode,
            press,
            release,
            first: press,
            top,
            bottom,
            down,
            up,
        },
        range,
    ))
}
fn encode_travel(cmd: u8, b: &mut [u8], t: Travel, range: u16) -> Result<()> {
    let press = if t.mode == 0 { t.press } else { t.first };
    let levels = [press, t.release, t.top, t.bottom, t.down, t.up];
    if press < 50
        || t.release > press - 50
        || levels.iter().any(|v| *v > range)
        || t.mode > 127
        || (t.mode != 0 && (t.up == 0 || t.down == 0))
    {
        return Err("Проверьте пороги O3C и расстояния Rapid Trigger.".into());
    }
    if cmd == 20 {
        if t.mode != 1 || levels.iter().any(|v| v % 50 != 0) {
            return Err("O3C v1 использует шаг 0,05 мм.".into());
        }
        for (dst, val) in b[2..8].iter_mut().zip(levels) {
            *dst = (val / 50) as u8;
        }
    } else if cmd == 28 {
        b[9] = t.mode;
        for (dst, val) in b[12..24].as_chunks_mut::<2>().0.iter_mut().zip(levels) {
            dst.copy_from_slice(&val.to_le_bytes());
        }
    } else {
        return Err(UNSUPPORTED.into());
    }
    Ok(())
}
