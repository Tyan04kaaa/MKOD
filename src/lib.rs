//! MKOD — hardware-independent editor state and USB protocols.
//! The native executable and WebAssembly library use the same state machine.
mod boards;
mod driver;
#[cfg(target_arch = "wasm32")]
mod web;

pub use boards::{Board, MODELS, model};
pub use driver::{Command, Session, Transport};

use serde::{Deserialize, Serialize};

pub type Result<T> = std::result::Result<T, String>;

/// A stable physical position, independent of the current key assignment.
/// Coordinates and widths are in quarter-key units.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Position {
    pub row: u8,
    pub col: u8,
    pub x: u8,
    pub y: u8,
    pub width: u8,
    pub original: u16,
}

/// Distances use integer micrometres all the way to the UI.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Travel {
    pub mode: u8,
    pub press: u16,
    pub release: u16,
    pub first: u16,
    pub down: u16,
    pub up: u16,
    pub top: u16,
    pub bottom: u16,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Key {
    #[serde(flatten)]
    pub pos: Position,
    pub code: u16,
    pub travel: Travel,
    pub range: u16,
    pub axis: Option<u16>,
    pub coefficient: Option<u16>,
    pub curve: Option<u16>,
    pub mappable: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Light {
    pub power: u8,
    pub effect: u8,
    pub brightness: u8,
    pub speed: u8,
    pub direction: u8,
    pub slot: u8,
}

/// Per-LED override of the main lighting matrix. `custom` marks an individually
/// painted LED; the rest follow the selected effect/palette.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Led {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub custom: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Strip {
    pub light: Light,
    pub effects: u8,
    pub palette: [[u8; 3]; 8],
    pub leds: Vec<Led>,
}

/// The editor consumes capabilities, never a hard-coded list of brands or
/// firmware versions. Drivers can narrow the set after reading a device.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    pub actuation: bool,
    pub rapid_trigger: bool,
    pub interval_trigger: bool,
    pub dead_zones: bool,
    pub remap: bool,
    pub lighting: bool,
    pub live_depth: bool,
}

