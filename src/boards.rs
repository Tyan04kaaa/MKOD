use super::Position;
use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub enum Protocol {
    SparkLinkV2,
    SayoV2,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Board {
    // USB product strings may be aliases or OEM names. Only the catalogue
    // supplies the public identity once the driver has verified the board.
    pub manufacturer: &'static str,
    pub model: &'static str,
    pub name: &'static str,
    pub vendor_id: u16,
    pub product_id: u16,
    pub usage_page: u16,
    pub usage: u16,
    pub alternate: Option<[u16; 2]>,
    pub board_id: u32,
    pub protocol: Protocol,
    layout: Layout,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
enum Layout {
    Su66,
    Su75,
    O3c,
}

pub const MODELS: [Board; 3] = [
    Board {
        manufacturer: "Everglide",
        model: "SU66 Max",
        name: "Everglide SU66 Max",
        vendor_id: 0x1ca6,
        product_id: 0x3009,
        usage_page: 0xffb0,
        usage: 1,
        alternate: None,
        board_id: 0x00300009,
        protocol: Protocol::SparkLinkV2,
        layout: Layout::Su66,
    },
    Board {
        manufacturer: "Everglide",
        model: "SU75 Pro V2",
        name: "Everglide SU75 Pro V2",
        vendor_id: 0x1ca6,
        product_id: 0x3007,
        usage_page: 0xffb0,
        usage: 1,
        alternate: None,
        board_id: 0x00300007,
        protocol: Protocol::SparkLinkV2,
        layout: Layout::Su75,
    },
    Board {
        manufacturer: "SayoDevice",
        model: "O3C",
        name: "SayoDevice O3C",
        vendor_id: 0x8089,
        product_id: 0x0009,
        usage_page: 0xff12,
        usage: 2,
        alternate: Some([0xff11, 1]),
        board_id: 9,
        protocol: Protocol::SayoV2,
        layout: Layout::O3c,
    },
];

pub fn model(vid: u16, pid: u16, page: u16, usage: u16) -> Option<Board> {
    MODELS
        .into_iter()
        .find(|m| {
            (m.vendor_id, m.product_id) == (vid, pid)
                && ((m.usage_page, m.usage) == (page, usage) || m.alternate == Some([page, usage]))
        })
        .map(|m| Board {
            usage_page: page,
            usage,
            ..m
        })
}

impl Board {
    pub fn layout(self) -> Vec<Position> {
        if self.layout == Layout::O3c {
            return [29, 27, 6]
                .into_iter()
                .enumerate()
                .map(|(i, original)| Position {
                    row: 0,
                    col: i as u8,
                    x: 4 * i as u8,
                    y: 0,
                    width: 4,
                    original,
                })
                .collect();
        }
        let wide = self.layout == Layout::Su75;
        let mut keys = Vec::with_capacity(if wide { 81 } else { 66 });
        // Matrix columns are NOT consecutive on the lower rows. Keep the holes.
        let mut add = |row, col, x, width, original| {
            let y = if wide {
                row * 4 + u8::from(row > 0)
            } else {
                (row - 1) * 4
            };
            keys.push(Position {
                row,
                col,
                x,
                y,
                width,
                original,
            });
        };
        if wide {
            add(0, 0, 0, 4, 41);
            for n in 1..=12 {
                add(0, n, n * 4 + 2 + (n - 1) / 4, 4, 57 + u16::from(n));
            }
            add(0, 13, 56, 4, 76);
            add(0, 14, 61, 4, 74);
        }
        add(1, 0, 0, 4, if wide { 53 } else { 41 });
        for (i, code) in [30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46]
            .into_iter()
            .enumerate()
        {
            let col = i as u8 + 1;
            add(1, col, col * 4, 4, code);
        }
        add(1, 13, 52, 8, 42);
        add(2, 0, 0, 6, 43);
        for (i, code) in [20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48]
            .into_iter()
            .enumerate()
        {
            add(2, i as u8 + 1, 6 + 4 * i as u8, 4, code);
        }
        add(2, 13, 54, 6, 49);
        add(3, 0, 0, 7, 57);
        for (i, code) in [4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52]
            .into_iter()
            .enumerate()
        {
            add(3, i as u8 + 1, 7 + 4 * i as u8, 4, code);
        }
        add(3, 13, 51, 9, 40);
        if wide {
            for (r, code) in [(1, 77), (2, 75), (3, 78)] {
                add(r, 14, 61, 4, code);
            }
        }
        add(4, 0, 0, if wide { 9 } else { 8 }, 225);
        for (i, code) in [29, 27, 6, 25, 5, 17, 16, 54, 55, 56]
            .into_iter()
            .enumerate()
        {
            add(4, i as u8 + 2, 8 + u8::from(wide) + 4 * i as u8, 4, code);
        }
        if wide {
            add(4, 12, 49, 7, 229);
            add(4, 13, 57, 4, 82);
        } else {
            add(4, 12, 48, 4, 229);
            add(4, 13, 52, 4, 82);
            add(4, 14, 56, 4, 76);
        }
        add(5, 0, 0, 5, 224);
        add(5, 1, 5, 5, 227);
        add(5, 2, 10, 5, 226);
        if wide {
            add(5, 6, 15, 25, 44);
            add(5, 10, 40, 5, 0xf101);
            add(5, 11, 45, 5, 228);
        } else {
            add(5, 4, 15, 9, 44);
            add(5, 6, 24, 7, 44);
            add(5, 8, 31, 9, 44);
            add(5, 9, 40, 4, 230);
            add(5, 10, 44, 4, 0xf101);
        }
        let left = if wide { 53 } else { 48 };
        add(5, 12, left, 4, 80);
        add(5, 13, left + 4, 4, 81);
        add(5, 14, left + 8, 4, 79);
        keys.sort_by_key(|p| (p.row, p.col));
        keys
    }
}
