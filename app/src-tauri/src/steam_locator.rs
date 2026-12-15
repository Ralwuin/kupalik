//! Steam'in yeri ve çalışan oyun: Windows kayıt defteri `HKCU\Software\Valve\Steam`.

use std::path::{Path, PathBuf};
use winreg::enums::HKEY_CURRENT_USER;
use winreg::RegKey;

#[derive(Debug, PartialEq, Eq)]
pub enum LocateError {
    StatsDirMissing(PathBuf),
}

fn steam_key() -> Option<RegKey> {
    RegKey::predef(HKEY_CURRENT_USER).open_subkey(r"Software\Valve\Steam").ok()
}

pub fn steam_path() -> Option<PathBuf> {
    steam_key()?.get_value::<String, _>("SteamPath").ok().map(PathBuf::from)
}

/// Şu an çalışan oyunun Steam uygulama kimliği; oyun yoksa 0.
pub fn running_app_id() -> u32 {
    steam_key().and_then(|k| k.get_value::<u32, _>("RunningAppID").ok()).unwrap_or(0)
}

pub fn stats_dir(steam: &Path) -> Result<PathBuf, LocateError> {
    let dir = steam.join("appcache").join("stats");
    if dir.is_dir() { Ok(dir) } else { Err(LocateError::StatsDirMissing(dir)) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stats_dir_missing_is_an_error_not_a_panic() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(matches!(stats_dir(tmp.path()), Err(LocateError::StatsDirMissing(_))));
    }

    #[test]
    fn stats_dir_found_when_present() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(tmp.path().join("appcache").join("stats")).unwrap();
        assert_eq!(stats_dir(tmp.path()), Ok(tmp.path().join("appcache").join("stats")));
    }
}
