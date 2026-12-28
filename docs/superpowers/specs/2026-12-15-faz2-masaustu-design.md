# Faz 2 — Kupalık Windows uygulaması: tasarım

*Tarih: 2026-12-15 · Ana tasarım: `2026-12-15-kupalik-design.md` (bölüm 5.2, 7, 8, 11 aşama 2–3) · Algılama bulguları:
`docs/superpowers/spikes/2026-12-steam-detect.md` · Taslaklar: `docs/superpowers/mockups/faz2-uygulama-profil.html`,
`docs/superpowers/mockups/faz2-bildirim.html`*

## 1. Amaç

Oyun oynarken arka planda sessizce çalışan, Steam'de açılan başarımı **anında** yakalayıp ses ve küçük bir bildirimle
kutlayan, puanı ve seviyeyi buluta yazan bir Windows uygulaması. Penceresi açılınca kullanıcı **doğrudan kendi profilini**
görür (kullanıcı kararı) ve profilini burada kişiselleştirir.

Başarı: oyunu bölmeden, Steam'in kendi bildirimiyle aynı anda bizim bildirimimiz çıkar; pencere sitedeki tasarım diliyle
aynı kalitede görünür; arka planda neredeyse hiç kaynak harcamaz.

## 2. Kapsam

**Var (bu faz):**
- Sistem tepsisi uygulaması, Windows ile başlama, tek kopya çalışma.
- Steam ile giriş (Faz 1'deki loopback akışı), ilk kurulumda gizlilik kontrolü ve geçmiş aktarımı.
- Canlı başarım algılama (yerel dosya), sunucuda doğrulama ve kayıt.
- Başarım bildirimi (kutucuk + kupa seviyesine göre efekt ve ses), seviye atlama satırı, platin bildirimi.
- Uygulama kapalıyken açılanlar için "Sen yokken N başarım kazandın" özeti.
- Oyun oturumlarının kaydı (yıllık özet için) ve "şu an oyunda" bilgisi.
- Pencere: Profilim (açılış), Oyunlar ve oyun ayrıntısı, Profil düzenleme, Ayarlar.
- Otomatik güncelleme.

**Yok (sonraki fazlar):** Tebrikler ekranı (sosyal özelliklerle, aşama 5 — menüde o zamana dek gösterilmez), arkadaş
akışı, site, Epic/PlayStation, macOS, oyun içine kanca atan overlay (hile korumasıyla yasaklanma riski — ana tasarımın anti-hedefi).

## 3. Yaklaşımlar

- **A. Tauri (seçildi, kullanıcı kararı).** Uygulamanın kendi süreci ~30–60 MB; ama arayüzü çizen WebView2 kendi
  süreçlerini de çalıştırır, **gerçek toplam ~100–130 MB** (kullanıcıya düzeltilerek bildirildi; Electron'un yaklaşık yarısı). ~10 MB kurulum. Arayüz web teknolojisi
  (React/TypeScript) — site ile aynı tasarım dili. Bedeli: geliştirme bilgisayarına bir kerelik Rust + Visual Studio
  C++ Build Tools kurulumu (~5 GB). Arkadaşların bilgisayarına bir şey gerekmez (Windows 11'de WebView2 hazır).
- **B. Electron.** Ek araç gerekmez, Faz 1 TypeScript kodu doğrudan kullanılır; ama arka planda 150–300 MB bellek
  ve ~100 MB kurulum — oyun sırasında sürekli açık bir program için ağır.
- **C. .NET (WPF/WinUI).** En hafif, ama arayüz siteden ayrı bir teknolojide yazılır; tasarım dilini paylaşmak zorlaşır.

## 4. Mimari

```
Tauri uygulaması
├─ Rust çekirdeği (arka plan, pencere kapalıyken de çalışır; bildirim web görünümü hep hazır, ana pencereninki kapanınca yok edilir)
│   ├─ steam_locator   : SteamPath, RunningAppID (kayıt defteri)
│   ├─ kv              : Valve ikili KeyValues çözücü
│   ├─ watcher         : appcache/stats izleme, birleştirme (debounce), tabanla karşılaştırma
│   ├─ fullscreen      : SHQueryUserNotificationState ile gerçek tam ekran algılama
│   ├─ toast_window    : her zaman üstte, saydam, tıklamayı geçiren bildirim penceresi
│   ├─ sound           : 4 seviye sesi (gömülü WAV)
│   └─ session_store   : yenileme tokenı Windows Kimlik Bilgisi Yöneticisi'nde
└─ Web arayüzü (React + TypeScript): pencere ekranları ve bildirim kutucuğunun görünümü
     ↕ HTTPS (kullanıcının kendi oturumuyla)
Supabase (Faz 1) + bu fazda eklenen fonksiyonlar ve sütunlar (bölüm 8)
```

Puan, kupa ve seviye hesabı **sunucuda** kalır (istemci puan yazamaz — Faz 1 güvenlik modeli). Uygulama bildirimi
göstermek için puanı yerelde aynı formülle önceden hesaplar (`scoring.ts` ile birebir aynı kurallar), sunucu kesin kaydı yapar.

## 5. Başarım algılama (bulgu notuna göre)

- Klasör: `<SteamPath>/appcache/stats/`; yalnızca bağlı hesabın dosyaları: `UserGameStats_<accountId>_<appId>.bin`
  (`accountId = steamId64 − 76561197960265728`). Diğer Steam hesaplarının dosyaları yok sayılır.
- Yalnızca şemada (`UserGameStatsSchema_<appId>.bin`) `bits` altında tanımlı bitler başarımdır.
- **Taban:** uygulama başlarken tüm dosyalardan alınır ve diskte tutulur (uygulama yeniden başlayınca eski başarımlar
  "yeni" görünmesin).
- **Kutlama kuralı tek ölçüte dayanır:** bir açılış ancak `AchievementTimes` zamanı **son 10 dakika** içindeyse kutlanır
  (benim kararım). İlk kez görülen bir dosyada da bu geçerlidir: yeni alınmış bir oyunun ilk başarımı kutlanır, Steam'in
  ilk kez oluşturduğu dosyadaki yıllar önceki başarımlar (bulgu notundaki tuzak) kutlanmaz. Daha eskiler sessizce senkrona eklenir.
- **Henüz kütüphanede görünmeyen oyun:** `RunningAppID` kütüphanede olmayan bir oyuna geçince uygulama hemen arka planda
  `sync-library` ve o oyunun şemasını ister (oyun açılışı ile ilk başarım arasında genelde dakikalar vardır). Açılış anında
  nadirlik hâlâ bilinmiyorsa bildirim kupa seviyesi ve puan olmadan, nötr çerçeveyle gösterilir ve sunucu yanıtı gelince
  puan satırı güncellenir (benim kararım).
- Dosya başına olaylar ~300 ms birleştirilir (bir açılış ~8 olay üretiyor).
- Algılanan her açılış hemen bildirilir, ardından sunucuya `record-unlock` ile gönderilir (bölüm 8). Sunucu Steam Web API
  ile doğrular; Steam'in API'si açılışı 25 sn içinde gösterdi, bu yüzden doğrulama 5 sn, 15 sn, 45 sn, 2 dk aralıklarla
  denenir; 2 dakikada doğrulanamazsa oyun bir sonraki tam senkrona bırakılır.
- Uygulama açılırken ve her 6 saatte bir hafif bir tam senkron (Faz 1 `sync-library` + `sync-games`) çalışır; uygulama
  kapalıyken açılanlar böyle gelir ve tek bir "Sen yokken N başarım kazandın" bildirimiyle özetlenir.
- **Aile paylaşımıyla oynanan oyunlar diğerleri gibi sayılır** (kullanıcı kararı, 2026-12-15): bildirim, puan, profil, platin.
  Steam bu oyunları `GetOwnedGames`'te vermez ama `GetPlayerAchievements` onları doğrular (denemede "Brisa" böyle doğrulandı).
  Bu yüzden uygulama, yerelde bağlı hesaba ait `UserGameStats` dosyası olan oyunların listesini sunucuya bildirir
  (ilk kurulumda ve yeni dosya görüldüğünde); sunucu her birini `GetPlayerAchievements` ile doğrular ve `user_games`'e
  `source = 'shared'` olarak ekler. Doğrulanamayan oyun eklenmez.

## 6. Bildirim kutucuğu ve sesler

Onaylanan taslak: `docs/superpowers/mockups/faz2-bildirim.html` (küçültülmüş sürüm).

- Oyunun ekranının sağ üstü (2026-12-28; önceden alt orta), **300 px** genişlik, simge 44 px; içinde başarım simgesi, seviye etiketi, ad, tek satır açıklama
  (taşarsa kesilir), sağda nadirlik yüzdesi ve puan.
- Seviye efektleri: bronz ince çerçeve; gümüş üstünden bir kez ışık geçer; altın sıcak parıltı + simgede ışık; platin kenarda
  yavaşça dönen buz mavisi ışık. Efektler ve sesler ayırt edilebilir ama rahatsız etmeyecek düzeyde (kullanıcı isteği).
- 5 sn görünür; alttaki çizgi kalan süre. Birden fazla açılış sırayla gösterilir. Platin, son başarımın kutucuğundan sonra
  ayrı gelir. Seviye atlanırsa aynı kutucuğa "Seviye 144" satırı eklenir.
- Pencere: her zaman üstte, saydam, tıklamayı geçiren, görev çubuğunda görünmeyen, odak çalmayan.
- **Gerçek tam ekran** algılanırsa: ses yine anında çalar, görsel kutucuklar kuyrukta bekler ve tam ekrandan çıkılınca gösterilir.
- Sesler: 4 ayrı, kısa (bronz < 0,4 sn, platin < 1,5 sn), özenle hazırlanmış WAV dosyaları; taslaktaki tarayıcı sesleri yalnızca yön gösterir.
- Başarım simgesi adresleri `steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/...` artık 404 veriyor;
  `shared.akamai.steamstatic.com/community_assets/images/apps/...` olarak çevrilir (önizlemede doğrulandı).

## 7. Pencere ekranları

Onaylanan taslak: `docs/superpowers/mockups/faz2-uygulama-profil.html`. Görsel dil sitedekiyle aynı: koyu zemin,
mercan vurgu yalnızca eylemlerde, kupa renkleri yalnızca kupalarda, başlıklarda Fraunces, arayüzde Geist (yazı tipleri
uygulamanın içine gömülür, internetten yüklenmez).

- **Üst şerit:** Steam bağlantı durumu ve şu an oynanan oyun ("Steam'e bağlı · Path of Exile 2 oynuyorsun").
- **Sol menü:** Profilim, Oyunlar, Ayarlar (Tebrikler aşama 5'te eklenir). Altta son eşitleme zamanı.
- **Profilim (açılış ekranı):** kapak, profil fotoğrafı, ad, seviye ve ilerleme çubuğu, başarım/platin sayısı, kupa
  dağılımı çubuğu. **Puan hiçbir ekranda görünmez** (kullanıcı kararı, 2026-12-17): yalnızca seviye, başarım ve platin
  sayıları; puan sunucuda seviyeyi hesaplamak için tutulur. **"Başarım geçmişin" satırı** (kullanıcı kararı): profil
  açılınca grafik görünmez, yalnızca satır ve **Göster** butonu vardır; basınca sayfa değişmeden alanı açılır; içinde
  seçili yılın **aylık başarım sayısı** grafiği ve küçük bir **yıl seçici** (tıklayınca yıllar güncelden 2007'ye kadar
  sıralanır; 2007'den eskisi yok); olağandışı aylar kesik/çizgili; platin alınan aylarda elmas işareti; **Gizle** ile kapanır.
  **Vitrinler** (kullanıcı kararı, 2026-12-17): profil boş başlar; kullanıcı düzenlemeden istediği vitrinleri ekler,
  sıralar, kaldırır: Öne çıkan başarımlar (4 seçim), En nadir başarımlarım (kendiliğinden), Platin rafı, Son açılanlar.
  İleride yeni vitrin türleri eklenecek.
- **Profil düzenleme:** kapak görseli ve profil fotoğrafı yükleme + kırpma (JPEG/PNG/WebP, en fazla 5 MB), tanıtım yazısı
  (en fazla 160 karakter), vitrin ekleme/sıralama/kaldırma, öne çıkan başarımlara 4 başarım seçme (oyun oyun gezerek eski
  başarımlar dahil ya da aramayla).
- **Oyunlar:** oyun listesi (ilerleme çubuğu, platin işareti, arama, sıralama: son oynanan / tamamlanma / ad);
  oyun ayrıntısı: kapak, kupa dağılımı, ilerleme, başarım listesi (ad, açıklama, nadirlik, kupa seviyesi,
  açılış tarihi), filtreler Tümü / Açtıklarım / Kalanlar / En nadir, gizli başarımın açıklaması tıklayınca görünür.
- **Ayarlar:** Windows ile başlat, bildirimler aç/kapa, ses aç/kapa ve ses seviyesi, "Sıralamada görünme",
  çıkış yap, sürüm ve güncelleme durumu.
- **İlk kurulum:** Steam ile giriş → "Oyun ayrıntıları herkese açık mı" kontrolü (değilse adım adım nereden açılacağı) →
  ilk aktarım ilerlemesi (oyun sayısı) → profil.
- Yetişkin içerik filtresi yok (kullanıcı kararı, 2026-12-16): kapak görselleri her oyunda gösterilir.

## 8. Sunucu tarafı eklemeler (Supabase)

- `profiles` sütunları: `bio text`, `cover_url text`, `avatar_custom_url text`, `showcase jsonb` (en fazla 4
  `{game_id, api_name}`), `show_in_leaderboard boolean default true`, `now_playing_game_id text`, `now_playing_since timestamptz`.
  Kullanıcı yalnızca **bu kişiselleştirme sütunlarını ve yalnızca kendi satırında** güncelleyebilir (sütun düzeyi yetki +
  RLS `id = auth.uid()`); puan sütunları yine yalnızca servis rolünde.
- Storage kovası `profile-media`: herkese okuma; yazma yalnızca `<kendi kullanıcı id>/` altına, tür ve boyut sınırıyla.
- `play_sessions(user_id, game_id, started_at, ended_at)`: kullanıcı yalnızca kendi oturumunu ekler/kapatır.
- Edge Function `record-unlock` (`POST {app_id, api_names[]}`): kullanıcının oturumundan SteamID'yi bulur, Steam Web API ile
  doğrular, Faz 1 `syncOneGame` mantığıyla kaydeder (puan, kupa, platin), sonucu döner. İstemcinin söylediği hiçbir puan
  değerine güvenilmez.
- `presence` güncellemesi `profiles.now_playing_*` sütunlarına kullanıcının kendi oturumuyla yazılır.
- `user_games.source text default 'owned'` (`'owned' | 'shared'`) ve Edge Function `register-local-games`
  (`POST {app_ids[]}`): aile paylaşımı oyunlarını doğrulayıp ekler (bölüm 5). `sync-library` `shared` satırlarını silmez.

## 9. Güvenlik

- Yenileme tokenı Windows Kimlik Bilgisi Yöneticisi'nde; diskte düz metin token yok.
- Uygulama hiçbir gizli anahtar taşımaz (yalnızca herkese açık anon anahtar ve proje adresi).
- Yerel dosyalardan okunan veriler yalnızca bildirim içindir; kalıcı kayıt her zaman sunucu doğrulamasından geçer.
- Güncellemeler Tauri updater imzasıyla doğrulanır; imza özel anahtarı depoda değil (yerelde / GitHub Actions gizli değişkeninde).

## 10. Dağıtım ve güncelleme

- Kurulum dosyası (NSIS) ve güncellemeler GitHub Releases'ta (ana tasarım 11.1). Windows kod imzası yok: ilk kurulumda
  SmartScreen uyarısı bir kez geçilir.
- Uygulama açılışta ve günde bir güncelleme denetler; bulursa indirir ve kurar, ama oyun açıkken beklemeye alır
  (oyunu bölmemek için): oyun kapanınca kısa, sessiz kurulum çalışır ve uygulama yeni sürümle yeniden açılır.
- Oyun adları Steam mağazasındaki adla gösterilir (kullanıcı kararı); mağazada olmayan oyunlarda şemadaki ad kalır.

## 11. Ölçütler

- **Öncelik: bildirim hızı** (kullanıcı "olabildiğince hızlı" dedi). Bildirim, Steam'in kendi bildiriminden en fazla 1 sn sonra.
  Bunun için yalnızca küçük bildirim penceresinin web görünümü arka planda canlı tutulur; ana pencere kapatılınca web
  görünümü tamamen yok edilir, açılınca yeniden oluşturulur (benim kararım).
- Bellek, WebView2 yardımcı süreçleri **dahil** ölçülür: pencere kapalıyken toplam < 130 MB; işlemci boşta ~%0.
- Kırık simge, boş görsel ya da donma yok; pencere 1100×720 ve 900×640'ta düzgün.
- Tasarım kalitesi ana hedeftir: inşa sırasında ayrı bir görsel cila adımı (`interfaces` ve `emil-design-eng` eklentileri).

## 12. İnşa edene bırakılanlar ve açık konular

- Seslerin üretimi (ses tasarımı aracı ya da lisanslı kısa efektler) — kulağa "ayırt edilebilir ama rahatsız etmeyen".
- Bildirim efektlerinin kesin animasyon değerleri (taslaktaki yönde).
- Geliştirme bilgisayarı ön koşulları: Rust (rustup) ve Visual Studio Build Tools (C++ iş yükü) — kurulum kullanıcı onayıyla yapılır.
