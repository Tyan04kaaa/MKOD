//! SayoDevice O3C stock API v2. Frame lengths include the command header.
//! Only single, complete commands are accepted. See PROTOCOL.md for sources.
mod packet;
use super::{Command, Transport};
use crate::{Board, Capabilities, Led, Pad, PadOptions, Result, Snapshot, Travel, preview};
use packet::{Address, Reply};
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

fn depths(data: &[u8]) -> Result<[u16; 3]> {
    let values = match data.len() {
        6 => std::array::from_fn(|i| u16_at(data, 2 * i)),
        3 => std::array::from_fn(|i| u16::from(data[i]) * 50),
        n => return Err(format!("получено {n} байт вместо 3 или 6.")),
    };
    if values.iter().any(|v| *v > 8000) {
        return Err(format!("значение вне диапазона ({} байт).", data.len()));
    }
    Ok(values)
}

// On affected FF12 devices, compare stable fields only. Live depth, raw
// sensor samples and uptime vary. This path never permits writes.
fn consistent(command: u8, a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len()
        && match command {
            0 => a.len() >= 4 && a[..4] == b[..4] && a.get(12..) == b.get(12..),
            2 => a.len() >= 16 && a[12..16] == b[12..16],
            16 => a.len() == 56 && a == b,
            20 | 28 => decode_travel(command, a).is_some() && sensor_equal(command, a, b),
            21 => depths(a).is_ok() && depths(b).is_ok(),
            _ => false,
        }
}

