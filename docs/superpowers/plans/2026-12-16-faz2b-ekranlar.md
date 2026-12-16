# Faz 2b — Windows uygulamasının pencere ekranları Uygulama Planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Faz 2a'nın tepside çalışan motoruna ana pencereyi eklemek: Profilim (başarım geçmişi düğmeyle açılır), Oyunlar ve oyun ayrıntısı, Profil düzenleme (kapak/fotoğraf yükleme ve kırpma, tanıtım, vitrin), Ayarlar; sonunda v0.2.0 olarak yayınlamak.

**Architecture:** Tüm ağ işi Rust'ta kalır (token hiçbir zaman JavaScript'e geçmez, CSP `connect-src` yalnızca IPC): Rust `Api`'ye okuma/yazma yöntemleri, ön yüze Tauri komutları eklenir. Ağır toplamalar (aylık başarım sayıları, kupa dağılımı) sunucuda SQL fonksiyonlarıyla yapılır. Ön yüz bağımlılıksız basit bir ekran yığınıyla gezinir; saf mantık (grafik ölçeği, sıralama, filtre, görsel denetimi) ayrı dosyalarda Vitest ile test edilir.

**Tech Stack:** Faz 2a'dakiler + `react-easy-crop` (kırpma), ön yüz testleri için `vitest`, `jsdom`, `@testing-library/react`. Sunucu: Supabase Postgres, Storage, Edge Functions (Deno), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-faz2-masaustu-design.md` bölüm 7 ve 8; ana tasarım `docs/superpowers/specs/2026-12-15-kupalik-design.md` bölüm 9 (yetişkin içerik), 9.1, 9.3, 10 (tasarım dili). Onaylı taslak: `docs/superpowers/mockups/faz2-uygulama-profil.html`.

## Global Constraints

