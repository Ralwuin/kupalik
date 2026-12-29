//! Steam'in istatistik dosyalarından başarım bilgisi: şemadaki başarım bitleri ve kullanıcının açık bitleri.

use crate::kv::Kv;
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};

#[derive(Debug, Clone, PartialEq)]
pub struct SchemaAch {
    pub api_name: String,
    pub display_name: String,
}

/// Şemanın sayaçları ve başarım bitleri: kök `<appId>.stats`.
fn stats_of(schema: &Kv, app_id: u32) -> Option<&BTreeMap<String, Kv>> {
    let app = schema.get(&app_id.to_string()).or_else(|| schema.as_obj().and_then(|m| m.values().next()));
    app.and_then(|a| a.get("stats")).and_then(Kv::as_obj)
}

/// `UserGameStatsSchema_<appId>.bin` → (statId, bit) → başarım. Kök `<appId>.stats.<statId>.bits.<bit>`.
pub fn schema_bits(schema: &Kv, app_id: u32) -> HashMap<(String, u8), SchemaAch> {
    let mut out = HashMap::new();
    let Some(stats) = stats_of(schema, app_id) else { return out };
    for (stat_id, stat) in stats {
        let Some(bits) = stat.get("bits").and_then(Kv::as_obj) else { continue };
        for (bit, b) in bits {
            let (Ok(bit), Some(api)) = (bit.parse::<u8>(), b.get("name").and_then(Kv::as_str)) else { continue };
            if bit > 31 {
                continue;
            }
            let names = b.get("display").and_then(|d| d.get("name"));
            let display = names
                .and_then(|n| n.get(crate::i18n::lang().steam()).or_else(|| n.get("english")).and_then(Kv::as_str).or_else(|| n.as_str()))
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

/// Steam'in saydığı başarımda gelinen yer: "57/100".
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Progress {
    pub current: f64,
    pub max: f64,
}

/// Sayı bazı şemalarda dize olarak yazılmış.
fn num(v: &Kv) -> Option<f64> {
    match v {
        Kv::Float(f) => Some(*f as f64),
        Kv::Str(s) => s.trim().parse().ok(),
        v => v.as_i64().map(|n| n as f64),
    }
}

/// Şemada bir sayaca bağlı (`progress`) başarımlar → gelinen yer. Kullanıcı dosyasında hiç yazılmamış sayaç
/// varsayılan değerindedir (Steam de öyle gösterir).
pub fn progress(user: &Kv, schema: &Kv, app_id: u32) -> HashMap<String, Progress> {
    let mut out = HashMap::new();
    let Some(stats) = stats_of(schema, app_id) else { return out };
    let root = user.get("cache").unwrap_or(user);
    let counters: HashMap<&str, (&String, &Kv)> =
        stats.iter().filter(|(_, s)| s.get("bits").is_none()).filter_map(|(id, s)| Some((s.get("name")?.as_str()?, (id, s)))).collect();
    for b in stats.values().filter_map(|s| s.get("bits")?.as_obj()).flat_map(|bits| bits.values()) {
        let (Some(api), Some(p)) = (b.get("name").and_then(Kv::as_str), b.get("progress")) else { continue };
        let Some(max) = p.get("max_val").and_then(num).filter(|m| *m > 0.0) else { continue };
        let Some(value) = p.get("value").filter(|v| v.get("operation").and_then(Kv::as_str) == Some("statvalue")) else { continue };
        let Some((id, def)) = value.get("operand1").and_then(Kv::as_str).and_then(|n| counters.get(n)) else { continue };
        let raw = match root.get(id).and_then(|s| s.get("data")) {
            // Ondalıklı sayaç, bitleri int32 alanına konarak saklanır.
            Some(Kv::Int(n)) if is_float(def) => f32::from_bits(*n as u32) as f64,
            Some(v) => num(v).unwrap_or(0.0),
            None => def.get("default").and_then(num).unwrap_or(0.0),
        };
        out.insert(api.to_string(), Progress { current: shown(raw, max, is_float(def)), max });
    }
    out
}

/// Ekrandaki sayı: ondalıklılar tek haneye aşağı yuvarlanır. Sınıra gelmeyen sayaç dolu, gelen eksik görünmez.
fn shown(raw: f64, max: f64, float: bool) -> f64 {
    if raw.is_nan() || raw <= 0.0 {
        return 0.0;
    }
    if raw >= max || !float {
        return raw.min(max);
    }
    let tenths = (raw * 10.0 + 1e-3).floor();
    (if tenths / 10.0 >= max { tenths - 1.0 } else { tenths }).max(0.0) / 10.0
}

/// Sayacın türü adla ("FLOAT") ya da numarayla (2: ondalıklı, 3: ortalama) yazılır.
fn is_float(def: &Kv) -> bool {
    match def.get("type") {
        Some(Kv::Str(t)) => matches!(t.as_str(), "FLOAT" | "AVGRATE" | "2" | "3"),
        Some(t) => matches!(t.as_i64(), Some(2 | 3)),
        None => false,
    }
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
    fn schema_bits_reads_the_name_in_the_chosen_language() {
        let s = schema_bits(&schema(), 367520);
        assert_eq!(s.len(), 2);
        assert_eq!(s[&("1".to_string(), 0)], SchemaAch { api_name: "ACH_A".into(), display_name: "Saf Rüya".into() });
        assert_eq!(s[&("1".to_string(), 1)].display_name, "Silent");
        crate::i18n::set_lang(crate::i18n::Lang::En);
        assert_eq!(schema_bits(&schema(), 367520)[&("1".to_string(), 0)].display_name, "Pure Dream");
        crate::i18n::set_lang(crate::i18n::Lang::Es);
        assert_eq!(schema_bits(&schema(), 367520)[&("1".to_string(), 0)].display_name, "Pure Dream", "İspanyolcası yoksa İngilizcesi");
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
    fn progress_reads_the_counter_behind_each_achievement() {
        let counted = |api: &str, stat: &str, max: Kv| {
            let value = o(&[("operation", Kv::Str("statvalue".into())), ("operand1", Kv::Str(stat.into()))]);
            o(&[("name", Kv::Str(api.into())), ("progress", o(&[("min_val", Kv::Int(0)), ("max_val", max), ("value", value)]))])
        };
        let counter = |name: &str, kind: Kv, default: i32| o(&[("name", Kv::Str(name.into())), ("type", kind), ("default", Kv::Int(default))]);
        let int = || Kv::Str("INT".into());
        let schema = o(&[("7", o(&[("stats", o(&[
            ("1", o(&[("type", Kv::Str("ACHIEVEMENTS".into())), ("bits", o(&[
                ("0", counted("KILLS", "kills", Kv::Int(100))),
                ("1", counted("WALK", "km", Kv::Str("10".into()))),
                ("2", counted("NEW", "never", Kv::Int(50))),
                ("3", counted("OVER", "many", Kv::Int(5))),
                ("4", counted("LOST", "silinmis_sayac", Kv::Int(5))),
                ("5", counted("ZERO", "kills", Kv::Int(0))),
                ("6", o(&[("name", Kv::Str("PLAIN".into()))])),
            ]))])),
            ("2", counter("kills", int(), 0)),
            ("3", counter("km", Kv::Str("FLOAT".into()), 0)),
            ("4", counter("never", int(), 3)),
            ("5", counter("many", int(), 0)),
        ]))]))]);
        let data = |v: i32| o(&[("data", Kv::Int(v))]);
        let user = o(&[("cache", o(&[("2", data(57)), ("3", data(9.97f32.to_bits() as i32)), ("5", data(12))]))]);
        let got = progress(&user, &schema, 7);
        let at = |current: f64, max: f64| Progress { current, max };
        assert_eq!(got["KILLS"], at(57.0, 100.0));
        assert_eq!(got["WALK"], at(9.9, 10.0));
        assert_eq!(got["NEW"], at(3.0, 50.0), "dosyada olmayan sayaç varsayılan değerinde");
        assert_eq!(got["OVER"], at(5.0, 5.0));
        assert_eq!(got.len(), 4, "sayacı olmayan ya da sınırı sıfır olanlar sayılı değil");
    }

    #[test]
    fn a_decimal_counter_is_full_only_when_it_reached_the_goal() {
        assert_eq!(shown(99.99995f32 as f64, 100.0, true), 99.9);
        assert_eq!(shown(0.25, 0.25, true), 0.25);
        assert_eq!(shown(0.7f32 as f64, 10.0, true), 0.7);
        assert_eq!(shown(-1.0, 10.0, false), 0.0);
        assert_eq!(shown(f64::NAN, 10.0, true), 0.0);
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
