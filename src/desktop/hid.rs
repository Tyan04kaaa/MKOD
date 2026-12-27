use hidapi::{DeviceInfo, HidApi, HidDevice};
use mkod::{Board, Command, Result, Session, Transport, model};
use serde_json::Value;

pub struct Native(HidDevice);

impl Transport for Native {
    async fn exchange(&mut self, id: u8, bytes: &[u8]) -> Result<Vec<u8>> {
        let mut payload = Vec::with_capacity(1 + bytes.len());
        payload.push(id);
        payload.extend_from_slice(bytes);
        if self
            .0
            .write(&payload)
            .map_err(|e| format!("Ошибка USB: {e}"))?
            != payload.len()
        {
            return Err("Неполный запрос USB.".into());
        }
        let mut reply = [0; 1025];
        let mut deadline = std::time::Instant::now() + std::time::Duration::from_millis(1500);
        let mut pending_depth = None;
        loop {
            let left = deadline
                .saturating_duration_since(std::time::Instant::now())
                .as_millis() as i32;
            let n = self
                .0
                .read_timeout(&mut reply, left)
                .map_err(|e| format!("Ошибка чтения HID: {e}"))?;
            if n == 0 || left == 0 {
                if let Some(frame) = pending_depth {
                    return Ok(frame);
                }
                return Err("Нет ответа. Проверьте кабель и закройте другие драйверы.".into());
            }
            if id == 0 {
                let frame = if n == 65 && reply[0] == 0 {
                    &reply[1..n]
                } else {
                    &reply[..n]
                };
                // Depth polling can leave stale row replies in the HID queue.
                // Only a reply echoing this request header belongs to the caller.
                let header = match bytes {
                    [3..=5 | 19, 1 | 3, ..] | [6, 1, ..] | [7, 3, ..] => 4,
                    [7, 1, ..] => 3,
                    _ => 2,
                };
                if frame.starts_with(&bytes[..header])
                    || (matches!(bytes, [2, 10 | 18, 0, ..]) && frame.starts_with(&[2, 255]))
                {
                    return Ok(frame.to_vec());
                }
                continue;
            }
            if n >= 8 && reply[0] == id && reply[1] == bytes[0] && reply[6..8] == bytes[5..7] {
                if matches!(id, 0x21 | 0x22) && reply[4..8] == [4, 0x40, 0x15, 1] {
                    if pending_depth.is_none() {
                        pending_depth = Some(reply[1..n].to_vec());
                        deadline = deadline
                            .min(std::time::Instant::now() + std::time::Duration::from_millis(28));
                    }
                    continue;
                }
                return Ok(reply[1..n].to_vec());
            }
        }
    }
}

/// Only an opaque, process-local handle and the catalogue entry go to the UI.
/// A list index is unsafe here: plugging a second device can reorder the list.
#[derive(Clone, Copy, serde::Serialize)]
pub struct Choice {
    pub id: u32,
    pub board: Board,
}

#[derive(PartialEq, Eq)]
struct Endpoint {
    board: Board,
    path: std::ffi::CString,
    serial: Option<String>,
    #[cfg(target_os = "linux")]
    inode: u64,
}

fn identify(info: &DeviceInfo) -> Option<Board> {
    model(
        info.vendor_id(),
        info.product_id(),
        info.usage_page(),
        info.usage(),
    )
}

impl Endpoint {
    fn from_info(info: &DeviceInfo) -> Option<Self> {
        let board = identify(info)?;
        #[cfg(target_os = "linux")]
        let inode = {
            // Even a very quick unplug/replug may reuse /dev/hidrawN.
            use std::os::unix::{ffi::OsStrExt, fs::MetadataExt};
            let path = std::ffi::OsStr::from_bytes(info.path().to_bytes());
            std::fs::metadata(path).ok()?.ino()
        };
        Some(Self {
            board,
            path: info.path().to_owned(),
            serial: info.serial_number().map(str::to_owned),
            #[cfg(target_os = "linux")]
            inode,
        })
    }
}

