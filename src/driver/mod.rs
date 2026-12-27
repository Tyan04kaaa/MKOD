mod curves;
mod sayo;
mod sparklink;

pub(crate) const RATES: [u16; 6] = [8000, 4000, 2000, 1000, 500, 250];

use crate::{Board, Capabilities, Led, Light, Result, Travel, boards::Protocol};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sparklink::SparkLink;

/// One named HID collection, one request in flight. Native and WebHID transports
/// supply report ID separately, and never expose a raw command to the UI.
pub trait Transport {
    fn exchange(&mut self, report_id: u8, bytes: &[u8]) -> impl Future<Output = Result<Vec<u8>>>;
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SensorPreset {
    pub curve: u16,
    pub range: u16,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Change {
    row: u8,
    col: u8,
    code: u16,
    travel: Travel,
    preset: Option<SensorPreset>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CodeChange {
    pub layer: u8,
    pub row: u8,
    pub col: u8,
    pub code: u16,
}

/// One advanced-key record from family 06. Distances are micrometres, times ms.
#[derive(Debug, Deserialize)]
#[serde(tag = "type", deny_unknown_fields)]
pub enum AdvancedSpec {
    #[serde(rename = "NONE")]
    None,
    #[serde(rename = "DKS")]
    Dks {
        keycodes: [u16; 4],
        travels: [u8; 4],
        deadzones: [u16; 2],
    },
    #[serde(rename = "MPT")]
    Mpt {
        keycodes: [u16; 3],
        depths: [u16; 3],
    },
    #[serde(rename = "MT")]
    Mt { keycodes: [u16; 2], time: u16 },
    #[serde(rename = "TGL")]
    Tgl { keycode: u16, time: u16 },
    #[serde(rename = "END")]
    End { keycodes: [u16; 2], delay: u16 },
    #[serde(rename = "SOCD")]
    Socd {
        #[serde(rename = "pairedRow")]
        paired_row: u8,
        #[serde(rename = "pairedCol")]
        paired_col: u8,
        keycodes: [u16; 2],
        delay: u16,
        mode: u8,
    },
    #[serde(rename = "RS")]
    Rs {
        #[serde(rename = "pairedRow")]
        paired_row: u8,
        #[serde(rename = "pairedCol")]
        paired_col: u8,
        keycodes: [u16; 2],
        delay: u16,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MacroAction {
    code: u16,
    delay: u16,
    down: bool,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MacroSlot {
    valid: bool,
    mode: u8,
    repeat: u16,
    actions: Vec<MacroAction>,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Options {
    sleep: u16,
    shake: bool,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub enum Command {
    Read,
    ActiveProfile,
    Depth,
    Rate {
        hz: u16,
    },
    SplitLighting {
        enabled: bool,
    },
    Switch {
        profile: u8,
    },
    Apply {
        profile: u8,
        // A slot change may need to re-select settings shared by firmware.
        // Validate and verify those edits normally, without a flash commit.
        #[serde(default)]
        transient: bool,
        keys: Vec<Change>,
        #[serde(default)]
        codes: Vec<CodeChange>,
        system: Option<u8>,
        light: Option<Light>,
        palette: Option<[[u8; 3]; 8]>,
        leds: Option<Vec<Led>>,
        strip: Option<crate::Strip>,
        lower: Option<Vec<Led>>,
        pad: Option<crate::PadOptions>,
        #[serde(rename = "fnLeds")]
        fn_leds: Option<Vec<Vec<Led>>>,
    },
    RenameProfile {
        profile: u8,
        name: String,
    },
    LightFrame {
        area: u8,
    },
    OptionsRead,
    OptionsSet {
        profile: u8,
        before: Options,
        next: Options,
    },
    MacroRead {
        slot: u8,
    },
    MacroSet {
        profile: u8,
        slot: u8,
        data: MacroSlot,
    },
    AdvancedRead,
    AdvancedSet {
        row: u8,
        col: u8,
        record: AdvancedSpec,
    },
    AdvancedClear {
        row: u8,
        col: u8,
    },
    CalibrateStart,
    CalibrateStop {
        save: bool,
    },
    CalibrateRead,
}

// Drivers own their device-specific state, including the last verified read.
pub struct Session<T>(Backend<T>);

enum Backend<T> {
    SparkLink(Box<SparkLink<T>>),
    Sayo(Box<sayo::Sayo<T>>),
}

pub(crate) fn preview_capabilities(protocol: Protocol) -> Capabilities {
    match protocol {
        Protocol::SparkLinkV2 => sparklink::capabilities(3, 20),
        Protocol::SayoV2 => Capabilities {
            actuation: true,
            rapid_trigger: true,
            dead_zones: true,
            lighting: true,
            ..sayo::CAPABILITIES
        },
    }
}

impl<T: Transport> Session<T> {
    pub fn new(board: Board, transport: T) -> Self {
        Self(match board.protocol {
            Protocol::SparkLinkV2 => Backend::SparkLink(Box::new(SparkLink::new(board, transport))),
            Protocol::SayoV2 => Backend::Sayo(Box::new(sayo::Sayo::new(board, transport))),
        })
    }

    pub async fn run(&mut self, command: Command) -> Result<Value> {
        match &mut self.0 {
            Backend::SparkLink(driver) => driver.execute(command).await,
            Backend::Sayo(driver) => driver.execute(command).await,
        }
    }
}
