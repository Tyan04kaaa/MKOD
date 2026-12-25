mod sparklink;

use crate::{Board, Capabilities, Light, Result, Travel, boards::Protocol};
use serde::Deserialize;
use serde_json::Value;
use sparklink::SparkLink;

/// One named HID collection, one request in flight. Native and WebHID transports
/// supply report ID separately, and never expose a raw command to the UI.
pub trait Transport {
    fn exchange(&mut self, report_id: u8, bytes: &[u8]) -> impl Future<Output = Result<Vec<u8>>>;
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Change {
    row: u8,
    col: u8,
    code: u16,
    travel: Travel,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub enum Command {
    Read,
    Depth,
    Switch {
        profile: u8,
    },
    Apply {
        profile: u8,
        keys: Vec<Change>,
        light: Option<Light>,
        palette: Option<[[u8; 3]; 8]>,
    },
}

// Drivers own their device-specific state, including the last verified read.
pub struct Session<T>(Backend<T>);

enum Backend<T> {
    SparkLink(SparkLink<T>),
}

pub(crate) fn preview_capabilities(protocol: Protocol) -> Capabilities {
    match protocol {
        Protocol::SparkLinkV2 => sparklink::capabilities(3, 20),
    }
}

impl<T: Transport> Session<T> {
    pub fn new(board: Board, transport: T) -> Self {
        Self(match board.protocol {
            Protocol::SparkLinkV2 => Backend::SparkLink(SparkLink::new(board, transport)),
        })
    }

    pub async fn run(&mut self, command: Command) -> Result<Value> {
        match &mut self.0 {
            Backend::SparkLink(driver) => driver.execute(command).await,
        }
    }
}