- Arayüz metinleri Türkçe; kod tanımlayıcıları İngilizce. Sayılar `tr-TR` biçiminde (`11.826`, `%0,3`).
- Görsel dil taslaktakiyle aynı: zemin `#0b0d10`, yüzeyler `--s1 #12151a` / `--s2 #181c22`, çizgi `--ln #232831`; mercan `--ac #ff6b4a` **yalnızca eylemlerde**; kupa renkleri (`--br #c98552`, `--si #c4ccd6`, `--go #e9b949`, `--pl #a9dcff`) **yalnızca kupalarda**; başlıklar Fraunces, arayüz Geist, sayılar Geist Mono. Yazı tipleri gömülü (`@fontsource`), internetten yüklenmez.
- Sol menü: **Profilim, Oyunlar, Ayarlar** (Tebrikler aşama 5'e kadar gösterilmez). Altta "Son eşitleme: …" ve "N başarım · M oyun".
- Başarım geçmişi: profil açılınca grafik **görünmez**; "Başarım geçmişin · YYYY'ten beri N başarım" satırı + **Göster ▾**; açılınca yıl düğmeleri (düğmede o yılın toplamı), seçili yılın 12 ayı için **başarım sayısı** (puan değil); varsayılan bu yıl; en yüksek ay ikinciden 3 kat fazlaysa ölçek `ikinci × 1,3` olur ve o ay çizgili + "↑" ile gösterilir; platin alınan aylarda elmas; **Gizle ▴** ile kapanır; sayfa değişmez.
- Profil düzenleme: JPEG/PNG/WebP, **en fazla 5 MB**; tanıtım **en fazla 160 karakter**; vitrin **en fazla 4** başarım, yalnızca kullanıcının açtıkları arasından, aramalı.
- Oyunlar: sıralama **son oynanan / tamamlanma / ad**; ayrıntı filtreleri **Tümü / Açtıklarım / Kalanlar / En nadir**; gizli ve açılmamış başarımın açıklaması tıklayınca görünür.
- Ayarlar: Windows ile başlat, bildirimler aç/kapa, ses aç/kapa ve ses seviyesi, "Sıralamada görünme", çıkış yap, sürüm ve güncelleme durumu.
- Yetişkin içerik: Steam içerik etiketi **3 veya 4** olan ya da **1 olup 2 olmayan** oyunların kapak görseli yerine "18+" kutusu.
- Kullanıcı `profiles` satırında yalnızca kendi satırında ve yalnızca kişiselleştirme sütunlarını (`bio, cover_url, avatar_custom_url, showcase, show_in_leaderboard`) güncelleyebilir; puan sütunları yalnızca servis rolünde.
- Storage kovası `profile-media`: herkes okur; yazma/silme yalnızca `<kendi kullanıcı id>/` altına; tür ve 5 MB sınırı kovada da uygulanır.
- PostgREST tek yanıtta en fazla **1000 satır** verir: 1000'i aşabilecek her okuma sayfalanır.
- Depo herkese açık: gizli anahtar girmez. Testler gerçek Windows kimlik kasasına dokunmaz (`KEYRING_SERVICE` testte `kupalik-test`).
- Dal `faz2b-ekranlar`; her görev sonunda commit + `git push`. Commit sonu: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Hiç başarımı olmayan yeni kullanıcı:** profil, geçmiş, vitrin, platin rafı ve oyunlar boş durum metniyle görünür; `NaN`, boş grafik çubukları ya da çökme olmaz. Test: Görev 6 (`buildYears([])`), Görev 7 (`ProfileScreen` boş veri).
2. **Çok büyük kütüphane** (> 1000 oyun, > 10.000 başarım): oyun listesi sayfalanarak tamamı gelir, geçmiş grafiği sunucu toplamasıyla tek istekte gelir. Test: Görev 3 (`games_list_pages_past_1000`).
3. **Uygunsuz görsel yükleme** (6 MB, GIF, 40 px'lik küçük resim): Türkçe hata gösterilir, hiçbir şey yüklenmez; sunucu da reddeder. Test: Görev 9 (`validateImage`), Görev 1 (kova sınırı).
4. **Steam kapak görseli olmayan oyun** (`library_600x900` 404, kaldırılmış oyun): ad yazılı yedek kutu görünür. Test: Görev 6 (`GameCover` hata durumu).
5. **Ay sınırı ve saat dilimi:** İstanbul'da 1 Ocak 01:30'da (UTC 31 Aralık 22:30) açılan başarım grafikte Ocak'ta sayılır, Aralık'ta değil. Test: Görev 1 (`profile_timeline` saat dilimi).

---

### Task 1: Veritabanı: profil kişiselleştirme, medya kovası, geçmiş ve kupa toplamları

**Files:**
- Create: `supabase/migrations/<sürüm>_faz2b.sql` (MCP `apply_migration` ile uygulanır, dosya adı MCP'nin kaydettiği sürümle eşlenir)
- Test: `tests/db/faz2b.test.ts`

**Interfaces:**
- Produces (SQL):
  - `profiles` yeni sütunlar: `bio text check (char_length(bio) <= 160)`, `cover_url text`, `avatar_custom_url text`, `showcase jsonb not null default '[]' check (jsonb_typeof(showcase)='array' and jsonb_array_length(showcase) <= 4)`, `show_in_leaderboard boolean not null default true`.
  - `cover_url` / `avatar_custom_url` kısıtı: null ya da `'https://fqxtrauisuevupydnbjv.supabase.co/storage/v1/object/public/profile-media/' || id || '/'` ile başlar.
  - `grant update (bio, cover_url, avatar_custom_url, showcase, show_in_leaderboard) on profiles to authenticated` (Faz 2a'daki "update own presence" politikası satırı sınırlar).
  - Tetikleyici `validate_showcase()`: her öğe `{game_id, api_name}` metin alanlarına sahip ve `user_achievements`'ta bu kullanıcı için var olmalı; yoksa `raise exception 'SHOWCASE_INVALID'`.
  - `games.adult boolean` (null = bilinmiyor; null ise kapak gösterilir).
  - Storage kovası `profile-media`: `public = true`, `file_size_limit = 5242880`, `allowed_mime_types = {image/jpeg,image/png,image/webp}`; `storage.objects` için authenticated insert/update/delete politikaları `bucket_id = 'profile-media' and (storage.foldername(name))[1] = auth.uid()::text`.
  - `profile_timeline(p_user uuid, p_tz text) returns table(year int, month int, unlocks int, platinums int)` — `user_achievements.unlocked_at` ve `user_games.platinum_at` `p_tz` saat diliminde aya göre gruplanır; yalnızca sıfırdan büyük aylar döner. `language sql stable security invoker`, `anon, authenticated` çalıştırabilir.
  - `profile_tiers(p_user uuid) returns table(bronze int, silver int, gold int)` aynı özelliklerle.

- [ ] **Step 1: Write the failing tests** (`tests/db/faz2b.test.ts`, mevcut `tests/db/faz2a.test.ts` kurulum kalıbıyla iki test kullanıcısı)
  - `user can update own bio/showcase/show_in_leaderboard but not total_points` — `total_points` güncellemesi hata verir.
  - `user cannot update another user's profile` — 0 satır etkilenir.
  - `bio over 160 chars is rejected`; `showcase with 5 items is rejected`; `showcase with an achievement the user has not unlocked raises SHOWCASE_INVALID`.
  - `cover_url outside own media folder is rejected` (`https://evil.example/x.jpg` ve başka kullanıcının klasörü).
  - `user can upload to own folder, not to another user's folder` (Storage API, 1 KB PNG); `a 6 MB file is rejected`; `image/gif is rejected`.
  - `profile_timeline groups by month in the given time zone` — `2026-12-31T22:30:00Z` açılışı `Europe/Istanbul` ile `(2027, 1)`, `UTC` ile `(2026, 12)`; platin `platinum_at` aynı kurala uyar.
  - `profile_tiers counts tiers`.
- [ ] **Step 2:** `npm run test:db -- faz2b` → Expected: FAIL (sütunlar/fonksiyonlar yok).
- [ ] **Step 3:** Migration'ı yaz, MCP `apply_migration` ile uygula, `list_migrations` sürümüyle dosyayı adlandır. `get_advisors security` yeni uyarı içermemeli (`rls_enabled_no_policy` dışında).
- [ ] **Step 4:** `npm run test:db` → Expected: PASS (önceki 22 + yeniler).
- [ ] **Step 5:** Commit + push: `Veritabanı: profil kişiselleştirme, medya kovası, başarım geçmişi`.

### Task 2: Sunucu: oyunların yetişkin içerik bilgisi

**Files:**
- Modify: `supabase/functions/_shared/steam-api.ts`, `repo.ts`, `repo-supabase.ts`, `testing/fake-steam.ts`, `testing/fake-repo.ts`, `handlers.ts`
- Create: `supabase/functions/_shared/game-meta.ts`
- Test: `supabase/functions/_shared/game-meta.test.ts`, `steam-api.test.ts`

**Interfaces:**
- Produces:
  - `SteamApi.getContentDescriptors(appId: number): Promise<number[] | null>` — `https://store.steampowered.com/api/appdetails?appids=<id>` (anahtarsız); `success:false` → `null`; 429 → `SteamApiError('RATE_LIMITED')`.
  - `isAdult(ids: number[]): boolean` — 3 veya 4 varsa ya da 1 var ve 2 yoksa true.
  - `Repo.gamesMissingAdult(userId: string, limit: number): Promise<{ gameId: string; appId: number }[]>`, `Repo.setGameAdult(gameId: string, adult: boolean): Promise<void>`.
  - `fillGameMeta(deps, userId, limit = 20): Promise<number>` — kullanıcının `adult is null` oyunlarından en fazla 20'sini doldurur; `null` yanıt → `false` yazar (tekrar sorulmaz); RATE_LIMITED → durur. `handleSyncLibrary` sonucu döndükten **sonra değil**, döndürmeden önce çağırır ve hatasını yutar (kütüphane senkronunu asla bozmaz).
- [ ] **Step 1: Failing tests:** `isAdult([3])`, `isAdult([4,5])`, `isAdult([1,5])` → true; `isAdult([1,2])`, `isAdult([2,5])`, `isAdult([])` → false. `fillGameMeta fills at most 20 and stops on rate limit`; `fillGameMeta marks removed apps (success:false) as not adult`; `getContentDescriptors parses data.<id>.content_descriptors.ids`.
- [ ] **Step 2:** `npx vitest run supabase/functions/_shared/game-meta.test.ts` → FAIL.
- [ ] **Step 3:** Uygula; `sync-library`'yi yeniden dağıt (`npx supabase functions deploy sync-library --project-ref fqxtrauisuevupydnbjv --use-api --yes`).
- [ ] **Step 4:** `npx vitest run supabase/functions` → PASS; `npx tsc --noEmit` temiz.
- [ ] **Step 5:** Commit + push.

### Task 3: Rust: profil, geçmiş, oyun ve vitrin okumaları

**Files:**
- Create: `app/src-tauri/src/queries.rs` (`impl Api` bloğu; `api.rs`'teki `send`, `rest`, `enc`, `user_id` `pub(crate)` yapılır)
- Create: `app/src-tauri/src/views.rs` (ön yüze giden `#[serde(rename_all = "camelCase")]` görünüm türleri ve saf dönüştürücüler)
- Test: aynı dosyalarda `#[cfg(test)]` (mockito)

**Interfaces:**
- Produces (`views.rs`):
  - `ProfileView { persona_name, avatar_url: Option<String> /* özel varsa o, yoksa Steam */, cover_url: Option<String>, bio: Option<String>, level: u32, level_into: u64, level_next: u64, total_points: u64, achievement_count: u64, platinum_count: u64, tiers: Tiers { bronze, silver, gold }, showcase: Vec<AchCard>, recent: Vec<AchCard> /* son 8 */, platinums: Vec<GameCard> /* platinum_at azalan */, show_in_leaderboard: bool }`
  - `AchCard { game_id, app_id: u32, game_name, api_name, name, icon_url: Option<String>, percent: Option<f64>, tier: Tier, points: u32, unlocked_at: Option<String> }`
  - `GameCard { game_id, app_id: u32, name, adult: bool }`
  - `MonthCount { year: i32, month: u32, unlocks: u32, platinums: u32 }`
  - `GameRow { game_id, app_id: u32, name, unlocked: u32, total: u32, is_platinum: bool, last_played: Option<String>, playtime_minutes: u32, adult: bool /* games.adult null → false */ }`
  - `GameDetail { game: GameRow, tiers: Tiers, achievements: Vec<AchRow> }`, `AchRow { api_name, name, description, hidden: bool, icon_url, icon_gray_url, percent: Option<f64>, tier: Tier, points: u32, unlocked_at: Option<String> }` — açılmamışlar için `tier/points` Faz 1 formülüyle hesaplanır ("kazanırsan").
  - Tüm simge adresleri `util::fix_icon_url`'den geçer.
- Produces (`queries.rs`, hepsi `Result<_, ApiError>`): `profile_view()`, `timeline(tz: &str) -> Vec<MonthCount>` (RPC `profile_timeline`), `games_list() -> Vec<GameRow>` (`user_games` + `games` gömülü, 1000'lik sayfalarla, `Range` başlığı), `game_detail(game_id) -> GameDetail`, `search_unlocked(query: &str, limit: u32) -> Vec<AchCard>` (`achievements!inner(name)` üzerinde `ilike`, en fazla 30).
- [ ] **Step 1: Failing tests:** `profile_view_prefers_custom_avatar_and_computes_level` (toplam 5.780 puan → `level_for` ile aynı değerler), `games_list_pages_past_1000` (mockito iki sayfa: 1000 + 250 → 1250 satır, ikinci istekte `Range: 1000-1999`), `game_detail_computes_tier_for_locked` (p=3 → altın, puan `points_for(Some(3.0))`), `timeline_parses_rpc_rows`, `search_unlocked_encodes_query` (`ş` ve `%` içeren arama güvenle kodlanır), `icon_urls_are_fixed`.
- [ ] **Step 2:** `cargo test --lib -- queries views` → FAIL (derlenmez).
- [ ] **Step 3:** Uygula.
- [ ] **Step 4:** `cargo test --lib` → PASS (önceki 86 + yeniler).
- [ ] **Step 5:** Commit + push.

### Task 4: Rust: profil yazma ve medya yükleme

**Files:**
- Modify: `app/src-tauri/src/queries.rs`
- Test: aynı dosya

**Interfaces:**
- Produces:
  - `MediaKind { Cover, Avatar }` → yol `"<uid>/cover.webp"` / `"<uid>/avatar.webp"`.
  - `upload_media(kind, bytes: Vec<u8>) -> Result<String, ApiError>` — `POST /storage/v1/object/profile-media/<yol>` (`x-upsert: true`, `content-type: image/webp`), sonra genel adres + `?v=<unix saniye>` döner ve `profiles` satırına (`cover_url` / `avatar_custom_url`) yazılır. 5 MB'tan büyük gövde istek atılmadan `ApiError::TooLarge` ile reddedilir.
  - `remove_media(kind)` — nesneyi siler, sütunu `null` yapar.
  - `ProfileEdit { bio: Option<String>, showcase: Vec<ShowcaseItem { game_id, api_name }>, show_in_leaderboard: Option<bool> }`; `update_profile(edit)` — gönderilmeden önce `bio` 160 karakterle (Unicode karakter sayısı), `showcase` 4 ile sınırlanır; sunucu `SHOWCASE_INVALID` derse `ApiError::Invalid(String)`.
- [ ] **Step 1: Failing tests:** `upload_media_puts_to_own_folder_and_saves_url`, `upload_over_5mb_is_rejected_without_request`, `update_profile_trims_to_limits` (161 karakterlik `ğ` dizisi 160'a iner), `showcase_invalid_maps_to_turkish_error`.
- [ ] **Step 2–4:** `cargo test --lib -- queries` FAIL → uygula → PASS.
- [ ] **Step 5:** Commit + push.

### Task 5: Rust: ayarlar, güncelleme durumu, çıkış, komutlar ve pencere

**Files:**
- Create: `app/src-tauri/src/settings.rs`, `app/src-tauri/src/commands.rs`
- Modify: `toast.rs` (bildirimler kapalıysa kuyruğa alma ve ses çalma), `updater.rs` (durum), `engine.rs` (`sign_out`, `api()` dışa açık), `lib.rs` (komut kaydı, ana pencere `decorations(false)`), `tauri.conf.json` (CSP `img-src`'ye `https://*.steamstatic.com` zaten var; `https://avatars.steamstatic.com` kapsanır — doğrula), `capabilities/default.json` (main için `core:window:allow-minimize`, `allow-toggle-maximize`, `allow-close`, `allow-start-dragging`, `allow-is-maximized`)

**Interfaces:**
- Produces:
  - `Settings { notifications: bool = true, sound: bool = true, volume: f32 = 0.7 }`, `Settings::load(path) -> Settings` (bozuk/eksik dosya → varsayılan; `volume` 0..1'e kırpılır), `save(&self, path)`. Açılışta `ToastController`'a uygulanır.
  - `UpdateState` enum `{ Checking, UpToDate, Downloading, ReadyAfterGame, Failed }`; `updater` bunu `Mutex<UpdateState>` durumunda günceller.
  - `Engine::sign_out()` — bekleyenleri bir kez göndermeyi dener, `shutdown()`, kasadaki tokenı siler, `state.json`/`baseline.json`/`pending.json`/`platinum_shown.json` silinir, izleyici durdurulur, `generation` artar, durum `signed_in=false, error=None`.
  - Tauri komutları (`commands.rs`, hepsi `Result<T, String>`, hata metinleri Türkçe; giriş yoksa `"Önce Steam ile giriş yap."`): `get_profile() -> ProfileView`, `get_timeline(tz: String) -> Vec<MonthCount>`, `get_games() -> Vec<GameRow>`, `get_game(game_id) -> GameDetail`, `search_unlocked(query) -> Vec<AchCard>`, `save_profile(edit: ProfileEdit)`, `upload_media(kind, bytes: Vec<u8>) -> String`, `remove_media(kind)`, `get_settings() -> SettingsView { notifications, sound, volume, autostart, show_in_leaderboard }`, `set_settings(SettingsView)` (autostart `tauri_plugin_autostart::ManagerExt`), `get_app_info() -> { version, update: UpdateState }`, `sign_out()`, `preview_sound(tier)`.
- [ ] **Step 1: Failing tests:** `settings_default_when_missing_or_corrupt`, `settings_volume_is_clamped`, `notifications_off_queues_nothing_and_plays_no_sound` (ToastController saf kuyruk tarafı), `error_text_for_signed_out_is_turkish`.
- [ ] **Step 2–4:** FAIL → uygula → `cargo test --lib` PASS; `npm run tauri dev` ile pencere çerçevesiz açılır, sürüklenir, küçültülür, kapatınca tepside kalır.
- [ ] **Step 5:** Commit + push.

### Task 6: Ön yüz temeli: test kurulumu, kabuk, gezinme, ortak bileşenler

**Files:**
- Modify: `app/package.json` (`vitest`, `jsdom`, `@testing-library/react`, `react-easy-crop`; `"test": "vitest run"`), `app/vite.config.ts` (test ortamı jsdom), `app/src/main/MainRoot.tsx`
- Create: `app/src/main/api.ts` (komut sarmalayıcıları ve TS türleri — Görev 3–5 türlerinin birebir karşılığı), `app/src/main/nav.ts` (`type Screen = {name:'profile'} | {name:'games'} | {name:'game', gameId:string} | {name:'edit'} | {name:'settings'}`; `useNav()` → `{ screen, go(s), back() }`), `app/src/main/Shell.tsx` + `shell.css` (üst şerit: işaret + "Steam'e bağlı · X oynuyorsun" / "Steam bulunamadı" / "Bağlantı yok", pencere düğmeleri; sol menü; alt bilgi), `app/src/main/format.ts` (`fmtInt`, `fmtPercent`, `timeAgoTr`, `monthsTr`), `app/src/main/ui/` (`TierDot`, `GameCover` — `library_600x900.jpg`, hata olursa ad yazılı kutu, `adult` ise "18+" kutusu; `ErrorState` — mesaj + **Yeniden dene**; `EmptyState`)
- Test: `app/src/main/*.test.ts(x)`

**Interfaces:**
- Produces: `fmtInt(11826) === "11.826"`, `fmtPercent(0.3) === "%0,3"`, `timeAgoTr(ts)` → "az önce" / "5 dk önce" / "3 sa önce" / "dün" / "4 gün önce" / "12 Mart 2025"; `GameCover({appId, name, adult})`.
- Giriş yapılmamışsa ya da ilk aktarım sürüyorsa `MainRoot` Faz 2a'nın `Setup` ekranını gösterir; aksi halde `Shell`.
- [ ] **Step 1: Failing tests:** `format.test.ts` (yukarıdaki değerler), `GameCover.test.tsx` (`adult` → "18+" metni, `img` yok; görsel `error` olayı → oyun adı görünür).
- [ ] **Step 2–4:** `cd app && npm test` FAIL → uygula → PASS; `npx tsc --noEmit` temiz.
- [ ] **Step 5:** Commit + push.

### Task 7: Profilim ekranı ve başarım geçmişi

**Files:**
- Create: `app/src/main/profile/ProfileScreen.tsx`, `profile.css`, `History.tsx`, `timeline.ts`
- Test: `timeline.test.ts`, `ProfileScreen.test.tsx`

**Interfaces:**
- Consumes: `get_profile`, `get_timeline(Intl.DateTimeFormat().resolvedOptions().timeZone)`.
- Produces (`timeline.ts`): `buildYears(rows: MonthCount[], now: Date) -> { year: number; total: number; months: number[12]; platinumMonths: boolean[12] }[]` (ilk yıldan bu yıla kesintisiz, yeniden eskiye; veri yoksa yalnızca bu yıl, hepsi 0), `chartScale(values: number[]) -> { cap: number; outliers: boolean[] }` (en büyük > ikinci × 3 ise `cap = ikinci × 1,3`, değilse `cap = max(1, en büyük)`), `firstYear(rows)`.
- Ekran düzeni taslakla birebir: kapak (yoksa koyu degrade), "Profili düzenle" düğmesi → `edit`; avatar 96 px, ad (Fraunces 32 px), seviye + ilerleme çubuğu (`--pl`) + `into / next`; sağda Puan / Başarım / Platin; kupa dağılımı çubuğu ve etiketleri; geçmiş kutusu (Göster/Gizle, yalnızca açıkken `get_timeline` çağrılır, yükleme süresince iskelet); iki sütun: Son açılanlar (8, oyun adı · `timeAgoTr`) ve Vitrin (boşsa "Vitrine başarım ekle" → `edit`); Platin rafı (ilk 8 + "+N", Tümü → platin olanlara süzülmüş `games`).
- [ ] **Step 1: Failing tests:** `buildYears([])` → tek yıl, 12 sıfır; `buildYears` 2013 ve 2026 verisiyle 14 yıl, aradaki boş yıllar 0; `chartScale([3494,126,97])` → `cap ≈ 163.8`, `outliers[0] === true`; `chartScale([0,0])` → `cap 1`; `ProfileScreen` boş profilde (0 başarım, vitrin/platin yok) "Henüz başarım yok" ve "Vitrine başarım ekle" görünür, grafik ilk anda görünmez, "Göster"e basınca `get_timeline` bir kez çağrılır.
- [ ] **Step 2–4:** FAIL → uygula → PASS.
- [ ] **Step 5:** `npm run tauri dev` ile kendi verinle aç; 1440×900 ve 900×640 ekran görüntüsü al, taslakla yan yana karşılaştır (boşluklar, yazı boyutları, renkler). Commit + push.

### Task 8: Oyunlar ve oyun ayrıntısı

**Files:**
- Create: `app/src/main/games/GamesScreen.tsx`, `GameScreen.tsx`, `games.css`, `games.ts`
- Test: `games.test.ts`, `GameScreen.test.tsx`

**Interfaces:**
- Produces (`games.ts`): `type SortMode = 'recent' | 'completion' | 'name'`; `sortGames(rows, mode)` (`recent`: `last_played` azalan, null'lar sonda; `completion`: `unlocked/total` azalan, eşitse ad; `name`: `localeCompare(…, 'tr')`), `searchGames(rows, q)` (Türkçe büyük/küçük harf duyarsız: "İ/i", "I/ı"), `type AchFilter = 'all' | 'unlocked' | 'locked' | 'rarest'`; `filterAchievements(list, f)` (`rarest`: yüzdesi bilinenler artan, bilinmeyenler sonda).
- Liste: kapak küçük resmi, ad, `unlocked / total` + ilerleme çubuğu, platin elması, son oynama; üstte arama ve sıralama seçimi; `filter: 'platinum'` girişi (Platin rafı "Tümü"). Başarımı olmayan oyunlar listenin sonunda soluk.
- Ayrıntı: `library_hero.jpg` üst görsel (hata/yetişkin → düz zemin), kapak, kupa dağılımı, ilerleme, filtre sekmeleri; satır: simge (açılmamışsa gri simge), ad, açıklama (gizli + açılmamışsa "Gizli başarım — göstermek için tıkla"), nadirlik yüzdesi, kupa noktası, puan, açılış tarihi.
- [ ] **Step 1: Failing tests:** sıralama ve arama örnekleri (`"ışık"` aramasında "IŞIK AVCISI" bulunur), `filterAchievements` her filtre, `GameScreen`'de gizli başarım tıklanmadan açıklama görünmez, tıklayınca görünür.
- [ ] **Step 2–4:** FAIL → uygula → PASS; 820 oyunluk gerçek listede kaydırma akıcı (gerekirse yalnızca görünür satırlar çizilir).
- [ ] **Step 5:** Ekran görüntüsüyle kontrol; commit + push.

### Task 9: Profil düzenleme

**Files:**
- Create: `app/src/main/edit/EditScreen.tsx`, `edit.css`, `Cropper.tsx`, `ShowcasePicker.tsx`, `image.ts`
- Test: `image.test.ts`, `EditScreen.test.tsx`

**Interfaces:**
- Produces (`image.ts`): `validateImage(file: {type: string; size: number}) -> string | null` (null = uygun; değilse Türkçe hata: "Yalnızca JPEG, PNG ya da WebP yükleyebilirsin." / "Görsel en fazla 5 MB olabilir."), `MIN_SIZE = { cover: {w: 1200, h: 400}, avatar: {w: 200, h: 200} }` ve `tooSmall(kind, w, h)` ("Görsel çok küçük, en az 1200×400 olmalı."), `cropToWebp(img, area, kind) -> Promise<Uint8Array>` (kapak 1500×500, avatar 400×400, WebP kalite 0,86).
- Ekran: kapak alanı (3:1 kırpma), avatar (1:1 yuvarlak kırpma), "Kaldır" düğmeleri; tanıtım `textarea` + `n / 160` sayacı; vitrin: 4 yuva, "Ekle" → `ShowcasePicker` (300 ms gecikmeli arama, `search_unlocked`, seçili olanlar işaretli, en fazla 4); **Kaydet** (mercan) / **Vazgeç**; kaydederken düğme kilitli; hata kutunun altında; başarıda profile dönülür ve profil yeniden yüklenir.
- [ ] **Step 1: Failing tests:** `validateImage` (6 MB PNG, GIF, 4 MB WebP), `tooSmall('cover', 800, 300)`, `EditScreen`'de 161. karakter yazılamaz ve sayaç "160 / 160", vitrinde 5. seçim engellenir, kaydet hatasında girilenler kaybolmaz.
- [ ] **Step 2–4:** FAIL → uygula → PASS; gerçek yükleme: kapak ve avatar yüklenir, profil ekranında görünür, Supabase Storage'da `<uid>/cover.webp` vardır.
- [ ] **Step 5:** Commit + push.

### Task 10: Ayarlar ekranı

**Files:**
- Create: `app/src/main/settings/SettingsScreen.tsx`, `settings.css`
- Test: `SettingsScreen.test.tsx`

**Interfaces:**
- Consumes: `get_settings`, `set_settings`, `get_app_info`, `sign_out`, `preview_sound`.
- Ekran grupları: **Genel** (Windows ile başlat), **Bildirimler** (bildirimler aç/kapa; ses aç/kapa; ses seviyesi kaydırıcısı — bırakınca altın sesi örneği çalar), **Gizlilik** ("Sıralamada görünme" — açıkken `show_in_leaderboard = false`), **Hesap** (bağlı Steam adı, **Çıkış yap** — onay kutusu: "Çıkış yaparsan bu bilgisayarda başarımların yakalanmaz. Emin misin?"), **Hakkında** (sürüm, güncelleme durumu metni: "Güncel" / "Denetleniyor…" / "Yeni sürüm indiriliyor" / "Oyunu kapatınca kurulacak" / "Güncelleme denetlenemedi").
- Her değişiklik anında kaydedilir; kayıt hatasında anahtar eski durumuna döner ve hata gösterilir.
- [ ] **Step 1: Failing tests:** "Sıralamada görünme" açılınca `set_settings` `showInLeaderboard: false` ile çağrılır; `set_settings` hata verirse anahtar geri döner; çıkış onaylanmadan `sign_out` çağrılmaz.
- [ ] **Step 2–4:** FAIL → uygula → PASS; elle: ses kapalıyken başarım bildirimi sessiz, bildirimler kapalıyken hiç kutucuk yok.
- [ ] **Step 5:** Commit + push.

### Task 11: Son kontrol, inceleme ve v0.2.0

**Files:**
- Modify: `app/src-tauri/tauri.conf.json`, `app/src-tauri/Cargo.toml`, `app/package.json` (`0.2.0`)

- [ ] **Step 1:** Tüm testler: `cargo test --manifest-path app/src-tauri/Cargo.toml --lib`, kökte `npm test`, `cd app && npm test && npx tsc --noEmit` → hepsi PASS.
- [ ] **Step 2:** Sürüm derlemesiyle elle tur (kullanıcıyla): profil, geçmiş (Göster/Gizle, yıl değiştirme), oyunlar (arama, sıralama, ayrıntı, gizli başarım), düzenleme (kapak, avatar, tanıtım, vitrin), ayarlar (her anahtar), çıkış + yeniden giriş. Pencere kapalıyken bellek < 130 MB, açıkken ölç ve not et.
- [ ] **Step 3:** Son inceleme (en yetenekli model) → düzeltme turu (her düzeltme önce başarısız test).
- [ ] **Step 4:** `docs/release.md` adımlarıyla imzalı derle, ASCII ad, `latest.json`, `gh release create v0.2.0 … --target faz2b-ekranlar` — **yayın kullanıcı onayıyla**. v0.1.0 kurulu bilgisayarda otomatik güncellemenin geldiğini doğrula.
- [ ] **Step 5:** PR → main (kullanıcı onayıyla birleştirilir).
