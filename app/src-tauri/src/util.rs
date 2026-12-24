//! Küçük yardımcılar: Steam hesap kimliği ve başarım simgesi adresi.

const STEAM_ID64_BASE: u64 = 76_561_197_960_265_728;
const OLD_ICON_PATH: &str = "/steamcommunity/public/images/apps/";
const NEW_ICON_BASE: &str = "https://shared.akamai.steamstatic.com/community_assets/images/apps/";

pub fn account_id(steam_id64: u64) -> u32 {
    (steam_id64 - STEAM_ID64_BASE) as u32
}

pub fn fix_icon_url(url: &str) -> String {
    match url.find(OLD_ICON_PATH) {
        Some(i) if url.starts_with("https://") => format!("{NEW_ICON_BASE}{}", &url[i + OLD_ICON_PATH.len()..]),
        _ => url.to_string(),
    }
}

/// Dosyayı önce geçici adla yazıp sonra yerine koyar: yarıda kesilirse eski içerik bozulmaz.
pub fn write_atomic(path: &std::path::Path, contents: &str) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, contents)?;
    std::fs::rename(&tmp, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn account_id_from_steam_id64() {
        assert_eq!(account_id(76_561_198_000_000_001), 39_734_273);
    }

    #[test]
    fn old_icon_host_is_rewritten() {
        assert_eq!(
            fix_icon_url("https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/10/x.jpg"),
            "https://shared.akamai.steamstatic.com/community_assets/images/apps/10/x.jpg"
        );
    }

    #[test]
    fn other_urls_are_untouched() {
        let u = "https://shared.akamai.steamstatic.com/community_assets/images/apps/10/x.jpg";
        assert_eq!(fix_icon_url(u), u);
        assert_eq!(fix_icon_url(""), "");
    }

    #[test]
    fn write_atomic_replaces_the_file_and_reports_failure() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("sub").join("a.json");
        write_atomic(&p, "1").unwrap();
        write_atomic(&p, "2").unwrap();
        assert_eq!(std::fs::read_to_string(&p).unwrap(), "2");
        assert!(write_atomic(&p.join("altında"), "3").is_err(), "dosyanın altına dosya yazılamaz");
    }
}
