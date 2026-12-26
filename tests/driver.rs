//! No HID dependencies or keyboard required. The test device stores raw frames,
//! so these tests exercise the public UI commands and the full wire codec.
use mkod::{Board, Command, MODELS, Result, Session, Transport, model};
use serde_json::{Value, json};
use std::{cell::RefCell, collections::BTreeMap, rc::Rc};

#[test]
fn physical_layouts() {
    for (board, expected) in MODELS.into_iter().zip([66, 81, 3]) {
        let keys = board.layout();
        assert_eq!(keys.len(), expected);
        for (i, a) in keys.iter().enumerate() {
            assert!(a.row < 6 && a.col < 21);
            for b in &keys[i + 1..] {
                assert_ne!((a.row, a.col), (b.row, b.col));
                assert!(
                    a.x + a.width <= b.x
                        || b.x + b.width <= a.x
                        || a.y + 4 <= b.y
                        || b.y + 4 <= a.y,
                    "{a:?} and {b:?} overlap"
                );
            }
        }
        let spaces: Vec<_> = keys
            .iter()
            .filter(|k| k.original == 44)
            .map(|k| k.col)
            .collect();
        assert_eq!(
            spaces,
            match expected {
                66 => vec![4, 6, 8],
                81 => vec![6],
                _ => vec![],
            }
        );
    }
}

#[test]
fn filter_by_revision_and_collection() {
    for board in MODELS {
        assert_eq!(
            board.name,
            format!("{} {}", board.manufacturer, board.model)
        );
        assert_eq!(
            model(
                board.vendor_id,
                board.product_id,
                board.usage_page,
                board.usage
            ),
            Some(board)
        );
    }
    assert_eq!(model(0x1ca6, 0x3007, 0xffb0, 1), Some(MODELS[1]));
    assert_eq!(model(0x1ca6, 0x3009, 0xffb0, 1), Some(MODELS[0]));
    assert_eq!(model(0x8089, 9, 0xff11, 1).unwrap().usage_page, 0xff11);
    for (vid, pid, page, usage) in [
        (0x8089, 9, 0xff11, 2),
        (0x8089, 9, 0xff12, 1),
        (0x8089, 9, 1, 6),
        (0x1ca6, 0x3002, 0xffb0, 1),
        (0x1ca6, 0x3009, 1, 6),
        (0x1ca6, 0x3007, 0xff80, 1),
        (0x1ca6, 0x3009, 0xffb0, 2),
        (0x3142, 0x3009, 0xffb0, 1),
    ] {
        assert!(model(vid, pid, page, usage).is_none());
    }
}

type Frame = [u8; 64];
struct Memory {
    board: u32,
    minor: u8,
    rate: u8,
    effects: u8,
    boot: bool,
    profile: u8,
    profiles: Vec<String>,
    system_mode: u8,
    sensors: BTreeMap<(u8, u8), Frame>,
    codes: BTreeMap<(u8, u8), u16>,
    layers: BTreeMap<(u8, u8, u8), u16>,
    advanced: BTreeMap<(u8, u8), Frame>,
    palette: Frame,
    led_profiles: Vec<Vec<[u8; 4]>>,
    light_profiles: Vec<Frame>,
    led_profile_stage: Vec<(u8, Vec<[u8; 4]>)>,
    light_profile_stage: Vec<(u8, Frame)>,
    calibrating: bool,
    sent: Vec<Frame>,
    ignore_write: bool,
    bad_echo: bool,
}

#[derive(Clone)]
struct Stub(Rc<RefCell<Memory>>);

