//! Steam'in istatistik dosyalarından başarım bilgisi: şemadaki başarım bitleri ve kullanıcının açık bitleri.

use crate::kv::Kv;
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq)]
pub struct SchemaAch {
    pub api_name: String,
    pub display_name: String,
}

/// `UserGameStatsSchema_<appId>.bin` → (statId, bit) → başarım. Kök `<appId>.stats.<statId>.bits.<bit>`.
pub fn schema_bits(schema: &Kv, app_id: u32) -> HashMap<(String, u8), SchemaAch> {
    let mut out = HashMap::new();
    let app = schema.get(&app_id.to_string()).or_else(|| schema.as_obj().and_then(|m| m.values().next()));
    let Some(stats) = app.and_then(|a| a.get("stats")).and_then(Kv::as_obj) else { return out };
    for (stat_id, stat) in stats {
        let Some(bits) = stat.get("bits").and_then(Kv::as_obj) else { continue };
        for (bit, b) in bits {
            let (Ok(bit), Some(api)) = (bit.parse::<u8>(), b.get("name").and_then(Kv::as_str)) else { continue };
            if bit > 31 {
                continue;
            }
            let names = b.get("display").and_then(|d| d.get("name"));
            let display = names
                .and_then(|n| n.get("turkish").or_else(|| n.get("english")).and_then(Kv::as_str).or_else(|| n.as_str()))
                .unwrap_or(api);
            out.insert((stat_id.clone(), bit), SchemaAch { api_name: api.to_string(), display_name: display.to_string() });
        }
    }
    out
}

/// `UserGameStats_<acct>_<appId>.bin` → açık ve şemada tanımlı başarımlar, açılış zamanıyla (`AchievementTimes`).
pub fn unlocked(user: &Kv, schema: &HashMap<(String, u8), SchemaAch>) -> Vec<(String, Option<u32>)> {
    let root = user.get("cache").unwrap_or(user);
    let Some(stats) = root.as_obj() else { return vec![] };
    let mut out = Vec::new();
    for (stat_id, stat) in stats {
        let Some(data) = stat.get("data").and_then(Kv::as_i64) else { continue };
        let data = data as u32;
        for bit in 0u8..32 {
            if data & (1 << bit) == 0 {
                continue;
            }
            let Some(ach) = schema.get(&(stat_id.clone(), bit)) else { continue };
            let time = stat
                .get("AchievementTimes")
                .and_then(|t| t.get(&bit.to_string()))
                .and_then(Kv::as_i64)
                .filter(|t| *t > 0)
                .map(|t| t as u32);
            out.push((ach.api_name.clone(), time));
        }
    }
    out.sort();
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kv::o;

    fn schema() -> Kv {
        o(&[("367520", o(&[("stats", o(&[
            ("1", o(&[("type", Kv::Int(4)), ("bits", o(&[
                ("0", o(&[("name", Kv::Str("ACH_A".into())), ("display", o(&[("name", o(&[
                    ("english", Kv::Str("Pure Dream".into())), ("turkish", Kv::Str("Saf Rüya".into())),
                ]))]))])),
                ("1", o(&[("name", Kv::Str("ACH_B".into())), ("display", o(&[("name", o(&[
                    ("english", Kv::Str("Silent".into())),
                ]))]))])),
            ]))])),
            ("2", o(&[("type", Kv::Int(1)), ("name", Kv::Str("kills".into()))])),
        ]))]))])
    }

    #[test]
    fn schema_bits_prefers_turkish_display_name() {
        let s = schema_bits(&schema(), 367520);
        assert_eq!(s.len(), 2);
        assert_eq!(s[&("1".to_string(), 0)], SchemaAch { api_name: "ACH_A".into(), display_name: "Saf Rüya".into() });
        assert_eq!(s[&("1".to_string(), 1)].display_name, "Silent");
    }

    #[test]
    fn unlocked_ignores_bits_missing_from_schema() {
        let s = schema_bits(&schema(), 367520);
        // stat 2 bir sayaçtır (kills = 7): bitleri başarım değildir.
        let user = o(&[("cache", o(&[("2", o(&[("data", Kv::Int(7))]))]))]);
        assert!(unlocked(&user, &s).is_empty());
    }

    #[test]
    fn unlocked_reads_achievement_times() {
        let s = schema_bits(&schema(), 367520);
        let user = o(&[("cache", o(&[("1", o(&[
            ("data", Kv::Int(0b01)),
            ("AchievementTimes", o(&[("0", Kv::Int(1_700_000_000))])),
        ]))]))]);
        assert_eq!(unlocked(&user, &s), vec![("ACH_A".to_string(), Some(1_700_000_000))]);
    }

    #[test]
    fn unlocked_without_time_yields_none() {
        let s = schema_bits(&schema(), 367520);
        let user = o(&[("cache", o(&[("1", o(&[("data", Kv::Int(0b10))]))]))]);
        assert_eq!(unlocked(&user, &s), vec![("ACH_B".to_string(), None)]);
    }
}

#[cfg(test)]
mod real_files {
    use super::*;
    use crate::kv::parse;

    /// Gerçek Steam dosyalarıyla duman testi (depoda dosya yok):
    /// `STEAM_STATS_DIR=<SteamPath>/appcache/stats STEAM_ACCOUNT_ID=<id> cargo test -- --ignored real_files`
    #[test]
    #[ignore]
    fn real_files_parse_without_errors() {
        let dir = std::env::var("STEAM_STATS_DIR").expect("STEAM_STATS_DIR");
        let acct = std::env::var("STEAM_ACCOUNT_ID").expect("STEAM_ACCOUNT_ID");
        let prefix = format!("UserGameStats_{acct}_");
        let (mut ok, mut total, mut achs) = (0, 0, 0usize);
        for e in std::fs::read_dir(&dir).unwrap() {
            let name = e.unwrap().file_name().to_string_lossy().into_owned();
            let Some(app) = name.strip_prefix(&prefix).and_then(|r| r.strip_suffix(".bin")) else { continue };
            total += 1;
            let user = parse(&std::fs::read(format!("{dir}/{name}")).unwrap());
            let schema_path = format!("{dir}/UserGameStatsSchema_{app}.bin");
            let Ok(schema_bytes) = std::fs::read(&schema_path) else { continue };
            if let (Ok(user), Ok(schema)) = (user, parse(&schema_bytes)) {
                ok += 1;
                achs += unlocked(&user, &schema_bits(&schema, app.parse().unwrap())).len();
            }
        }
        println!("çözülen {ok}/{total} dosya, {achs} açık başarım");
        assert!(total > 0 && ok * 100 / total >= 95);
    }
}