// The SDK exposes raw_um independently in each AnalogKeyInfo record.
// raw_data is ADC output, not a distance. Never synthesize missing samples.
fn sensor_depth(cmd: u8, data: &[u8]) -> Option<u16> {
    decode_travel(cmd, data)?;
    let um = u16_at(data, if cmd == 20 { 12 } else { 2 });
    (um <= 8000).then_some(um)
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

    async fn exchange(&mut self, address: Address, echo: u8, data: &[u8]) -> Result<Reply> {
        let frame = address.encode(echo, data)?;
        let body = self
            .io
            .exchange(frame[0], &frame[1..])
            .await
            .map_err(|e| address.error(e))?;
        address.decode(echo, &body)
    }

    // Change the echo on the second attempt. A delayed response to the first
    // request must not count as the independent second reading.
    async fn query(
        &mut self,
        command: u8,
        index: u8,
        notice: &mut Option<String>,
    ) -> Result<Vec<u8>> {
        let address = Address::new(self.board.usage_page, command, index);
        let (data, retries): (&[u8], [u8; 2]) = match command {
            // Live polling has a different echo and a one-byte payload.
            0x15 if index == 1 => (&[0], [0x12, 0x12]),
            0 | 2 | 3 | 16 | 17 | 20 | 28 => (&[], [0x13, 0x03]),
            _ => return Err(UNSUPPORTED.into()), // in particular, never repeat Save
        };
        let mut previous: Option<Vec<u8>> = None;
        let mut first_error = None;
        let mut no_sample = false;
        for (attempt_index, attempt) in retries.into_iter().enumerate() {
            let result = self
                .exchange(address, attempt, data)
                .await
                .and_then(|reply| {
                    if command == 0x15 && reply.bytes.is_empty() {
                        return Ok(reply); // Only validated 0x4004 from 15/01.
                    }
                    if command == 0x15 {
                        depths(&reply.bytes).map_err(|e| address.error(e))?;
                    }
                    if reply.bytes.is_empty() && command != 0 {
                        return Err(address.error("пустой ответ без данных."));
                    }
                    Ok(reply)
                });
            match result {
                Ok(reply) if command == 0x15 && reply.bytes.is_empty() => {
                    if no_sample {
                        return Ok(Vec::new());
                    }
                    no_sample = true;
                }
                Ok(Reply {
                    bytes,
                    header_only: false,
                }) => {
                    if attempt_index == 0
                        && command == 0
                        && (bytes.len() < 4 || u16_at(&bytes, 0) != 9)
                    {
                        continue;
                    }
                    return Ok(bytes);
                }
                Ok(Reply {
                    bytes,
                    header_only: true,
                }) => {
                    if let Some(prev) = previous {
                        if !consistent(command, &prev, &bytes) {
                            return Err(
                                address.error("не удалось подтвердить данные двумя чтениями.")
                            );
                        }
                        notice.get_or_insert_with(|| {
                            address.error("контрольная сумма охватывает только заголовок.")
                        });
                        return Ok(bytes);
                    }
                    previous = Some(bytes);
                }
                Err(e) if attempt_index == 0 => first_error = Some(e),
                Err(e) => {
                    return Err(match first_error {
                        Some(first) if first != e => format!("{first} Повтор · {e}"),
                        _ => e,
                    });
                }
            }
        }
        Err(first_error
            .unwrap_or_else(|| address.error("нет двух согласованных ответов с полной длиной.")))
    }

    // Every readback after a write requires a full checksum.
    async fn checked(&mut self, command: u8, index: u8) -> Result<Vec<u8>> {
        let mut issue = None;
        let bytes = self.query(command, index, &mut issue).await?;
        match issue {
            None => Ok(bytes),
            Some(reason) => Err(reason),
        }
    }

    async fn sample(&mut self, command: u8, index: u8, limited: bool) -> Result<Vec<u8>> {
        if limited {
            self.query(command, index, &mut None).await
        } else {
            self.checked(command, index).await
        }
    }

    async fn write(&mut self, command: u8, index: u8, data: &[u8]) -> Result<()> {
        if !matches!(command, 3 | 13 | 16 | 17 | 20 | 28) {
            return Err(UNSUPPORTED.into());
        }
        let address = Address::new(self.board.usage_page, command, index);
        let reply = self.exchange(address, 0x13, data).await?;
        if reply.header_only {
            return Err(address.error("контрольная сумма записи не подтверждена."));
        }
        Ok(())
    }

    async fn read(&mut self) -> Result<State> {
        let mut issue = None;
        let identity = self.query(0, 0, &mut issue).await;
        let info = identity.as_deref().unwrap_or_default();
        let model = info.get(..2).map_or(0, |b| u16_at(b, 0));
        let ver = info.get(2..4).map_or(0, |b| u16_at(b, 0));
        let api = info.get(12..).unwrap_or_default();
        let confirmed = model == 9 && info.len() >= 4;
        let sys = if !confirmed || api.contains(&2) || issue.is_some() {
            self.query(2, 0, &mut issue).await.unwrap_or_default()
        } else {
            Vec::new()
        };
        let sys_matches = sys.len() >= 16
            && u16_at(&sys, 12) == self.board.vendor_id
            && u16_at(&sys, 14) == self.board.product_id;
        if sys.len() >= 16 && !sys_matches {
            return Err(Address::new(self.board.usage_page, 2, 0).error(format!(
                "другой USB ID {:04X}:{:04X}.",
                u16_at(&sys, 12),
                u16_at(&sys, 14)
            )));
        }
        // A failed DeviceInfo is never evidence of a missing model code. An
        // independent, matching SystemInfo is mandatory in that case.
        if let Err(e) = &identity {
            if !sys_matches {
                return Err(e.clone());
            }
            issue = Some(e.clone());
        }
        let missing_id = model == 0 || model == u16::MAX;
        let has_config = api.contains(&16) && api.contains(&21);
        if !confirmed && !sys_matches && !missing_id && !has_config {
            return Err(Address::new(self.board.usage_page, 0, 0).error(format!(
                "неизвестная модель {model:04X} ({} байт), версия {}.{}. SysInfo не подтверждён.",
                info.len(),
                ver >> 8,
                ver & 255
            )));
        }
        if !confirmed {
            issue.get_or_insert_with(|| {
                Address::new(self.board.usage_page, 0, 0).error(format!(
                    "код модели {model:04X} не подтверждён ({} байт).",
                    info.len()
                ))
            });
        }
        let mut view = preview(self.board);
        view.firmware = if info.len() < 4 {
            "—".into()
        } else {
            format!("{}.{}", ver >> 8, ver & 255)
        };
        view.protocol = "2".into();
        view.capabilities = CAPABILITIES;
        view.capabilities.live_depth = false;
        view.leds.clear();
        view.effects = 0;
        view.rates.clear();
        view.hz = 0;
        let mut pad = Pad {
            analog: 0,
            depth_via_keys: false,
            model,
            read_only: true,
            connection_issue: None,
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
            let data = match self.query(0x10, i as u8, &mut issue).await {
                Ok(data) => data,
                Err(e) if confirmed && issue.is_none() => {
                    // Verified board and depth, but no usable mappings. Show
                    // the tester alone, never the demo's default bindings.
                    issue = Some(e);
                    view.capabilities.remap = false;
                    break;
                }
                Err(e) => return Err(e),
            };
            if !geometry(&data, i) {
                return Err(
                    Address::new(self.board.usage_page, 16, i as u8).error(format!(
                        "раскладка v1 не подтверждена. Код {model:04X}, запись {} байт.",
                        data.len()
                    )),
                );
            }
            for (layer, codes) in view.layers.iter_mut().enumerate() {
                let code = binding(&data[8 * layer..]);
                codes[i] = code.unwrap_or_default();
                pad.editable[layer][i] = code.is_some();
            }
            key.code = view.layers[0][i];
            key.mappable = pad.editable[0][i];
            records.push(data);
        }
        if !view.capabilities.remap {
            for key in &mut view.keys {
                key.code = 0;
            }
            for layer in &mut view.layers {
                layer.fill(0);
            }
            records.clear();
        }
        // Live telemetry is optional. In particular, a permanent 4004 on
        // 15/01 must not veto the three independently verified KeyInfo rows.
        let no_batch = match self.query(0x15, 1, &mut issue).await {
            Ok(data) if data.is_empty() => true,
            Ok(_) => {
                view.capabilities.live_depth = true;
                false
            }
            Err(e) => {
                issue.get_or_insert(e);
                false
            }
        };
        let mut options = Vec::new();
        if api.contains(&3)
            && let Ok(b) = self.checked(3, 0).await
            && (24..=56).contains(&b.len())
        {
            pad.options = Some(options_at(&b, false));
            pad.limits = Some(options_at(&b, true));
            if let Some(&hz) = USB.get(b[22] as usize)
                && b[22] <= b[23]
                && b[23] <= 3
            {
                view.hz = hz;
                if issue.is_none() && b[23] > 0 {
                    view.rates = USB[..=b[23] as usize].to_vec();
                    view.rates.sort_unstable_by(|a, b| b.cmp(a));
                }
            }
            options = b;
        }
        let mut sensors = Vec::new();
        let cmd = if api.contains(&28) {
            28
        } else if ver < 120
            && (api.contains(&20) || (no_batch && api.is_empty() && records.len() == 3))
        {
            20
        } else {
            0
        };
        if cmd != 0 {
            for i in 0..3 {
                let Ok(data) = self.query(cmd, i, &mut issue).await else {
                    break;
                };
                let Some((t, range)) = decode_travel(cmd, &data) else {
                    break;
                };
                sensors.push((data, t, range));
            }
            if sensors.len() == 3 {
                if !api.contains(&cmd) {
                    issue.get_or_insert_with(|| "Версия Analog Key не объявлена платой.".into());
                }
                pad.analog = cmd;
                pad.depth_via_keys = no_batch
                    && sensors
                        .iter()
                        .all(|(b, _, _)| sensor_depth(cmd, b).is_some());
                view.capabilities.live_depth |= pad.depth_via_keys;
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
        if !view.capabilities.remap && !view.capabilities.live_depth && !view.capabilities.actuation
        {
            return Err(issue.unwrap_or_else(|| UNSUPPORTED.to_string()));
        }
        pad.read_only = issue.is_some();
        pad.connection_issue = issue;
        if pad.read_only {
            view.rates.clear();
            for layer in &mut pad.editable {
                layer.fill(false);
            }
            for key in &mut view.keys {
                key.mappable = false;
            }
        }
        let mut lamps = Vec::new();
        if api.contains(&17) {
            for i in 0..3 {
                let Ok(data) = self.checked(17, i).await else {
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
                view.leds = layers.next().ok_or(UNSUPPORTED)?;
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
        if current.view.pad.as_ref().is_none_or(|p| p.read_only)
            || old.view != current.view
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
            self.write(*cmd, *i, data).await?;
            let got = self.checked(*cmd, *i).await?;
            if !sensor_equal(*cmd, &got, data) {
                return Err(VERIFY.into());
            }
        }
        if !edits.is_empty() {
            self.write(13, 0, &[]).await?;
        }
        let after = self.read().await?;
        if after.view.pad.as_ref().is_none_or(|p| p.read_only) {
            return Err(VERIFY.into());
        }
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
            Command::ActiveProfile => return Ok(json!({"profile": 0})),
            Command::Read => self.state = None,
            Command::Depth => {
                let view = &self.state.as_ref().ok_or(STALE)?.view;
                if !view.capabilities.live_depth {
                    return Err(UNSUPPORTED.into());
                }
                let pad = view.pad.as_ref().ok_or(STALE)?;
                let (cmd, limited) = (pad.analog, pad.read_only);
                if !pad.depth_via_keys {
                    let data = self.sample(0x15, 1, limited).await?;
                    if !data.is_empty() {
                        return Ok(json!(depths(&data)?));
                    }
                }
                if !matches!(cmd, 20 | 28) {
                    return Err("В этой версии O3C нет доступного теста датчиков.".into());
                }
                let mut values = [0; 3];
                for (i, v) in values.iter_mut().enumerate() {
                    let data = self.sample(cmd, i as u8, limited).await?;
                    *v = sensor_depth(cmd, &data).ok_or(UNSUPPORTED)?;
                }
                if let Some(pad) = self.state.as_mut().and_then(|s| s.view.pad.as_mut()) {
                    pad.depth_via_keys = true;
                }
                return Ok(json!(values));
            }
            Command::Rate { hz } => {
                let view = &self.state.as_ref().ok_or(STALE)?.view;
                if !view.rates.contains(&hz) || view.hz == hz {
                    return Err(UNSUPPORTED.into());
                }
                let mut data = self.fresh().await?.options;
                data[22] = USB.iter().position(|n| *n == hz).ok_or(UNSUPPORTED)? as u8;
                self.write(3, 0, &data).await?;
                if self.checked(3, 0).await? != data {
                    return Err(VERIFY.into());
                }
                let ack = self.write(13, 0, &[]).await.is_ok();
                return Ok(json!({"reconnect":true,"ack":ack}));
            }
            Command::Apply {
                profile: 0,
                transient: false,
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
