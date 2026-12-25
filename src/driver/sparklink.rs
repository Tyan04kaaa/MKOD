//! Everglide SparkLink v2. See PROTOCOL.md for packet layout and verification.
use super::{Change, Command, RATES, Transport};
use crate::{Board, Capabilities, Key, Light, Result, Snapshot, Travel};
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
    // The UI can match the reported axis ID, but cannot write it or calibration.
    device: Frame,
    sensors: Vec<Frame>,
    palette: Frame,
}

pub(super) struct SparkLink<T> {
    board: Board,
    io: T,
    state: Option<State>,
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

impl<T: Transport> SparkLink<T> {
    pub fn new(board: Board, io: T) -> Self {
        Self {
            board,
            io,
            state: None,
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
        let areas = self.get(&[2, 8, 0]).await?;
        let effects = if areas[3] > 0 && areas[4] == 0 {
            areas[5]
        } else {
            0
        };
        let capabilities = capabilities(v[3], effects);
        // A missing main lighting zone must not prevent reading the keyboard.
        let (light, palette) = if capabilities.lighting {
            let light = lighting(&self.get(&[5, 1, 0, 0]).await?);
            if light.slot >= 8 {
                return Err("Неизвестная палитра подсветки.".into());
            }
            (light, self.get(&[5, 1, 0, 1]).await?)
        } else {
            (lighting(&[0; 64]), [0; 64])
        };
        let layout = self.board.layout();
        let mut keys = Vec::with_capacity(layout.len());
        let mut sensors = Vec::with_capacity(layout.len());
        for row in layout[0].row..=5 {
            let style = self.get(&[3, 5, row]).await?;
            let codes = self.get(&[3, 1, 0, row]).await?;
            for &pos in layout.iter().filter(|p| p.row == row) {
                let col = usize::from(pos.col);
                if word(&style, 3 + 2 * col) & 15 == 0 {
                    return Err(format!(
                        "Раскладка платы не совпадает с {}.",
                        self.board.name
                    ));
                }
                let code = word(&codes, 4 + 2 * col);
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
        };
        Ok(State {
            view,
            device,
            sensors,
            palette,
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
        match cmd {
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
            Command::Switch { profile } => {
                let previous = self.state.take().ok_or(STALE)?;
                if profile as usize >= previous.view.profiles.len()
                    || self.identify().await? != previous.device
                    || self.active().await? != previous.view.profile
                {
                    return Err(STALE.into());
                }
                self.send(&[2, 3, 2, profile], 2).await?;
                if self.active().await? != profile {
                    return Err(VERIFY.into());
                }
            }
            Command::Apply {
                profile,
                keys,
                light,
                palette,
            } => {
                let cached = self.state.take().ok_or(STALE)?;
                if cached.view.profile != profile || self.read().await? != cached {
                    return Err(STALE.into());
                }
                // Construct and validate ALL edits before the first write.
                let edits = plan(&cached, keys, light, palette)?;
                self.apply(&edits, profile).await?;
            }
        }
        let state = self.read().await?;
        let result = json!(state.view);
        self.state = Some(state);
        Ok(result)
    }

    async fn apply(&mut self, edits: &[Edit], profile: u8) -> Result<()> {
        for group in [2, 3, 4] {
            let mut changed = false;
            for edit in edits.iter().filter(|e| e.group == group) {
                if self.active().await? != profile {
                    return Err(STALE.into());
                }
                self.send(&edit.write, 2).await?;
                self.verify(edit).await?;
                changed = true;
            }
            if changed {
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
        let read = self.get(&edit.check).await?;
        let start = edit.check.len();
        if read[start..edit.end] != edit.write[start..edit.end] {
            return Err(VERIFY.into());
        }
        Ok(())
    }
}

struct Edit {
    group: u8,
    write: Frame,
    check: Vec<u8>,
    end: usize,
}

fn sensor_edit(state: &State, idx: usize, next: Travel) -> Result<Edit> {
    let key = &state.view.keys[idx];
    let old = key.travel;
    let limit = key.range;
    let mut write = report(&[4, 2, key.pos.row, key.pos.col, next.mode]);
    // Preserve the exact axis ID, calibration state, switch range and coefficient.
    write[19..27].copy_from_slice(&state.sensors[idx][19..27]);
    let distances = |t: Travel| [t.press, t.release, t.first, t.down, t.up, t.top, t.bottom];
    for (i, (value, before)) in distances(next).into_iter().zip(distances(old)).enumerate() {
        if value != before && (value > limit || (i < 5 && value < state.view.step)) {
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
    light: Option<Light>,
    palette: Option<[[u8; 3]; 8]>,
) -> Result<Vec<Edit>> {
    let view = &state.view;
    let mut edits = Vec::new();
    let mut used = vec![false; view.keys.len()];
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
        if change.travel != key.travel {
            edits.push(sensor_edit(state, idx, change.travel)?);
        }
        if change.code != key.code {
            if !matches!(change.code, 4..=82 | 224..=231)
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
    if let Some(rgb) = palette.filter(|p| p != &view.palette) {
        if rgb[0] != view.palette[0] || view.effects == 0 {
            return Err(INVALID.into());
        }
        let mut write = report(&[5, 2, 0, 1]);
        write[4..36].copy_from_slice(&state.palette[4..36]);
        for (i, [r, g, b]) in rgb.into_iter().enumerate() {
            write[4 + i * 4..7 + i * 4].copy_from_slice(&[b, g, r]);
        }
        edits.push(Edit {
            group: 3,
            write,
            check: vec![5, 1, 0, 1],
            end: 36,
        });
    }
    if let Some(l) = light.filter(|l| l != &view.light) {
        if l.power > 3
            || l.effect >= view.effects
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
                0,
                0,
                l.power,
                l.effect,
                l.brightness,
                l.speed,
                l.direction,
                l.slot,
            ]),
            check: vec![5, 1, 0, 0],
            end: 10,
        });
    }
    Ok(edits)
}
