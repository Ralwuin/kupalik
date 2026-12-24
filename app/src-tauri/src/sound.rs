//! Kupa seviyesi sesleri (WAV'lar uygulamaya gömülü; `app/scripts/make-sounds.py` üretir).

use crate::toast_queue::ToastTier;

const BRONZE: &[u8] = include_bytes!("../sounds/bronze.wav");
const SILVER: &[u8] = include_bytes!("../sounds/silver.wav");
const GOLD: &[u8] = include_bytes!("../sounds/gold.wav");
const PLATINUM: &[u8] = include_bytes!("../sounds/platinum.wav");

pub fn bytes_for(tier: ToastTier) -> &'static [u8] {
    match tier {
        ToastTier::Bronze => BRONZE,
        ToastTier::Silver => SILVER,
        ToastTier::Gold => GOLD,
        ToastTier::Platinum => PLATINUM,
    }
}

/// Sesin uzunluğu (44,1 kHz, 16 bit, mono; 44 baytlık WAV başlığı).
pub fn length(tier: ToastTier) -> std::time::Duration {
    std::time::Duration::from_secs_f64((bytes_for(tier).len() - 44) as f64 / 88200.0)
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

    #[test]
    fn every_tier_has_a_decodable_short_wav() {
        for t in [ToastTier::Bronze, ToastTier::Silver, ToastTier::Gold, ToastTier::Platinum] {
            let b = bytes_for(t);
            assert!(b.len() < 150 * 1024, "{t:?} çok büyük");
            assert!(rodio::Decoder::new(std::io::Cursor::new(b)).is_ok(), "{t:?} çözülemedi");
            assert!(length(t).as_millis() > 300 && length(t).as_millis() < 1700, "{t:?}");
        }
    }
}
