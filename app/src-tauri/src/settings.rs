//! Yerel ayarlar (`settings.json`): bildirimler, ses, ses seviyesi, dil. Bozuk ya da eksik dosya varsayılana döner.

use crate::i18n::Lang;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub notifications: bool,
    pub sound: bool,
    /// 0.0–1.0
    pub volume: f32,
    /// "Windows ile başlat" ilk açılışta bir kez açıldı mı (kullanıcı kapatırsa yeniden açılmaz).
    pub autostart_initialized: bool,
    /// Dosyada yazmıyorsa Türkçe (dil seçeneğinden önceki sürümler); ilk kurulumda Windows'un dili.
    pub language: Lang,
}

impl Default for Settings {
    fn default() -> Self {
        Self { notifications: true, sound: true, volume: 0.7, autostart_initialized: false, language: Lang::Tr }
    }
}

impl Settings {
    pub fn load(path: &Path) -> Settings {
        std::fs::read_to_string(path).ok().and_then(|t| serde_json::from_str::<Settings>(&t).ok()).unwrap_or_default().clamped()
    }

    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        crate::util::write_atomic(path, &serde_json::to_string_pretty(self)?)
    }

    pub fn clamped(mut self) -> Settings {
        self.volume = if self.volume.is_finite() { self.volume.clamp(0.0, 1.0) } else { Settings::default().volume };
        self
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AutostartAction {
    Nothing,
    EnableFirstTime,
    /// Zaten açık: kaydı bu exe'nin yolu ile yenile (ör. geliştirme sürümünden kalan eski yol).
    Refresh,
}

/// "Windows ile başlat" açılışta ne yapılmalı. Geliştirme derlemesi kayıt defterine asla yazmaz.
pub fn autostart_action(debug: bool, initialized: bool, enabled: bool) -> AutostartAction {
    match (debug, initialized, enabled) {
        (true, _, _) => AutostartAction::Nothing,
        (false, false, _) => AutostartAction::EnableFirstTime,
        (false, true, true) => AutostartAction::Refresh,
        (false, true, false) => AutostartAction::Nothing,
    }
}

/// Uygulama durumunda tutulan ayarlar ve dosya yolu.
pub struct SettingsStore {
    pub path: std::path::PathBuf,
    pub current: std::sync::Mutex<Settings>,
}

impl SettingsStore {
    pub fn open(path: std::path::PathBuf) -> Self {
        let first = if path.exists() { Settings::load(&path) } else { Settings { language: Lang::of_windows(), ..Settings::default() } };
        let current = std::sync::Mutex::new(first);
        Self { path, current }
    }

    pub fn get(&self) -> Settings {
        self.current.lock().expect("ayarlar").clone()
    }

    pub fn set(&self, s: Settings) -> std::io::Result<Settings> {
        let s = s.clamped();
        s.save(&self.path)?;
        *self.current.lock().expect("ayarlar") = s.clone();
        Ok(s)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_default_when_missing_or_corrupt() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("settings.json");
        assert_eq!(Settings::load(&p), Settings::default());
        std::fs::write(&p, "{bozuk").unwrap();
        assert_eq!(Settings::load(&p), Settings::default());
        std::fs::write(&p, r#"{"sound":false}"#).unwrap();
        assert_eq!(Settings::load(&p), Settings { sound: false, ..Settings::default() });
    }

    #[test]
    fn settings_volume_is_clamped() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("settings.json");
        std::fs::write(&p, r#"{"volume":3.5}"#).unwrap();
        assert_eq!(Settings::load(&p).volume, 1.0);
        std::fs::write(&p, r#"{"volume":-1}"#).unwrap();
        assert_eq!(Settings::load(&p).volume, 0.0);
    }

    #[test]
    fn autostart_is_never_registered_from_a_debug_build() {
        assert_eq!(autostart_action(true, false, false), AutostartAction::Nothing);
        assert_eq!(autostart_action(true, true, true), AutostartAction::Nothing);
    }

    #[test]
    fn release_enables_once_then_keeps_the_path_fresh() {
        assert_eq!(autostart_action(false, false, false), AutostartAction::EnableFirstTime);
        assert_eq!(autostart_action(false, true, false), AutostartAction::Nothing, "kullanıcı kapattıysa kapalı kalır");
        assert_eq!(autostart_action(false, true, true), AutostartAction::Refresh, "kayıt eski bir exe'yi gösterebilir");
    }

    #[test]
    fn settings_round_trip() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("sub").join("settings.json");
        let s = Settings { notifications: false, sound: true, volume: 0.25, autostart_initialized: true, language: Lang::Es };
        s.save(&p).unwrap();
        assert_eq!(Settings::load(&p), s);
    }

    #[test]
    fn a_first_install_follows_windows_and_an_older_file_stays_turkish() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("settings.json");
        assert_eq!(SettingsStore::open(p.clone()).get().language, Lang::of_windows());
        std::fs::write(&p, r#"{"sound":false}"#).unwrap();
        assert_eq!(SettingsStore::open(p.clone()).get().language, Lang::Tr);
        std::fs::write(&p, r#"{"language":"es"}"#).unwrap();
        assert_eq!(SettingsStore::open(p).get().language, Lang::Es);
    }

    #[test]
    fn a_setting_that_could_not_be_saved_is_reported_and_not_applied() {
        let tmp = tempfile::tempdir().unwrap();
        let blocker = tmp.path().join("dosya");
        std::fs::write(&blocker, "x").unwrap();
        let store = SettingsStore::open(blocker.join("settings.json"));
        assert!(store.set(Settings { sound: false, ..Settings::default() }).is_err());
        assert!(store.get().sound);
    }
}
