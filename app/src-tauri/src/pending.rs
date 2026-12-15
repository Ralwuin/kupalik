//! Sunucuya henüz kaydedilemeyen açılışlar. Diskte tutulur: uygulama yeniden başlasa da kaybolmaz.

use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::path::PathBuf;

/// Sunucu doğrulama denemeleri arasındaki bekleme (sn): 5, 15, 45, 120.
pub fn retry_delays() -> [u64; 4] {
    [5, 15, 45, 120]
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct PendingUnlock {
    pub app_id: u32,
    pub api_name: String,
}

pub struct PendingStore {
    path: PathBuf,
    items: BTreeSet<PendingUnlock>,
}

impl PendingStore {
    /// `path` yoksa ya da okunamıyorsa boş başlar.
    pub fn open(path: PathBuf) -> Self {
        let items = std::fs::read_to_string(&path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
        Self { path, items }
    }

    fn save(&self) {
        if let Some(dir) = self.path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let tmp = self.path.with_extension("json.tmp");
        if std::fs::write(&tmp, serde_json::to_string(&self.items).unwrap_or_default()).is_ok() {
            let _ = std::fs::rename(&tmp, &self.path);
        }
    }

    pub fn add(&mut self, app_id: u32, api_name: &str) {
        if self.items.insert(PendingUnlock { app_id, api_name: api_name.to_string() }) {
            self.save();
        }
    }

    pub fn remove(&mut self, app_id: u32, api_name: &str) {
        if self.items.remove(&PendingUnlock { app_id, api_name: api_name.to_string() }) {
            self.save();
        }
    }

    /// Bekleyenlerin kopyası (silmez; başarılı kayıttan sonra `remove` çağrılır).
    pub fn all(&self) -> Vec<PendingUnlock> {
        self.items.iter().cloned().collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retry_delays_match_spec() {
        assert_eq!(retry_delays(), [5, 15, 45, 120]);
    }

    #[test]
    fn pending_store_survives_restart() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("pending.json");
        let mut s = PendingStore::open(path.clone());
        s.add(10, "A");
        s.add(11, "B");
        s.remove(11, "B");
        let again = PendingStore::open(path);
        assert_eq!(again.all(), vec![PendingUnlock { app_id: 10, api_name: "A".into() }]);
    }

    #[test]
    fn pending_store_ignores_duplicates() {
        let tmp = tempfile::tempdir().unwrap();
        let mut s = PendingStore::open(tmp.path().join("p.json"));
        s.add(10, "A");
        s.add(10, "A");
        assert_eq!(s.all().len(), 1);
    }

    #[test]
    fn corrupt_file_starts_empty() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("p.json");
        std::fs::write(&path, "{bozuk").unwrap();
        assert!(PendingStore::open(path).all().is_empty());
    }
}
