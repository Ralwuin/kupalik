//! Kupa, puan ve seviye kuralları — sunucudaki `supabase/functions/_shared/scoring.ts` ile birebir aynı.
//! Bildirimde puanı anında göstermek için; kesin kaydı her zaman sunucu yapar.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Tier {
    Bronze,
    Silver,
    Gold,
}

const MIN_POINTS: u32 = 15;
const MAX_POINTS: u32 = 500;
const PLATINUM_BASE: u32 = 300;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Level {
    pub level: u32,
    pub into: u64,
    pub next: u64,
}

pub fn tier_for(p: Option<f64>) -> Tier {
    match p {
        None => Tier::Bronze,
        Some(p) if p >= 25.0 => Tier::Bronze,
        Some(p) if p >= 5.0 => Tier::Silver,
        Some(_) => Tier::Gold,
    }
}

pub fn points_for(p: Option<f64>) -> u32 {
    match p {
        None => MIN_POINTS,
        Some(p) if p <= 0.0 => MAX_POINTS,
        Some(p) => ((15.0 * (100.0 / p).sqrt()).round() as u32).clamp(MIN_POINTS, MAX_POINTS),
    }
}

pub fn platinum_points(min_p: Option<f64>) -> u32 {
    PLATINUM_BASE + points_for(min_p)
}

fn needed(level: u32) -> u64 {
    100 + 40 * (level as u64 - 1)
}

pub fn level_for(total: u64) -> Level {
    let (mut level, mut rest) = (1u32, total);
    while rest >= needed(level) {
        rest -= needed(level);
        level += 1;
    }
    Level { level, into: rest, next: needed(level) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tier_boundaries() {
        assert_eq!(tier_for(Some(25.0)), Tier::Bronze);
        assert_eq!(tier_for(Some(24.99)), Tier::Silver);
        assert_eq!(tier_for(Some(5.0)), Tier::Silver);
        assert_eq!(tier_for(Some(4.99)), Tier::Gold);
        assert_eq!(tier_for(None), Tier::Bronze);
    }

    #[test]
    fn points_follow_the_formula_and_clamp() {
        for (p, want) in [(100.0, 15), (60.0, 19), (10.0, 47), (1.0, 150), (0.5, 212), (0.1, 474), (0.05, 500), (0.0, 500)] {
            assert_eq!(points_for(Some(p)), want, "p={p}");
        }
        assert_eq!(points_for(None), 15);
    }

    #[test]
    fn platinum_is_300_plus_rarest() {
        assert_eq!(platinum_points(Some(4.1)), 374);
    }

    #[test]
    fn level_curve() {
        assert_eq!(level_for(0), Level { level: 1, into: 0, next: 100 });
        assert_eq!(level_for(99), Level { level: 1, into: 99, next: 100 });
        assert_eq!(level_for(100), Level { level: 2, into: 0, next: 140 });
        assert_eq!(level_for(240), Level { level: 3, into: 0, next: 180 });
        assert_eq!(level_for(416_002).level, 143);
    }
}