fn fixture(board: Board) -> (Session<Stub>, Stub) {
    // SU66 Max observed bytes for a normal key. Dummy data for the SU75,
    // with the correct row/column map but the same sensor parameters.
    let mut sensor = [0; 64];
    sensor[4..27].copy_from_slice(&[
        0, 164, 6, 164, 6, 244, 1, 44, 1, 44, 1, 0, 0, 0, 0, 0, 1, 176, 48, 62, 13, 132, 78,
    ]);
    let mut light = [0; 64];
    light[4..10].copy_from_slice(&[3, 0, 80, 60, 0, 6]);
    let live = Stub(Rc::new(RefCell::new(Memory {
        board: board.board_id,
        minor: 3,
        rate: 0,
        effects: 20,
        boot: false,
        profile: 1,
        profiles: (1..=4).map(|n| format!("Профиль {n}")).collect(),
        system_mode: 0,
        sensors: board
            .layout()
            .iter()
            .map(|k| ((k.row, k.col), sensor))
            .collect(),
        codes: board
            .layout()
            .iter()
            .map(|k| ((k.row, k.col), k.original))
            .collect(),
        layers: board
            .layout()
            .iter()
            .flat_map(|k| (0..4).map(move |l| ((l, k.row, k.col), k.original)))
            .collect(),
        advanced: board
            .layout()
            .iter()
            .map(|k| ((k.row, k.col), [0; 64]))
            .collect(),
        palette: [0x2b; 64],
        led_profiles: vec![vec![[255,255,255,0];126];4],
        light_profiles: vec![light;4],
        led_profile_stage: vec![],
        light_profile_stage: vec![],
        calibrating: false,
        sent: vec![],
        ignore_write: false,
        bad_echo: false,
    })));
    (Session::new(board, live.clone()), live)
}

fn put(f: &mut Frame, offset: usize, value: u16) {
    f[offset..offset + 2].copy_from_slice(&value.to_le_bytes());
}

