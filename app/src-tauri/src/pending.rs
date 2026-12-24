//! Sunucuya henüz kaydedilemeyen açılışlar. Diskte tutulur: uygulama yeniden başlasa da kaybolmaz.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

/// Sunucu doğrulama denemeleri arasındaki bekleme (sn): 5, 15, 45, 120.
pub fn retry_delays() -> [u64; 4] {
    [5, 15, 45, 120]
}

/// Steam bir başarımı bu kadar gönderimde (yaklaşık bir saat) hâlâ açık göstermiyorsa bırakılır; sonradan
/// gösterirse düzenli eşitleme yine ekler.
pub const MAX_MISSES: u32 = 20;

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct PendingUnlock {
    pub app_id: u32,
    pub api_name: String,
}

pub struct PendingStore {
    path: PathBuf,
    items: BTreeSet<PendingUnlock>,
    /// Son yazım başarısız oldu: diskteki liste geride.
    unsaved: bool,
    /// Steam'in kaç gönderimde açık göstermediği (bellekte; yeniden başlayınca baştan sayılır).
    misses: BTreeMap<PendingUnlock, u32>,
}

impl PendingStore {
    /// `path` yoksa ya da okunamıyorsa boş başlar.
    pub fn open(path: PathBuf) -> Self {
        let items = std::fs::read_to_string(&path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
        Self { path, items, unsaved: false, misses: BTreeMap::new() }
    }

    fn save(&mut self) {
        self.unsaved = crate::util::write_atomic(&self.path, &serde_json::to_string(&self.items).unwrap_or_default()).is_err();
    }

    /// Birden çok açılışı tek yazımla ekler. Döner: hepsi diskte mi?
    pub fn add_all(&mut self, items: impl IntoIterator<Item = PendingUnlock>) -> bool {
        let before = self.items.len();
        self.items.extend(items);
        if self.items.len() != before || self.unsaved {
            self.save();
        }
        !self.unsaved
    }

    /// Birden çok açılışı tek yazımla çıkarır.
    pub fn remove_all(&mut self, items: &[PendingUnlock]) {
        let before = self.items.len();
        self.items.retain(|x| !items.contains(x));
        if self.items.len() != before {
            self.save();
        }
    }

    /// Steam'in açık göstermediği adları sayar; `MAX_MISSES` olunca bırakır.
    pub fn missed(&mut self, items: &[PendingUnlock]) {
        let mut give_up = Vec::new();
        for x in items {
            let n = self.misses.entry(x.clone()).or_default();
            *n += 1;
            if *n >= MAX_MISSES {
                give_up.push(x.clone());
            }
        }
        self.misses.retain(|x, _| !give_up.contains(x));
        self.remove_all(&give_up);
    }

    /// Bekleyenlerin kopyası (silmez; başarılı kayıttan sonra `remove` çağrılır).
    pub fn all(&self) -> Vec<PendingUnlock> {
        self.items.iter().cloned().collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(app_id: u32, name: &str) -> PendingUnlock {
        PendingUnlock { app_id, api_name: name.into() }
    }

    #[test]
    fn retry_delays_match_spec() {
        assert_eq!(retry_delays(), [5, 15, 45, 120]);
    }

    #[test]
    fn pending_store_survives_restart() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("pending.json");
        let mut s = PendingStore::open(path.clone());
        s.add_all([item(10, "A"), item(11, "B")]);
        s.remove_all(&[item(11, "B")]);
        let again = PendingStore::open(path);
        assert_eq!(again.all(), vec![PendingUnlock { app_id: 10, api_name: "A".into() }]);
    }

    #[test]
    fn pending_store_ignores_duplicates() {
        let tmp = tempfile::tempdir().unwrap();
        let mut s = PendingStore::open(tmp.path().join("p.json"));
        s.add_all([item(10, "A")]);
        s.add_all([item(10, "A")]);
        assert_eq!(s.all().len(), 1);
    }

    #[test]
    fn a_failed_write_is_reported_and_retried_with_the_next_one() {
        let tmp = tempfile::tempdir().unwrap();
        let blocker = tmp.path().join("engel");
        std::fs::write(&blocker, "").unwrap();
        let mut s = PendingStore::open(blocker.join("p.json"));
        assert!(!s.add_all([item(1, "A")]));
        std::fs::remove_file(&blocker).unwrap();
        assert!(s.add_all([item(1, "A")]), "aynı kayıt yeniden gelince de yazılır");
        assert_eq!(PendingStore::open(blocker.join("p.json")).all(), vec![item(1, "A")]);
    }

    #[test]
    fn an_unlock_steam_never_confirms_is_given_up() {
        let tmp = tempfile::tempdir().unwrap();
        let mut s = PendingStore::open(tmp.path().join("p.json"));
        s.add_all([item(1, "A"), item(1, "B")]);
        for _ in 0..MAX_MISSES - 1 {
            s.missed(&[item(1, "A")]);
        }
        assert_eq!(s.all().len(), 2);
        s.missed(&[item(1, "A")]);
        assert_eq!(s.all(), vec![item(1, "B")]);
    }

    #[test]
    fn corrupt_file_starts_empty() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("p.json");
        std::fs::write(&path, "{bozuk").unwrap();
        assert!(PendingStore::open(path).all().is_empty());
    }

    #[test]
    fn many_unlocks_are_added_and_removed_together() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("p.json");
        let mut s = PendingStore::open(path.clone());
        s.add_all([item(1, "A"), item(1, "B"), item(1, "C")]);
        assert_eq!(PendingStore::open(path.clone()).all().len(), 3);
        s.remove_all(&[item(1, "A"), item(1, "C")]);
        assert_eq!(PendingStore::open(path).all(), vec![item(1, "B")]);
    }
}
