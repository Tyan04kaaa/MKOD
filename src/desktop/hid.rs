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
        let mut reply = [0; 65];
        let n = self
            .0
            .read_timeout(&mut reply, 1500)
            .map_err(|e| format!("Ошибка чтения HID: {e}"))?;
        match n {
            0 => Err("Нет ответа. Проверьте кабель и закройте другие драйверы.".into()),
            65 if reply[0] == id => Ok(reply[1..].to_vec()),
            _ => Ok(reply[..n].to_vec()),
        }
    }
}

#[derive(Default)]
pub struct Devices {
    choices: Vec<(Board, DeviceInfo)>,
    current: Option<(DeviceInfo, Session<Native>)>,
}

fn identify(info: &DeviceInfo) -> Option<Board> {
    model(
        info.vendor_id(),
        info.product_id(),
        info.usage_page(),
        info.usage(),
    )
}

impl Devices {
    pub fn list(&mut self) -> Result<Vec<Board>> {
        let api = HidApi::new().map_err(|e| e.to_string())?;
        self.choices = api
            .device_list()
            .filter_map(|device| Some((identify(device)?, device.clone())))
            .collect();
        Ok(self.choices.iter().map(|x| x.0).collect())
    }

    pub fn connect(&mut self, index: usize) -> Result<Value> {
        let (board, info) = self
            .choices
            .get(index)
            .ok_or("Обновите список устройств.")?;
        let api = HidApi::new().map_err(|e| e.to_string())?;
        // Recheck the path, which the OS can reuse after a USB disconnect.
        let live = api
            .device_list()
            .find(|d| d.path() == info.path() && identify(d) == Some(*board))
            .ok_or("Клавиатура отключена.")?;
        let device = live
            .open_device(&api)
            .map_err(|e| format!("Нет доступа к HID. В Linux проверьте правила udev. {e}"))?;
        if identify(&device.get_device_info().map_err(|e| e.to_string())?) != Some(*board) {
            return Err("Конфигурационный интерфейс изменился.".into());
        }
        let mut session = Session::new(*board, Native(device));
        let snapshot = pollster::block_on(session.run(Command::Read))?;
        self.current = Some((live.clone(), session));
        Ok(snapshot)
    }
    pub fn run(&mut self, cmd: Command) -> Result<Value> {
        pollster::block_on(
            self.current
                .as_mut()
                .ok_or("Сначала подключите клавиатуру.")?
                .1
                .run(cmd),
        )
    }
    pub fn attached(&self) -> Result<bool> {
        let Some((info, _)) = &self.current else {
            return Ok(false);
        };
        let api = HidApi::new().map_err(|e| e.to_string())?;
        Ok(api
            .device_list()
            .any(|d| d.path() == info.path() && identify(d) == identify(info)))
    }
    pub fn disconnect(&mut self) {
        self.current = None;
    }
}