impl Transport for Stub {
    async fn exchange(&mut self, id: u8, data: &[u8]) -> Result<Vec<u8>> {
        assert_eq!(id, 0);
        let q: Frame = data.try_into().unwrap();
        let mut dev = self.0.borrow_mut();
        dev.sent.push(q);
        let mut a = q;
        match q[..] {
            [1, 2, ..] => {
                a[2] = 1;
                a[4..8].copy_from_slice(&dev.board.to_be_bytes());
                a[16] = if dev.boot { 255 } else { 0 };
            }
            [1, 1, ..] => {
                a[2] = 1;
                a[3] = dev.minor;
            }
            [2, 3, 0, ..] => a[3] = 4,
            [2, 3, 1, ..] => a[3] = dev.profile,
            [2, 3, 2, p, ..] => dev.profile = p,
            [2, 2, 3, ..] => {
                let leds = std::mem::take(&mut dev.led_profile_stage);
                for (profile, data) in leds { dev.led_profiles[profile as usize] = data; }
                let lights = std::mem::take(&mut dev.light_profile_stage);
                for (profile, data) in lights { dev.light_profiles[profile as usize] = data; }
            },
            [2, 3, 3, p, ..] => {
                let name = dev.profiles.get(p as usize).cloned().unwrap_or_default();
                a[4..36].fill(0);
                a[4..4 + name.len().min(32)]
                    .copy_from_slice(&name.as_bytes()[..name.len().min(32)]);
            }
            [2, 3, 4, p, ..] => {
                let end = q[4..36].iter().position(|b| *b == 0).map_or(36, |i| 4 + i);
                let name = String::from_utf8_lossy(&q[4..end]).to_string();
                if let Some(slot) = dev.profiles.get_mut(p as usize) {
                    *slot = name;
                }
            }
            [2, 4, 1, ..] => a[3] = dev.system_mode,
            [2, 4, 2, mode, ..] => dev.system_mode = mode,
            [2, 6, 0, ..] => dev.calibrating = true,
            [2, 6, 1, ..] => dev.calibrating = false,
            [2, 5, 0, ..] => a[3..9].copy_from_slice(&[5, 0, 2, 3, 3, 99]),
            [2, 5, 1, ..] => a[3] = dev.rate,
            [2, 5, 2, value, ..] => dev.rate = value,
            [2, 12, 0, ..] => a[3] = 1,
            [2, 7 | 10, 0, ..] => (),
            [2, 8, 0, ..] => {
                a[3] = u8::from(dev.effects > 0);
                a[5] = dev.effects;
            }
            [3, 5, r, ..] => {
                for &(row, c) in dev.codes.keys() {
                    if r == row {
                        a[3 + 2 * c as usize] = 1;
                    }
                }
            }
            [3, 1, l, r, ..] => {
                for (&(layer, row, c), &code) in &dev.layers {
                    if layer == l && row == r {
                        put(&mut a, 4 + 2 * c as usize, code);
                    }
                }
            }
            [3, 3, l, r, c, ..] => put(&mut a, 5, dev.layers[&(l, r, c)]),
            [3, 4, l, r, c, lo, hi, ..] => {
                dev.layers.insert((l, r, c), u16::from_le_bytes([lo, hi]));
                if l == 0 {
                    dev.codes.insert((r, c), u16::from_le_bytes([lo, hi]));
                }
            }
            [4, 1, r, c, ..] => {
                a[4..].copy_from_slice(&dev.sensors[&(r, c)][4..]);
                if dev.bad_echo {
                    a[3] += 1;
                }
            }
            [4, 2, r, c, ..] => {
                if !dev.ignore_write {
                    dev.sensors.insert((r, c), a);
                }
            }
            [4, 3, 1, 2, ..] => put(&mut a, 8, 1291),
            [4, 3, t, r, ..] => {
                if t == 2 {
                    let (bytes, _) = a.split_at_mut(4);
                    let _ = bytes;
                    a[4..].fill(0);
                    for &(row, _) in dev.codes.keys() {
                        if row == r {
                            // status 1 for present columns
                        }
                    }
                    for (i, (&(row, c), _)) in dev.codes.iter().enumerate() {
                        if row == r {
                            put(&mut a, 4 + 2 * c as usize, 1);
                        }
                        let _ = i;
                    }
                }
            }
            [5, 1, 0, 0, ..] => {
                let light = dev.light_profile_stage.iter().find(|(p, _)| *p == dev.profile).map_or(&dev.light_profiles[dev.profile as usize], |(_, light)| light);
                a[4..].copy_from_slice(&light[4..]);
            }
            [5, 1, 0, 1, ..] => a[4..].copy_from_slice(&dev.palette[4..]),
            [5, 2, 0, 0, ..] => { let profile = dev.profile; dev.light_profile_stage.push((profile, a)); },
            [5, 2, 0, 1, ..] => dev.palette = a,
            [5, 3, 0, page, ..] => {
                a[4..].fill(0);
                for i in 0..15 {
                    let idx = page as usize * 15 + i;
                    let staged = dev.led_profile_stage.iter().find(|(p, _)| *p == dev.profile).map(|(_, leds)| leds);
                    if let Some(rec) = staged.unwrap_or(&dev.led_profiles[dev.profile as usize]).get(idx) {
                        a[4 + i * 4..8 + i * 4].copy_from_slice(rec);
                    }
                }
            }
            [5, 4, 0, page, ..] => {
                let profile = dev.profile;
                if !dev.led_profile_stage.iter().any(|(p,_)| *p == profile) { let copy=dev.led_profiles[profile as usize].clone(); dev.led_profile_stage.push((profile,copy)); }
                for i in 0..15 {
                    let idx = page as usize * 15 + i;
                    if let Some(slot) = dev.led_profile_stage.iter_mut().find(|(p,_)| *p == profile).and_then(|(_,v)| v.get_mut(idx)) {
                        slot.copy_from_slice(&q[4 + i * 4..8 + i * 4]);
                    }
                }
            }
            [6, 1, r, c, _, ..] => {
                a[4..].fill(0);
                if let Some(rec) = dev.advanced.get(&(r, c)) {
                    a[4..64].copy_from_slice(&rec[4..64]);
                }
            }
            [6, 2, r, c, ..] => {
                dev.advanced.insert((r, c), a);
            }
            [2, 2, 1..=5, ..] => {}
            _ => panic!("Unexpected request {:?}", &q[..6]),
        }
        Ok(a.to_vec())
    }
}
fn run(session: &mut Session<Stub>, msg: Value) -> Result<Value> {
    pollster::block_on(session.run(serde_json::from_value(msg).unwrap()))
}
fn change() -> Value {
    json!({"row":2,"col":2,"code":26,"travel":{
        "mode":1,"press":1700,"release":1700,"first":875,
        "down":123,"up":62,"top":100,"bottom":120
    }})
}
fn apply(keys: Value) -> Value {
    json!({"op":"apply","keys":keys,"profile":1})
}
fn writes(dev: &Stub) -> Vec<Frame> {
    dev.0
        .borrow()
        .sent
        .iter()
        .filter(|r| {
            matches!(
                r[..],
                [2, 5, 2, ..] | [4, 2, ..] | [2, 2, ..] | [2, 3, 2, ..] | [5, 2, ..] | [3, 4, ..]
            )
        })
        .copied()
        .collect()
}

