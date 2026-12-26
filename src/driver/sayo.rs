//! SayoDevice O3C stock API v2. Frame lengths include the command header.
//! Only single, complete commands are accepted. See PROTOCOL.md for sources.
use super::{Command, Transport};
use crate::{Board, Capabilities, Result, Snapshot, preview};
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
const UNSUPPORTED: &str = "Для O3C доступны обычные назначения FN0 и тест трёх датчиков.";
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
        if data.len() != 6 {
            return Err(BAD.into());
        }
        let values = std::array::from_fn(|i| u16_at(&data, 2 * i));
        if values.iter().any(|v| *v > 8000) {
            return Err(BAD.into());
        }
        Ok(values)
    }

    async fn read(&mut self) -> Result<State> {
        let info = self.request(0, 0, &[]).await?;
        if info.len() < 4 || u32::from(u16_at(&info, 0)) != self.board.board_id {
            return Err("Подключённое устройство не подтвердило модель O3C.".into());
        }
        self.depth().await?;
        let mut view = preview(self.board);
        view.firmware = format!("{}.{}", info[3], info[2]);
        view.protocol = "2".into();
        let mut records = Vec::new();
        for (i, key) in view.keys.iter_mut().enumerate() {
            let data = self.request(0x10, i as u8, &[]).await?;
            if data.len() != 56
                || data[0] != 1
                || u16_at(&data, 4) != 1000 + 2000 * i as u16
                || u16_at(&data, 6) != 3000
                || u16_at(&data, 8) != 1800
                || u16_at(&data, 10) != 1800
            {
                return Err("Раскладка O3C не подтверждена. Проверьте ревизию.".into());
            }
            let code = binding(&data);
            key.code = code.unwrap_or_default();
            key.mappable = code.is_some();
            records.push(data);
        }
        Ok(State { view, records })
    }

    pub async fn execute(&mut self, command: Command) -> Result<Value> {
        match command {
            Command::Read => self.state = None,
            Command::Depth => {
                self.state.as_ref().ok_or(STALE)?;
                return Ok(json!(self.depth().await?));
            }
            Command::Apply {
                profile: 0,
                keys,
                light: None,
                palette: None,
                codes,
                system,
                leds,
                strip: None,
            } => {
                if !codes.is_empty() || system.is_some() || leds.is_some() {
                    return Err(UNSUPPORTED.into());
                }
                let old = self.state.take().ok_or(STALE)?;
                if self.read().await? != old {
                    return Err(STALE.into());
                }
                let mut edits = Vec::new();
                let mut seen = [false; 3];
                for change in keys {
                    let i = usize::from(change.col);
                    let key = old.view.keys.get(i).ok_or(UNSUPPORTED)?;
                    if change.preset.is_some()
                        || change.row != 0
                        || seen[i]
                        || !key.mappable
                        || change.travel != key.travel
                        || !matches!(change.code,4..=82 | 224..=231)
                    {
                        return Err(UNSUPPORTED.into());
                    }
                    seen[i] = true;
                    if change.code == key.code {
                        continue;
                    }
                    let mut data = old.records[i].clone();
                    // Preserve geometry, all other layers, scripts and flags.
                    (data[20], data[21]) = if change.code >= 224 {
                        (1u8 << (change.code - 224), 0)
                    } else {
                        (0, change.code as u8)
                    };
                    edits.push((change.col, data));
                }
                for (i, record) in &edits {
                    self.request(0x10, *i, record).await?;
                    if self.request(0x10, *i, &[]).await? != *record {
                        return Err(VERIFY.into());
                    }
                }
                if !edits.is_empty() {
                    self.request(0x0d, 0, &[]).await?;
                }
                let current = self.read().await?;
                if edits
                    .iter()
                    .any(|(i, r)| current.records[usize::from(*i)] != *r)
                {
                    return Err(VERIFY.into());
                }
                self.state = Some(current);
            }
            _ => return Err(UNSUPPORTED.into()),
        }
        if self.state.is_none() {
            self.state = Some(self.read().await?);
        }
        Ok(json!(self.state.as_ref().ok_or(STALE)?.view))
    }
}
