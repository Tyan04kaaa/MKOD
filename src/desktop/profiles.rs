//! The desktop HTTP port is random. Keep editor profiles in the OS settings
//! directory, so they survive a new port and browser origin on next launch.
use mkod::Result;
use serde_json::{Value, json};
use std::{env, fs, path::PathBuf};

const BAD: &str = "Не удалось сохранить локальные профили MKOD.";
fn directory() -> Result<PathBuf> {
    #[cfg(target_os = "windows")]
    let config = env::var_os("APPDATA").map(PathBuf::from);
    #[cfg(not(target_os = "windows"))]
    let config = env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| env::var_os("HOME").map(|p| PathBuf::from(p).join(".config")));
    Ok(config.ok_or(BAD)?.join("MKOD").join("profiles"))
}
fn valid(name: &str) -> bool {
    name.starts_with("mkod.")
        && name.len() <= 110
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-'))
}
pub fn list() -> Result<Value> {
    let dir = directory()?;
    let mut entries = json!({});
    if dir.is_dir() {
        for entry in fs::read_dir(dir).map_err(|_| BAD)?.flatten() {
            let name = entry.file_name();
            if let Some(key) = name.to_str().and_then(|n| n.strip_suffix(".json"))
                && valid(key)
                && entry.file_type().is_ok_and(|t| t.is_file())
                && entry.metadata().is_ok_and(|m| m.len() <= 262144)
                && let Ok(data) = fs::read_to_string(entry.path())
            {
                entries[key] = Value::String(data);
            }
        }
    }
    Ok(entries)
}
pub fn put(request: &Value) -> Result<Value> {
    let name = request["key"].as_str().filter(|s| valid(s)).ok_or(BAD)?;
    let data = request["data"]
        .as_str()
        .filter(|s| s.len() <= 262144)
        .ok_or(BAD)?;
    serde_json::from_str::<Value>(data).map_err(|_| BAD)?;
    let dir = directory()?;
    fs::create_dir_all(&dir).map_err(|_| BAD)?;
    let tmp = dir.join(format!("{name}.{}.tmp", std::process::id()));
    let dst = dir.join(format!("{name}.json"));
    use std::io::Write;
    let mut file = fs::File::create_new(&tmp).map_err(|_| BAD)?;
    let result = file
        .write_all(data.as_bytes())
        .and_then(|()| file.sync_all());
    drop(file);
    if result.and_then(|()| fs::rename(&tmp, dst)).is_err() {
        let _ = fs::remove_file(tmp);
        return Err(BAD.into());
    }
    Ok(Value::Null)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn settings_keys_are_not_paths() {
        assert!(valid("mkod.profile.129.0"));
        for name in ["../x", "mkod../a", "mkod.x\\abc", "random", "mkod.data:bad"] {
            assert!(!valid(name));
        }
    }
}
