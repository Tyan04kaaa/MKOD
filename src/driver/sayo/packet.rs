//! Sayo API v2. The transport strips the report ID. It still contributes to the sum.
use super::{Result, UNSUPPORTED, u16_at};

#[derive(Clone, Copy)]
pub(super) struct Address {
    page: u16,
    id: u8,
    size: usize,
    command: u8,
    index: u8,
}

pub(super) struct Reply {
    pub bytes: Vec<u8>,
    pub header_only: bool,
}

fn sum(data: &[u8]) -> u16 {
    data.chunks(2)
        .enumerate()
        .filter(|(i, _)| *i != 1)
        .fold(0u16, |v, (_, b)| {
            v.wrapping_add(u16::from_le_bytes([b[0], b.get(1).copied().unwrap_or(0)]))
        })
}

impl Address {
    pub fn new(page: u16, command: u8, index: u8) -> Self {
        let (id, size) = if page == 0xff12 {
            (0x22, 1024)
        } else {
            (0x21, 64)
        };
        Self {
            page,
            id,
            size,
            command,
            index,
        }
    }

    pub fn error(&self, reason: impl std::fmt::Display) -> String {
        let name = match self.command {
            0 => "DeviceInfo",
            2 => "SysInfo",
            3 => "параметры",
            13 => "сохранение",
            16 => "KeyInfo",
            17 => "LED",
            21 => "датчики",
            _ => "Analog Key",
        };
        format!(
            "O3C · {:04X}/{:02X} · {name} {:02X}/{:02X} · {reason}",
            self.page, self.id, self.command, self.index
        )
    }

    pub fn encode(&self, echo: u8, data: &[u8]) -> Result<Vec<u8>> {
        if data.len() + 8 > self.size {
            return Err(UNSUPPORTED.into());
        }
        let mut frame = vec![0; self.size];
        frame[0] = self.id;
        frame[1] = echo;
        frame[4..6].copy_from_slice(&((4 + data.len()) as u16).to_le_bytes());
        frame[6] = self.command;
        frame[7] = self.index;
        frame[8..8 + data.len()].copy_from_slice(data);
        let checksum = sum(&frame[..8 + data.len()]);
        frame[2..4].copy_from_slice(&checksum.to_le_bytes());
        Ok(frame)
    }

    pub fn decode(&self, echo: u8, body: &[u8]) -> Result<Reply> {
        let size = body.len() + 1;
        if size < 8 || size > self.size {
            return Err(self.error(format!(
                "размер отчёта {size} байт, ожидается 8–{}.",
                self.size
            )));
        }
        if body[0] != echo || body[5..7] != [self.command, self.index] {
            return Err(self.error("ответ относится к другому запросу."));
        }
        let raw = u16_at(body, 3);
        let length = usize::from(raw & 0x03ff);
        let end = 4 + length;
        if length < 4 || end > size {
            return Err(self.error(format!("длина 0x{raw:04X} при размере {size} байт.")));
        }
        // One command per transaction. Account for a missing final pad byte on
        // trimmed reports, but never borrow that byte from the outbound frame.
        let mut frame = Vec::with_capacity(size);
        frame.push(self.id);
        frame.extend_from_slice(body);
        let aligned = end.next_multiple_of(4).min(size);
        if frame[aligned..].iter().any(|b| *b != 0) {
            return Err(self.error(format!("лишние данные после команды 0x{raw:04X}.")));
        }
        let stored = u16_at(&frame, 2);
        let words = end.next_multiple_of(2).min(size);
        let valid =
            stored == sum(&frame[..words]) || (aligned > words && stored == sum(&frame[..aligned]));
        // Some high-speed reports contain just the header word as the sum.
        // This is never a verified reply. Only two consistent, independent
        // reads of known records can use this format in the read-only viewer.
        let header_only = !valid && self.id == 0x22 && size == 1024 && stored == u16_at(&frame, 0);
        if !valid && !header_only {
            return Err(self.error(format!(
                "не совпала контрольная сумма (длина 0x{raw:04X}, отчёт {size} байт)."
            )));
        }
        // Some O3C versions do not implement the batched live poll. Only
        // this read may return "no sample". No write can use this status.
        if self.command == 0x15 && self.index == 1 && raw == 0x4004 {
            return Ok(Reply {
                bytes: Vec::new(),
                header_only,
            });
        }
        if raw == 0x4004 {
            return Err(self.error("короткий ответ 0x4004 без данных."));
        }
        if self.command == 0x15 && length == 4 {
            return Err(self.error("пустой пакет датчиков."));
        }
        if raw & !0x03ff != 0 {
            return Err(self.error(format!("флаги ответа 0x{raw:04X}.")));
        }
        Ok(Reply {
            bytes: frame[8..end].to_vec(),
            header_only,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn depth_frame_and_trimmed_odd_reply() {
        let depth = Address::new(0xff12, 0x15, 1);
        let request = depth.encode(0x12, &[0]).unwrap();
        assert_eq!(request.len(), 1024);
        assert_eq!(&request[..8], &[0x22, 0x12, 0x3c, 0x13, 5, 0, 0x15, 1]);
        let body = [0x12, 0x3e, 0x2c, 7, 0, 0x15, 1, 0, 25, 0];
        let reply = depth.decode(0x12, &body).unwrap();
        assert_eq!(reply.bytes, [0, 25, 0]);
        assert!(!reply.header_only);
        for len in 0..body.len() {
            assert!(depth.decode(0x12, &body[..len]).is_err());
        }
        assert!(depth.decode(0x03, &body).is_err());
    }

    #[test]
    fn status_and_foreign_commands_are_never_payload() {
        let info = Address::new(0xff11, 0, 0);
        for status in [0x4004_u16, 0x8004, 0xc004, 0x0404, 0x0003, 0x003d] {
            let mut frame = info.encode(3, &[]).unwrap();
            frame[4..6].copy_from_slice(&status.to_le_bytes());
            let check = sum(&frame);
            frame[2..4].copy_from_slice(&check.to_le_bytes());
            assert!(info.decode(3, &frame[1..]).is_err());
        }
        let mut frame = info.encode(3, &[9, 0, 30, 0]).unwrap();
        frame[12..16].copy_from_slice(&[4, 0, 16, 1]);
        let check = sum(&frame);
        frame[2..4].copy_from_slice(&check.to_le_bytes());
        assert!(info.decode(3, &frame[1..]).is_err());
        assert!(Address::new(0xff11, 16, 1).decode(3, &frame[1..]).is_err());
    }

    #[test]
    fn high_speed_quirk_is_not_a_verified_reply() {
        for page in [0xff11, 0xff12] {
            let address = Address::new(page, 0, 0);
            let mut frame = address.encode(0x13, &[9, 0, 30, 0]).unwrap();
            frame[2] ^= 1;
            assert!(address.decode(0x13, &frame[1..]).is_err());
            frame.copy_within(..2, 2);
            assert!(address.decode(0x13, &frame[1..63]).is_err());
            if page == 0xff12 {
                assert!(address.decode(0x13, &frame[1..]).unwrap().header_only);
            }
        }
    }
}