#[derive(Default)]
pub struct Devices {
    next_id: u32,
    choices: Vec<(u32, Endpoint)>,
    current: Option<(u32, Session<Native>)>,
}

impl Devices {
    fn update(&mut self, endpoints: impl Iterator<Item = Endpoint>) -> Vec<Choice> {
        let mut next = Vec::new();
        for endpoint in endpoints {
            if next.iter().any(|(_, e)| *e == endpoint) {
                continue;
            }
            let id = match self.choices.iter().find(|(_, e)| *e == endpoint) {
                Some((id, _)) => *id,
                None => {
                    self.next_id += 1;
                    self.next_id
                }
            };
            next.push((id, endpoint));
        }
        next.sort_by_key(|(id, _)| *id);
        if let Some((active, _)) = &self.current
            && !next.iter().any(|(id, _)| id == active)
        {
            self.disconnect();
        }
        self.choices = next;
        self.choices
            .iter()
            .map(|(id, e)| Choice {
                id: *id,
                board: e.board,
            })
            .collect()
    }

    pub fn list(&mut self) -> Result<Vec<Choice>> {
        let api = HidApi::new().map_err(|e| e.to_string())?;
        Ok(self.update(api.device_list().filter_map(Endpoint::from_info)))
    }

    pub fn connect(&mut self, id: u32) -> Result<Value> {
        let (_, endpoint) = self
            .choices
            .iter()
            .find(|(n, _)| *n == id)
            .ok_or("Обновите список устройств.")?;
        let api = HidApi::new().map_err(|e| e.to_string())?;
        let live = api
            .device_list()
            .find(|d| {
                d.path() == endpoint.path.as_c_str()
                    && Endpoint::from_info(d).as_ref() == Some(endpoint)
            })
            .ok_or("Клавиатура отключена.")?;
        let device = live
            .open_device(&api)
            .map_err(|e| format!("Нет доступа к HID. В Linux проверьте правила udev. {e}"))?;
        if identify(&device.get_device_info().map_err(|e| e.to_string())?) != Some(endpoint.board) {
            return Err("Конфигурационный интерфейс изменился.".into());
        }
        let mut session = Session::new(endpoint.board, Native(device));
        let snapshot = pollster::block_on(session.run(Command::Read))?;
        self.current = Some((id, session));
        Ok(snapshot)
    }

    pub fn run(&mut self, id: u32, cmd: Command) -> Result<Value> {
        let (active, session) = self
            .current
            .as_mut()
            .ok_or("Сначала подключите клавиатуру.")?;
        if *active != id {
            return Err("Активная клавиатура изменилась. Подключите её заново.".into());
        }
        pollster::block_on(session.run(cmd))
    }

    pub fn disconnect(&mut self) {
        self.current = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mkod::MODELS;

    fn endpoint(path: &str, model: usize) -> Endpoint {
        Endpoint {
            board: MODELS[model],
            path: std::ffi::CString::new(path).unwrap(),
            serial: None,
            #[cfg(target_os = "linux")]
            inode: 1,
        }
    }

    #[test]
    fn scan_handles_survive_reordering_but_not_replacement() {
        let mut devices = Devices::default();
        let first = devices.update([endpoint("a", 0), endpoint("b", 0)].into_iter());
        assert_ne!(first[0].id, first[1].id);
        let reordered =
            devices.update([endpoint("b", 0), endpoint("a", 0), endpoint("a", 0)].into_iter());
        assert_eq!(reordered.len(), 2);
        assert_eq!(reordered[0].id, first[0].id);
        assert_eq!(reordered[1].id, first[1].id);
        let replaced = devices.update([endpoint("a", 1)].into_iter());
        assert_ne!(replaced[0].id, first[0].id);
        assert_eq!(replaced[0].board, MODELS[1]);
        devices.update(std::iter::empty());
        let replug = devices.update([endpoint("a", 1)].into_iter());
        assert_ne!(replug[0].id, replaced[0].id);
        assert!(devices.connect(replaced[0].id).is_err());
    }
}
