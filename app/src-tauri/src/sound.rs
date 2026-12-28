//! Kupa seviyesi sesleri (WAV'lar uygulamaya gömülü; hangisi nereden: `sounds/README.md`, seçen: `build.rs`).

use crate::toast_queue::ToastTier;

const BRONZE: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/bronze.wav"));
const SILVER: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/silver.wav"));
const GOLD: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/gold.wav"));
const PLATINUM: &[u8] = include_bytes!("../sounds/platinum.wav");

pub fn bytes_for(tier: ToastTier) -> &'static [u8] {
    match tier {
        ToastTier::Bronze => BRONZE,
        ToastTier::Silver => SILVER,
        ToastTier::Gold => GOLD,
        ToastTier::Platinum => PLATINUM,
    }
}

/// Sesin uzunluğu (44 baytlık WAV başlığı; saniyedeki bayt sayısı başlığın 28. baytında).
pub fn length(tier: ToastTier) -> std::time::Duration {
    let b = bytes_for(tier);
    let per_second = u32::from_le_bytes([b[28], b[29], b[30], b[31]]);
    std::time::Duration::from_secs_f64((b.len() - 44) as f64 / per_second as f64)
}

/// Arka plandaki bir iş parçacığında çalar; ses aygıtı yoksa sessizce vazgeçer.
pub fn play(tier: ToastTier, volume: f32) {
    let data = bytes_for(tier);
    std::thread::spawn(move || {
        let Ok((_stream, handle)) = rodio::OutputStream::try_default() else { return };
        let Ok(sink) = rodio::Sink::try_new(&handle) else { return };
        let Ok(src) = rodio::Decoder::new(std::io::Cursor::new(data)) else { return };
        sink.set_volume(volume.clamp(0.0, 1.0));
        sink.append(src);
        sink.sleep_until_end();
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use rodio::Source;

    #[test]
    fn length_matches_the_decoded_sound() {
        for t in [ToastTier::Bronze, ToastTier::Silver, ToastTier::Gold, ToastTier::Platinum] {
            let d = rodio::Decoder::new(std::io::Cursor::new(bytes_for(t))).unwrap();
            let per_second = d.sample_rate() as f64 * d.channels() as f64;
            let real = d.count() as f64 / per_second;
            assert!((length(t).as_secs_f64() - real).abs() < 0.01, "{t:?}: {:?}, gerçek {real:.3} sn", length(t));
        }
    }

    #[test]
    fn every_tier_has_a_decodable_short_wav() {
        for t in [ToastTier::Bronze, ToastTier::Silver, ToastTier::Gold, ToastTier::Platinum] {
            let b = bytes_for(t);
            assert!(b.len() < 200 * 1024, "{t:?} çok büyük");
            assert!(rodio::Decoder::new(std::io::Cursor::new(b)).is_ok(), "{t:?} çözülemedi");
            assert!(length(t).as_millis() > 300 && length(t).as_millis() < 2400, "{t:?}");
        }
    }
}
