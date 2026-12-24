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

/// Steam'de şu an oturum açmış hesabın kısa kimliği; Steam kapalıysa 0.
pub fn active_user() -> u32 {
    steam_key().and_then(|k| k.open_subkey("ActiveProcess").ok()).and_then(|k| k.get_value::<u32, _>("ActiveUser").ok()).unwrap_or(0)
}

/// Bağlı hesabın oynadığı oyun: Steam'de başka bir hesap açıksa onun oyunu bize yazılmaz (0 döner).
pub fn running_for(running: u32, active_user: u32, account: Option<u32>) -> u32 {
    match account {
        Some(a) if active_user != 0 && active_user != a => 0,
        _ => running,
    }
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

    #[test]
    fn a_game_played_by_another_steam_account_is_ignored() {
        assert_eq!(running_for(10, 5, Some(5)), 10);
        assert_eq!(running_for(10, 6, Some(5)), 0);
        assert_eq!(running_for(10, 0, Some(5)), 10, "etkin hesap bilinmiyorsa oyun sayılır");
        assert_eq!(running_for(10, 6, None), 10);
    }
}
