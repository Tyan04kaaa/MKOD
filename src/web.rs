//! Thin WASM binding. Only the browser-specific permission dialog and HID
//! event subscription live in JS. One adapter per open device.
use crate::{Command, MODELS, Result, Session, Transport, model, preview};
use js_sys::{Function, Promise, Uint8Array};
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::JsFuture;

#[wasm_bindgen]
pub fn catalog() -> String {
    serde_json::to_string(&MODELS.map(preview)).unwrap()
}

struct WebHid(Function);
impl Transport for WebHid {
    async fn exchange(&mut self, id: u8, bytes: &[u8]) -> Result<Vec<u8>> {
        let out = Uint8Array::from(bytes);
        let promise = self
            .0
            .call2(&JsValue::NULL, &id.into(), &out)
            .map_err(|_| "Не удалось отправить запрос WebHID.")?;
        let reply = JsFuture::from(Promise::resolve(&promise))
            .await
            .map_err(|e| {
                e.as_string()
                    .unwrap_or_else(|| "Нет ответа от USB. Подключите устройство заново.".into())
            })?;
        Ok(Uint8Array::new(&reply).to_vec())
    }
}

#[wasm_bindgen]
pub struct Keyboard(Session<WebHid>);

#[wasm_bindgen]
impl Keyboard {
    #[wasm_bindgen(constructor)]
    pub fn new(vid: u16, pid: u16, page: u16, usage: u16, exchange: Function) -> Result<Keyboard> {
        let board = model(vid, pid, page, usage).ok_or("Неизвестная клавиатура.")?;
        Ok(Keyboard(Session::new(board, WebHid(exchange))))
    }

    pub async fn run(&mut self, message: String) -> Result<String> {
        let command: Command = serde_json::from_str(&message).map_err(|_| "Ошибка параметров.")?;
        Ok(self.0.run(command).await?.to_string())
    }
}
