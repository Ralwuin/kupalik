//! Dosya olaylarını birleştirir: Steam bir açılışta aynı dosyayı ~700 ms içinde ~8 kez yazar.

use std::collections::HashMap;
use std::path::PathBuf;
use std::time::{Duration, Instant};

pub const WINDOW: Duration = Duration::from_millis(300);

pub struct Debouncer {
    window: Duration,
    last: HashMap<PathBuf, Instant>,
}

impl Debouncer {
    pub fn new(window: Duration) -> Self {
        Self { window, last: HashMap::new() }
    }

    pub fn push(&mut self, path: PathBuf, at: Instant) {
        self.last.insert(path, at);
    }

    /// Son olayından `window` geçmiş dosyalar (her biri bir kez).
    pub fn due(&mut self, now: Instant) -> Vec<PathBuf> {
        let mut ready: Vec<PathBuf> = self
            .last
            .iter()
            .filter(|(_, t)| now.saturating_duration_since(**t) >= self.window)
            .map(|(p, _)| p.clone())
            .collect();
        for p in &ready {
            self.last.remove(p);
        }
        ready.sort();
        ready
    }

    pub fn is_empty(&self) -> bool {
        self.last.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collapses_eight_events_into_one() {
        let t0 = Instant::now();
        let mut d = Debouncer::new(WINDOW);
        for i in 0..8 {
            d.push(PathBuf::from("a.bin"), t0 + Duration::from_millis(i * 40));
        }
        assert!(d.due(t0 + Duration::from_millis(500)).is_empty(), "son olaydan 300 ms geçmeden");
        assert_eq!(d.due(t0 + Duration::from_millis(581)), vec![PathBuf::from("a.bin")]);
        assert!(d.due(t0 + Duration::from_millis(900)).is_empty(), "bir kez döner");
    }

    #[test]
    fn keeps_files_separate() {
        let t0 = Instant::now();
        let mut d = Debouncer::new(WINDOW);
        d.push(PathBuf::from("a.bin"), t0);
        d.push(PathBuf::from("b.bin"), t0 + Duration::from_millis(200));
        assert_eq!(d.due(t0 + Duration::from_millis(350)), vec![PathBuf::from("a.bin")]);
        assert_eq!(d.due(t0 + Duration::from_millis(550)), vec![PathBuf::from("b.bin")]);
    }
}