/// O3C exposes the limits next to each value. Keep them out of write commands.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct PadOptions {
    pub press_delay: u16,
    pub release_delay: u8,
    pub screen: u8,
    pub dim: u8,
    pub off: u8,
    pub samples: u8,
    pub disable_led: bool,
    pub no_bottom: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pad {
    pub analog: u8,
    pub depth_via_keys: bool,
    pub model: u16,
    pub read_only: bool,
    pub connection_issue: Option<String>,
    pub cpu: u32,
    pub adc: [u32; 2],
    pub options: Option<PadOptions>,
    pub limits: Option<PadOptions>,
    pub editable: Vec<Vec<bool>>,
    pub fn_leds: Vec<Vec<Led>>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Snapshot {
    pub board: Board,
    pub capabilities: Capabilities,
    pub switch_writable: bool,
    pub strip: Option<Strip>,
    pub double_led: bool,
    pub split_enabled: Option<bool>,
    pub lower: Option<Vec<Led>>,
    pub pad: Option<Pad>,
    pub firmware: String,
    pub protocol: String,
    pub profile: u8,
    pub profiles: Vec<String>,
    pub hz: u16,
    pub rates: Vec<u16>,
    pub step: u16,
    pub keys: Vec<Key>,
    pub light: Light,
    pub effects: u8,
    pub palette: [[u8; 3]; 8],
    pub system_mode: u8,
    /// Four keymap layers in key order: layer 0 is main, layers 1–3 are Fn1–Fn3.
    pub layers: Vec<Vec<u16>>,
    /// Main keyboard LED matrix (6 × 21 addressing space), empty when unsupported.
    pub leds: Vec<Led>,
}

/// A virtual device for exploring the editor without touching any HID endpoint.
pub fn preview(board: Board) -> Snapshot {
    let sayo = board.protocol == boards::Protocol::SayoV2;
    let keys: Vec<Key> = board
        .layout()
        .into_iter()
        .map(|pos| {
            let wasd = matches!(pos.original, 4 | 7 | 22 | 26);
            Key {
                pos,
                code: pos.original,
                range: if sayo { 4000 } else { 3390 },
                axis: if sayo { None } else { Some(12464) },
                coefficient: (!sayo).then_some(20100),
                curve: None,
                mappable: pos.original != 0xf101,
                travel: Travel {
                    mode: u8::from(wasd),
                    press: 1500,
                    release: if sayo { 1350 } else { 1500 },
                    first: 1500,
                    down: 200,
                    up: 200,
                    top: 100,
                    bottom: 150,
                },
            }
        })
        .collect();
    let base: Vec<u16> = keys.iter().map(|k| k.code).collect();
    Snapshot {
        board,
        capabilities: driver::preview_capabilities(board.protocol),
        switch_writable: !sayo,
        double_led: !sayo,
        split_enabled: (!sayo).then_some(true),
        lower: (!sayo).then(|| {
            vec![
                Led {
                    r: 255,
                    g: 255,
                    b: 255,
                    custom: false
                };
                126
            ]
        }),
        pad: sayo.then(|| Pad {
            analog: 28,
            depth_via_keys: false,
            model: 9,
            read_only: false,
            connection_issue: None,
            cpu: 0,
            adc: [0; 2],
            options: Some(PadOptions {
                press_delay: 0,
                release_delay: 0,
                screen: 5,
                dim: 0,
                off: 0,
                samples: 0,
                disable_led: false,
                no_bottom: false,
            }),
            limits: Some(PadOptions {
                press_delay: 1000,
                release_delay: 20,
                screen: 60,
                dim: 60,
                off: 60,
                samples: 3,
                disable_led: true,
                no_bottom: true,
            }),
            editable: vec![vec![true; 3]; 5],
            fn_leds: vec![
                vec![
                    Led {
                        r: 100,
                        g: 240,
                        b: 194,
                        custom: true
                    };
                    3
                ];
                4
            ],
        }),
        strip: (!sayo && board.product_id == 0x3009).then(|| Strip {
            effects: 5,
            light: Light {
                power: 1,
                effect: 1,
                brightness: 80,
                speed: 80,
                direction: 0,
                slot: 0,
            },
            palette: [
                [0, 0, 0],
                [255, 0, 0],
                [0, 255, 0],
                [255, 255, 0],
                [0, 0, 255],
                [255, 0, 255],
                [0, 255, 255],
                [255, 255, 255],
            ],
            leds: vec![
                Led {
                    r: 0,
                    g: 0,
                    b: 0,
                    custom: false
                };
                38
            ],
        }),
        firmware: String::new(),
        protocol: String::new(),
        hz: 8000,
        rates: if sayo {
            vec![8000, 4000, 2000, 1000]
        } else {
            driver::RATES.to_vec()
        },
        step: 1,
        profile: 0,
        profiles: if sayo {
            (1..=4).map(|i| format!("O3C · {i}")).collect()
        } else {
            (1..=4).map(|n| format!("Профиль {n}")).collect()
        },
        keys,
        effects: 20,
        light: Light {
            power: 3,
            effect: 0,
            brightness: 60,
            speed: 40,
            direction: 0,
            slot: 1,
        },
        palette: [
            [0, 0, 0],
            [255, 102, 57],
            [255, 190, 57],
            [156, 235, 85],
            [49, 217, 196],
            [69, 158, 252],
            [166, 109, 238],
            [240, 99, 154],
        ],
        system_mode: 0,
        layers: {
            let transparent = vec![1u16; base.len()];
            if sayo {
                vec![base, vec![0; 3], vec![0; 3], vec![0; 3], vec![0; 3]]
            } else {
                vec![base, transparent.clone(), transparent.clone(), transparent]
            }
        },
        leds: if sayo {
            vec![
                Led {
                    r: 100,
                    g: 240,
                    b: 194,
                    custom: true
                };
                3
            ]
        } else {
            vec![
                Led {
                    r: 255,
                    g: 255,
                    b: 255,
                    custom: false
                };
                126
            ]
        },
    }
}