#[test]
fn read_sensors_and_profiles() {
    for (b, count) in MODELS.into_iter().zip([66, 81]) {
        let (mut s, dev) = fixture(b);
        let view = run(&mut s, json!({"op":"read"})).unwrap();
        assert_eq!(view["board"]["manufacturer"], b.manufacturer);
        assert_eq!(view["board"]["model"], b.model);
        assert_eq!(view["capabilities"]["intervalTrigger"], true);
        assert_eq!(view["capabilities"]["lighting"], true);
        let keys = view["keys"].as_array().unwrap();
        assert_eq!(keys.len(), count);
        let w = keys.iter().position(|k| k["original"] == 26).unwrap();
        assert_eq!(keys[w]["range"], 3390);
        assert_eq!(keys[w]["travel"]["press"], 1700);
        assert_eq!(view["hz"], 8000);
        assert_eq!(view["step"], 1);
        let values = run(&mut s, json!({"op":"depth"})).unwrap();
        assert_eq!(values[w], 1291);
        assert_eq!(values.as_array().unwrap().len(), count);
        assert!(writes(&dev).is_empty());
        assert_eq!(run(&mut s, json!({"op":"activeProfile"})).unwrap()["profile"], 1);
        dev.0.borrow_mut().profile = 2;
        assert_eq!(run(&mut s, json!({"op":"activeProfile"})).unwrap()["profile"], 2);
        assert!(writes(&dev).is_empty());
        dev.0.borrow_mut().profile = 1;
        let next = run(&mut s, json!({"op":"switch","profile":3})).unwrap();
        assert_eq!(next["profile"], 3);
        assert_eq!(writes(&dev).len(), 1);
    }
}

#[test]
fn adapts_to_older_firmware_and_missing_lighting_zone() {
    let (mut s, dev) = fixture(MODELS[1]);
    dev.0.borrow_mut().minor = 2;
    dev.0.borrow_mut().effects = 0;
    let view = run(&mut s, json!({"op":"read"})).unwrap();
    assert_eq!(view["capabilities"]["intervalTrigger"], false);
    assert_eq!(view["capabilities"]["lighting"], false);
    assert_eq!(view["capabilities"]["rapidTrigger"], true);
    let mut request = apply(json!([]));
    request["light"] = view["light"].clone();
    request["light"]["power"] = json!(1);
    assert!(run(&mut s, request).is_err());
    run(&mut s, json!({"op":"read"})).unwrap();
    let mut key = change();
    key["travel"]["mode"] = json!(2);
    assert!(run(&mut s, apply(json!([key]))).is_err());
    assert!(!dev.0.borrow().sent.iter().any(|frame| frame[0] == 5));
    assert!(writes(&dev).is_empty());
}

