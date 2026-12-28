//! Oyunun penceresi: bildirim onun bulunduğu ekranda çıkar.

use windows::core::{BOOL, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT};
use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetClassNameW, GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible};

/// Ekrandaki bir dikdörtgen (fiziksel piksel).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// Oyun öndeyse o; değilse (oyuncu başka pencereye geçmişse) açık en büyük oyun penceresi; o da yoksa öndeki pencere.
/// Önde yalnız masaüstü varsa `None`.
pub fn find() -> Option<Area> {
    // SAFETY: bu dosyadaki çağrılar pencereleri yalnızca okur; kapanmış pencere hata ya da boş değer döndürür.
    let front = unsafe { GetForegroundWindow() };
    if is_game(front) {
        return area(front);
    }
    let mut all: Vec<HWND> = Vec::new();
    let _ = unsafe { EnumWindows(Some(collect), LPARAM(&mut all as *mut Vec<HWND> as isize)) };
    let game = all.into_iter().filter(|w| is_game(*w)).filter_map(area).max_by_key(|a| a.w as i64 * a.h as i64);
    game.or_else(|| area(front).filter(|_| !is_desktop(front)))
}

/// Ekranda görünen, simge durumunda olmayan pencereleri toplar.
unsafe extern "system" fn collect(w: HWND, list: LPARAM) -> BOOL {
    unsafe {
        if IsWindowVisible(w).as_bool() && !IsIconic(w).as_bool() {
            (*(list.0 as *mut Vec<HWND>)).push(w);
        }
    }
    true.into()
}

fn area(w: HWND) -> Option<Area> {
    let mut r = RECT::default();
    unsafe { GetWindowRect(w, &mut r) }.ok()?;
    let a = Area { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top };
    (a.w > 0 && a.h > 0).then_some(a)
}

/// Masaüstünün penceresi bütün ekranları kaplar, hangi ekranda olunduğunu söylemez.
fn is_desktop(w: HWND) -> bool {
    let mut name = [0u16; 32];
    let n = unsafe { GetClassNameW(w, &mut name) } as usize;
    matches!(String::from_utf16_lossy(&name[..n]).as_str(), "Progman" | "WorkerW")
}

fn is_game(w: HWND) -> bool {
    exe_of(w).is_some_and(|p| in_steam_library(&p))
}

/// Steam oyunları her kütüphanede `steamapps\common` altında durur.
fn in_steam_library(exe: &str) -> bool {
    exe.to_lowercase().contains("\\steamapps\\common\\")
}

fn exe_of(w: HWND) -> Option<String> {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(w, Some(&mut pid)) };
    if pid == 0 {
        return None;
    }
    let mut buf = [0u16; 1024];
    let mut len = buf.len() as u32;
    unsafe {
        let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let read = QueryFullProcessImageNameW(p, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len);
        let _ = CloseHandle(p);
        read.ok()?;
    }
    Some(String::from_utf16_lossy(&buf[..len as usize]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_game_lives_in_a_steam_library() {
        assert!(in_steam_library(r"D:\Oyunlar\SteamLibrary\steamapps\common\Oyun\oyun.exe"));
        assert!(in_steam_library(r"C:\Program Files (x86)\Steam\SteamApps\Common\Oyun\oyun.exe"));
        assert!(!in_steam_library(r"C:\Program Files (x86)\Steam\steam.exe"));
    }

    #[test]
    fn looking_for_the_game_does_not_panic() {
        let _ = find();
    }
}
