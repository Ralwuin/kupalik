use std::path::{Path, PathBuf};

/// Bronz, gümüş ve altının ortak sesi depoda yoktur (sounds/README.md); yoksa kendi seslerimiz gömülür.
fn pick_sounds() {
    println!("cargo:rerun-if-changed=sounds");
    let out = PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR"));
    let shared = Path::new("sounds/private/unlock.wav");
    for tier in ["bronze", "silver", "gold"] {
        let own = PathBuf::from(format!("sounds/{tier}.wav"));
        let from = if shared.exists() { shared } else { own.as_path() };
        let wav = std::fs::read(from).expect("ses okunamadı");
        // sound.rs `length` 44 baytlık sade başlığa ve bayt hızına güvenir.
        assert!(wav.len() > 44 && &wav[36..40] == b"data" && wav[28..32] != [0; 4], "{} beklenen WAV biçiminde değil", from.display());
        std::fs::write(out.join(format!("{tier}.wav")), wav).expect("ses yazılamadı");
    }
}

fn main() {
    pick_sounds();
    tauri_build::build()
}
