//! Gerçek (exclusive) tam ekran algılama: bu modda hiçbir pencere oyunun üstüne çıkamaz.

use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN};

pub fn is_exclusive_fullscreen() -> bool {
    // SAFETY: yalnızca durum değeri okunur; Windows API'si yan etkisizdir.
    unsafe { SHQueryUserNotificationState() }.map(|s| s == QUNS_RUNNING_D3D_FULL_SCREEN).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    #[test]
    fn query_does_not_panic_on_the_desktop() {
        // Test sırasında tam ekran oyun yok: false beklenir, en azından çağrı çökmemeli.
        assert!(!super::is_exclusive_fullscreen());
    }
}
