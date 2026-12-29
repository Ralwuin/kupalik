//! Uygulama dili. Pencere metinleri arayüzde çevrilir (src/i18n); burada yalnızca arayüze uğramayanlar vardır:
//! tepsi menüsü, bildirimler, giriş sayfası. Başarım metinleri çevrilmez, Steam'in o dildeki aslı okunur.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Lang {
    #[default]
    Tr,
    En,
    Es,
}

impl Lang {
    /// `html lang` ve arayüzün kullandığı kod.
    pub fn code(self) -> &'static str {
        match self {
            Lang::Tr => "tr",
            Lang::En => "en",
            Lang::Es => "es",
        }
    }

    /// Steam'in yerel şema dosyasındaki dil adı.
    pub fn steam(self) -> &'static str {
        match self {
            Lang::Tr => "turkish",
            Lang::En => "english",
            Lang::Es => "spanish",
        }
    }

    /// Windows arayüz dilinden (LANGID): Türkçe ve İspanyolca dışında herkes İngilizce başlar.
    fn of_langid(id: u16) -> Lang {
        match id & 0x3ff {
            0x1f => Lang::Tr,
            0x0a => Lang::Es,
            _ => Lang::En,
        }
    }

    pub fn of_windows() -> Lang {
        Lang::of_langid(unsafe { windows::Win32::Globalization::GetUserDefaultUILanguage() })
    }
}

#[cfg(not(test))]
mod current {
    use super::Lang;
    static LANG: std::sync::Mutex<Lang> = std::sync::Mutex::new(Lang::Tr);
    pub fn lang() -> Lang {
        *LANG.lock().expect("dil")
    }
    pub fn set_lang(l: Lang) {
        *LANG.lock().expect("dil") = l;
    }
}

/// Testler yan yana çalışır: her birinin dili kendi iş parçacığında.
#[cfg(test)]
mod current {
    use super::Lang;
    thread_local!(static LANG: std::cell::Cell<Lang> = const { std::cell::Cell::new(Lang::Tr) });
    pub fn lang() -> Lang {
        LANG.get()
    }
    pub fn set_lang(l: Lang) {
        LANG.set(l);
    }
}

pub use current::{lang, set_lang};

/// Geçerli dildeki metin.
pub fn pick<T>(tr: T, en: T, es: T) -> T {
    match lang() {
        Lang::Tr => tr,
        Lang::En => en,
        Lang::Es => es,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_language_picks_the_first_language() {
        assert_eq!(Lang::of_langid(0x041f), Lang::Tr);
        assert_eq!(Lang::of_langid(0x0c0a), Lang::Es, "İspanya");
        assert_eq!(Lang::of_langid(0x080a), Lang::Es, "Meksika");
        assert_eq!(Lang::of_langid(0x0407), Lang::En, "Almanca");
    }
}
