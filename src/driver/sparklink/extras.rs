//! Optional SparkLink commands. Never probe these when opening a profile.
use super::{Result, STALE, SparkLink, Transport, VERIFY, Value, json, report, settle, word};
use crate::driver::{MacroAction, MacroSlot, Options};

const BAD_MACRO: &str = "Проверьте слот, режим, задержки и пары нажатий макроса.";
const UNAVAILABLE: &str = "Контроллер не подтвердил поддержку этой функции.";

impl<T: Transport> SparkLink<T> {
    async fn extra_profile(&mut self) -> Result<u8> {
        let profile = self.state.as_ref().ok_or(STALE)?.view.profile;
        if self.active().await? != profile {
            return Err(STALE.into());
        }
        let version = self.get(&[1, 1]).await?;
        if version[2] != 1 || version[3..5] < [2, 1][..] {
            return Err(UNAVAILABLE.into());
        }
        Ok(profile)
    }
    pub(super) async fn options(&mut self) -> Result<Options> {
        self.extra_profile().await?;
        let sleep = word(&self.get(&[2, 13, 1]).await?, 3);
        let shake = self.get(&[2, 16, 1]).await?[3];
        if shake > 1 {
            return Err(UNAVAILABLE.into());
        }
        Ok(Options {
            sleep,
            shake: shake == 1,
        })
    }
    pub(super) async fn set_options(
        &mut self,
        profile: u8,
        before: Options,
        next: Options,
    ) -> Result<Value> {
        if next.sleep > 120 && next.sleep != before.sleep {
            return Err("Укажите время от 0 до 120 минут.".into());
        }
        self.check_snapshot().await?;
        if self.options().await? != before || self.active().await? != profile {
            return Err(STALE.into());
        }
        if next.sleep != before.sleep {
            let [lo, hi] = next.sleep.to_le_bytes();
            self.send(&[2, 13, 0, lo, hi], 2).await?;
            settle(50).await;
            if word(&self.get(&[2, 13, 1]).await?, 3) != next.sleep {
                return Err(VERIFY.into());
            }
        }
        if next.shake != before.shake {
            if self.active().await? != profile {
                return Err(STALE.into());
            }
            self.send(&[2, 16, 0, u8::from(next.shake)], 2).await?;
            settle(50).await;
        }
        let read = self.options().await?;
        if read != next {
            return Err(VERIFY.into());
        }
        Ok(json!(read))
    }
    async fn space(&mut self, slot: u8) -> Result<(u8, usize)> {
        let info = self.get(&[2, 14, 0]).await?;
        let count = info[3];
        let capacity = word(&info, 4);
        if !(1..=16).contains(&count) || slot >= count || capacity <= u16::from(count) {
            return Err(UNAVAILABLE.into());
        }
        Ok((count, usize::from(capacity - u16::from(count)).min(960)))
    }
    async fn macro_data(&mut self, slot: u8, limit: usize) -> Result<MacroSlot> {
        let header = self.get(&[7, 1, slot]).await?;
        let size = usize::from(word(&header, 4));
        if !matches!(header[3], 0 | 1) || size > limit || header[3] == 0 && size != 0 {
            return Err(UNAVAILABLE.into());
        }
        let mut actions = Vec::with_capacity(size);
        for page in 0..size.div_ceil(15) {
            let frame = self.get(&[7, 3, slot, page as u8]).await?;
            for i in 0..15.min(size - actions.len()) {
                let start = 4 + i * 4;
                let timing = word(&frame, start + 2);
                actions.push(MacroAction {
                    code: word(&frame, start),
                    down: timing & 0x8000 != 0,
                    delay: timing & 0x7fff,
                });
            }
        }
        Ok(MacroSlot {
            valid: header[3] == 1,
            mode: header[8],
            repeat: word(&header, 6),
            actions,
        })
    }
    pub(super) async fn read_slot(&mut self, slot: u8) -> Result<Value> {
        self.macro_cache = None;
        let profile = self.extra_profile().await?;
        let (count, limit) = self.space(slot).await?;
        let data = self.macro_data(slot, limit).await?;
        if self.active().await? != profile {
            return Err(STALE.into());
        }
        let out = json!({"slot":slot,"count":count,"limit":limit,"data":data});
        self.macro_cache = Some((profile, slot, data));
        Ok(out)
    }
    pub(super) async fn set_slot(
        &mut self,
        profile: u8,
        slot: u8,
        data: MacroSlot,
    ) -> Result<Value> {
        let (p, id, original) = self.macro_cache.take().ok_or(STALE)?;
        if (p, id) != (profile, slot) || self.extra_profile().await? != profile {
            return Err(STALE.into());
        }
        let (_, limit) = self.space(slot).await?;
        validate(&data, limit)?;
        if original.valid
            && (original.mode > 5 || original.actions.iter().any(|a| !allowed(a.code)))
        {
            return Err(UNAVAILABLE.into());
        }
        self.check_snapshot().await?;
        if self.macro_data(slot, limit).await? != original || self.active().await? != profile {
            return Err(STALE.into());
        }
        if data != original {
            let [a, b] = (data.actions.len() as u16).to_le_bytes();
            let [r, s] = data.repeat.to_le_bytes();
            self.send(&[7, 2, slot, 1, a, b, r, s, data.mode], 2)
                .await?;
            for (i, chunk) in data.actions.chunks(15).enumerate() {
                if self.active().await? != profile {
                    return Err(STALE.into());
                }
                let mut page = report(&[7, 4, slot, i as u8]);
                for (bytes, action) in page[4..].as_chunks_mut::<4>().0.iter_mut().zip(chunk) {
                    bytes[..2].copy_from_slice(&action.code.to_le_bytes());
                    let delay = action.delay | (u16::from(action.down) << 15);
                    bytes[2..].copy_from_slice(&delay.to_le_bytes());
                }
                self.send(&page, 2).await?;
            }
            settle(50).await;
            if self.macro_data(slot, limit).await? != data || self.active().await? != profile {
                return Err(VERIFY.into());
            }
            self.send(&[2, 2, 6], 2).await?;
            settle(50).await;
        }
        let result = self.read_slot(slot).await?;
        if self.macro_cache.as_ref() != Some(&(profile, slot, data)) {
            return Err(VERIFY.into());
        }
        Ok(result)
    }
}

fn allowed(code: u16) -> bool {
    matches!(code,4..=0xa4 | 224..=231)
}
fn validate(data: &MacroSlot, limit: usize) -> Result<()> {
    let repeat_ok = match data.mode {
        0..=3 => (1..=9999).contains(&data.repeat),
        4..=5 => data.repeat == u16::MAX,
        _ => false,
    };
    if !data.valid || !repeat_ok || data.actions.len() > limit {
        return Err(BAD_MACRO.into());
    }
    let mut held = std::collections::BTreeSet::new();
    for a in &data.actions {
        if !allowed(a.code)
            || !(1..=32767).contains(&a.delay)
            || !(if a.down {
                held.insert(a.code)
            } else {
                held.remove(&a.code)
            })
        {
            return Err(BAD_MACRO.into());
        }
    }
    if !held.is_empty() {
        return Err(BAD_MACRO.into());
    }
    Ok(())
}