#[test]
fn verified_changes_include_only_selected_groups() {
    for board in MODELS.into_iter().take(2) {
        let (mut s, dev) = fixture(board);
        let before = run(&mut s, json!({"op":"read"})).unwrap();
        let mut request = apply(json!([change()]));
        request["keys"][0]["code"] = json!(5);
        request["light"] = before["light"].clone();
        request["light"]["brightness"] = json!(54);
        request["palette"] = before["palette"].clone();
        request["palette"][2] = json!([15, 160, 255]);
        let after = run(&mut s, request).unwrap();
        let changes = writes(&dev);
        let groups: Vec<_> = changes
            .iter()
            .filter(|q| q[..2] == [2, 2])
            .map(|q| q[2])
            .collect();
        assert_eq!(groups, [2, 3, 4]);
        assert_eq!(changes.len(), 7);
        assert_eq!(&changes[0][..5], &[4, 2, 2, 2, 1]);
        assert_eq!(&changes[0][9..15], &[107, 3, 123, 0, 62, 0]);
        assert_eq!(&changes[0][19..27], &[0, 1, 176, 48, 62, 13, 132, 78]);
        assert!(changes[0][27..].iter().all(|&n| n == 0));
        assert_eq!(after["light"]["brightness"], 54);
        assert_eq!(&dev.0.borrow().palette[12..16], &[255, 160, 15, 43]);
        let w = after["keys"]
            .as_array()
            .unwrap()
            .iter()
            .find(|k| k["original"] == 26)
            .unwrap();
        assert_eq!(w["code"], 5);
        assert_eq!(w["travel"]["first"], 875);
    }
}

#[test]
fn refuse_bootloader_and_unknown_board_immediately() {
    for boot in [false, true] {
        let (mut s, d) = fixture(MODELS[1]);
        if boot {
            d.0.borrow_mut().boot = true;
        } else {
            d.0.borrow_mut().board = 0x00300002;
        }
        assert!(run(&mut s, json!({"op":"read"})).is_err());
        assert_eq!(d.0.borrow().sent.len(), 1);
        assert!(run(&mut s, apply(json!([change()]))).is_err());
        assert!(run(&mut s, json!({"op":"depth"})).is_err());
        assert!(writes(&d).is_empty());
    }
}
#[test]
fn validate_the_entire_batch_before_writing() {
    for field in [
        "hole",
        "range",
        "duplicate",
        "dead",
        "code",
        "light",
        "fn",
        "mode",
    ] {
        let (mut s, d) = fixture(MODELS[0]);
        let before = run(&mut s, json!({"op":"read"})).unwrap();
        let mut second = change();
        second["col"] = json!(3);
        let mut req = apply(json!([change(), second]));
        let b = &mut req["keys"][1];
        match field {
            "hole" => {
                b["row"] = json!(3);
                b["col"] = json!(12);
            }
            "range" => b["travel"]["down"] = json!(3400),
            "duplicate" => b["col"] = json!(2),
            "dead" => b["travel"]["top"] = json!(2000),
            "code" => b["code"] = json!(0xf101),
            "fn" => {
                b["row"] = json!(5);
                b["col"] = json!(10);
            }
            "light" => {
                req["light"] = before["light"].clone();
                req["light"]["effect"] = json!(200);
            }
            _ => b["travel"]["mode"] = json!(9),
        }
        assert!(run(&mut s, req).is_err(), "{field}");
        assert!(writes(&d).is_empty(), "{field}");
    }
}
#[test]
fn stale_state_and_bad_echo_stop_writes() {
    for case in 0..3 {
        let (mut s, d) = fixture(MODELS[0]);
        run(&mut s, json!({"op":"read"})).unwrap();
        match case {
            0 => d.0.borrow_mut().profile = 3,
            1 => d.0.borrow_mut().bad_echo = true,
            _ => d.0.borrow_mut().sensors.get_mut(&(2, 2)).unwrap()[20] = 0,
        }
        assert!(run(&mut s, apply(json!([change()]))).is_err());
        assert!(writes(&d).is_empty());
    }
}
#[test]
fn no_commit_or_retry_when_readback_disagrees() {
    let (mut s, d) = fixture(MODELS[1]);
    run(&mut s, json!({"op":"read"})).unwrap();
    d.0.borrow_mut().ignore_write = true;
    for _ in 0..2 {
        assert!(run(&mut s, apply(json!([change()]))).is_err());
    }
    let packets = writes(&d);
    assert_eq!(packets.len(), 1);
    assert_eq!(&packets[0][..2], &[4, 2]);
}
#[test]
fn no_raw_api() {
    assert!(serde_json::from_value::<Command>(json!({"op":"raw","bytes":[8,1]})).is_err());
    let mut req = apply(json!([change()]));
    req["keys"][0]["calibrate"] = json!(0);
    assert!(serde_json::from_value::<Command>(req).is_err());
}

