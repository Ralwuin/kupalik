//! Algılama durum makinesi: hangi başarım yeni açıldı, hangisi kutlanmalı.
//! Kural (Faz 2 tasarımı bölüm 5): yalnızca açılış zamanı ile şimdi arasındaki fark ≤ 600 sn ise kutlanır;
//! ilk kez görülen dosyada da aynı kural geçerlidir.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

pub const CELEBRATE_WINDOW_SECS: i64 = 600;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unlock {
    pub app_id: u32,
    pub api_name: String,
    pub unlocked_at: Option<u32>,
    pub celebrate: bool,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize, PartialEq)]
pub struct Detector {
    known: BTreeMap<u32, BTreeSet<String>>,
}

impl Detector {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn from_json(s: &str) -> serde_json::Result<Self> {
        serde_json::from_str(s)
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string(self).expect("taban yazılamadı")
    }

    pub fn knows_app(&self, app_id: u32) -> bool {
        self.known.contains_key(&app_id)
    }

    pub fn knows(&self, app_id: u32, name: &str) -> bool {
        self.known.get(&app_id).is_some_and(|k| k.contains(name))
    }

    /// Hiç taban yok: ilk açılış.
    pub fn is_empty(&self) -> bool {
        self.known.is_empty()
    }

    /// Başlangıç tabanı: olay üretmez.
    pub fn seed(&mut self, app_id: u32, names: impl IntoIterator<Item = String>) {
        self.known.entry(app_id).or_default().extend(names);
    }

    /// Dosyanın şimdiki açık başarımları; tabanda olmayan her biri için bir `Unlock`.
    pub fn on_file(&mut self, app_id: u32, current: &[(String, Option<u32>)], now: u32) -> Vec<Unlock> {
        let known = self.known.entry(app_id).or_default();
        let mut out = Vec::new();
        for (name, at) in current {
            if known.insert(name.clone()) {
                let celebrate = at.map(|t| (now as i64 - t as i64).abs() <= CELEBRATE_WINDOW_SECS).unwrap_or(false);
                out.push(Unlock { app_id, api_name: name.clone(), unlocked_at: *at, celebrate });
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: u32 = 1_800_000_000;
    fn cur(items: &[(&str, Option<u32>)]) -> Vec<(String, Option<u32>)> {
        items.iter().map(|(n, t)| (n.to_string(), *t)).collect()
    }

    #[test]
    fn seeded_names_never_fire() {
        let mut d = Detector::new();
        d.seed(10, ["A".to_string()]);
        assert!(d.on_file(10, &cur(&[("A", Some(NOW - 5))]), NOW).is_empty());
    }

    #[test]
    fn new_recent_unlock_is_celebrated() {
        let mut d = Detector::new();
        d.seed(10, ["A".to_string()]);
        let u = d.on_file(10, &cur(&[("A", Some(1)), ("B", Some(NOW - 30))]), NOW);
        assert_eq!(u, vec![Unlock { app_id: 10, api_name: "B".into(), unlocked_at: Some(NOW - 30), celebrate: true }]);
    }

    #[test]
    fn new_old_unlock_is_recorded_but_not_celebrated() {
        let mut d = Detector::new();
        d.seed(10, []);
        let u = d.on_file(10, &cur(&[("B", Some(NOW - 3600))]), NOW);
        assert_eq!(u.len(), 1);
        assert!(!u[0].celebrate);
    }

    #[test]
    fn first_seen_file_with_years_old_unlocks_does_not_celebrate() {
        let mut d = Detector::new();
        let u = d.on_file(20, &cur(&[("A", Some(1_718_000_000)), ("B", Some(1_718_000_100))]), NOW);
        assert_eq!(u.len(), 2);
        assert!(u.iter().all(|x| !x.celebrate));
    }

    #[test]
    fn first_seen_file_with_fresh_unlock_celebrates() {
        let mut d = Detector::new();
        let u = d.on_file(21, &cur(&[("A", Some(NOW - 10))]), NOW);
        assert!(u[0].celebrate);
    }

    #[test]
    fn future_timestamp_within_window_celebrates() {
        let mut d = Detector::new();
        d.seed(10, []);
        assert!(d.on_file(10, &cur(&[("A", Some(NOW + 120))]), NOW)[0].celebrate);
    }

    #[test]
    fn unlock_without_time_is_not_celebrated() {
        let mut d = Detector::new();
        d.seed(10, []);
        assert!(!d.on_file(10, &cur(&[("A", None)]), NOW)[0].celebrate);
    }

    #[test]
    fn same_unlock_fires_once() {
        let mut d = Detector::new();
        d.seed(10, []);
        let c = cur(&[("A", Some(NOW))]);
        assert_eq!(d.on_file(10, &c, NOW).len(), 1);
        assert!(d.on_file(10, &c, NOW).is_empty());
    }

    #[test]
    fn baseline_survives_json_roundtrip() {
        let mut d = Detector::new();
        d.seed(10, ["A".to_string(), "B".to_string()]);
        let back = Detector::from_json(&d.to_json()).unwrap();
        assert_eq!(back, d);
        assert!(back.knows_app(10));
    }
}