#[test]
fn polling_rate_only_once_and_only_if_advertised() {
    let (mut s, d) = fixture(MODELS[0]);
    let before = run(&mut s, json!({"op":"read"})).unwrap();
    assert_eq!(before["rates"], json!([8000, 2000, 1000]));
    for value in [0, 125, 123, 4000, 8000] {
        assert!(run(&mut s, json!({"op":"rate","hz":value})).is_err());
    }
    assert!(writes(&d).is_empty());
    assert_eq!(
        run(&mut s, json!({"op":"rate","hz":2000})).unwrap()["reconnect"],
        true
    );
    assert_eq!(&d.0.borrow().sent.last().unwrap()[..4], &[2, 5, 2, 2]);
    assert!(run(&mut s, json!({"op":"rate","hz":1000})).is_err());
    assert_eq!(writes(&d).len(), 1);
    assert_eq!(run(&mut s, json!({"op":"read"})).unwrap()["hz"], 2000);
}

#[test]
fn yaoguang_moves_the_controller_limit_without_changing_sensor_identity() {
    let (mut session, io) = fixture(MODELS[0]);
    let first = run(&mut session, json!({"op":"read"})).unwrap();
    assert_eq!(first["switch_writable"], true);
    let old = io.0.borrow().sensors[&(2, 2)];
    let mut only_preset = change();
    let w = first["keys"]
        .as_array()
        .unwrap()
        .iter()
        .find(|k| k["row"] == 2 && k["col"] == 2)
        .unwrap();
    only_preset["travel"] = w["travel"].clone();
    only_preset["preset"] = json!({"curve":14608,"range":3200});
    let after = run(&mut session, apply(json!([only_preset]))).unwrap();
    assert_eq!(
        after["keys"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|k| k["range"] == 3200 && k["coefficient"] == 18432)
            .count(),
        1
    );
    let real = io.0.borrow().sensors[&(2, 2)];
    assert_eq!(old[4..23], real[4..23]);
    assert_eq!(real[23..25], 3200u16.to_le_bytes());
    assert_eq!(real[25..27], 18432u16.to_le_bytes());
    assert_eq!(writes(&io).len(), 2);
    assert_eq!(writes(&io)[1][..3], [2, 2, 2]);
}

#[test]
fn rejects_unknown_curves_before_sending_any_part_of_a_batch() {
    for (curve, range) in [(14608, 3500), (65535, 3200), (0, 1120)] {
        let (mut session, io) = fixture(MODELS[0]);
        run(&mut session, json!({"op":"read"})).unwrap();
        let mut item = change();
        item["preset"] = json!({"curve":curve,"range":range});
        assert!(run(&mut session, apply(json!([item]))).is_err());
        assert!(writes(&io).is_empty());
    }
}
