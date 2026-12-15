# Faz 1 — Çekirdek (bulut, Steam girişi, ilk aktarım, puanlama) Uygulama Planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bir kullanıcı Steam ile giriş yapınca bütün Steam başarımlarının Supabase'e aktarılması, nadirliğe göre kupa/puan alması, platinlerin ve seviyenin hesaplanması; ayrıca canlı algılamanın dayandığı varsayımın (Steam yerel dosyaları) bir denemeyle doğrulanması.

**Architecture:** Tüm iş mantığı `supabase/functions/_shared/` altında saf TypeScript modüllerde; dış bağımlılıklar (fetch, veritabanı) parametre olarak verilir ve Node'da Vitest ile test edilir. Edge Function giriş dosyaları ince kalır ve yalnızca bu modülleri bağlar. Uçtan uca doğrulama, ileride Tauri uygulamasının da kullanacağı loopback giriş akışını taklit eden bir Node betiğiyle yapılır.

**Tech Stack:** Supabase (Postgres, Auth, Edge Functions/Deno), `@supabase/supabase-js@2`, TypeScript, Vitest, Node 22+ (kurulu: 26), Supabase CLI (`npx supabase`, Docker gerekmez: `--use-api`).

**Spec:** `docs/superpowers/specs/2026-12-15-kupalik-design.md` (bölüm 3, 5, 6, 11). Bu plan aşama 1'i ve aşama 2'nin ilk adımı olan algılama denemesini kapsar. Sonraki aşamalar ayrı planlarla yazılacak.

## Global Constraints

- Steam Web API anahtarı ve Supabase servis anahtarı yalnızca sunucu ortamında ve gitignore'lu `.env`'de; depo **açık** (github.com/Ralwuin/kupalik), depoya yalnızca `.env.example` girer.
- Kullanıcıdan asla Steam şifresi alınmaz; giriş yalnızca Steam OpenID 2.0 (`https://steamcommunity.com/openid/login`).
- Steam yanıtı sunucuda `openid.mode=check_authentication` ile doğrulanır.
- Kupa: Bronz `p ≥ 25` · Gümüş `5 ≤ p < 25` · Altın `p < 5` (p = global açılma yüzdesi).
- Puan: `min(500, max(15, round(15 × √(100 / p))))`. Platin: `300 + puan(p_min)`. `FORMULA_VERSION = 1`.
- Seviye: k → k+1 için `100 + 40 × (k − 1)` puan; başlangıç seviye 1.
- Kupa seviyesi, puan, açılış anındaki yüzde ve formül sürümü her açılışta saklanır ve sonradan değişmez (yalnızca formül değişince toplu yeniden hesap).
- Platin bir kez verilince geri alınmaz (oyuna yeni başarım eklense bile).
- Steam API dili: `l=turkish`.
- Veri modeli platform alanı taşır: oyun kimliği `"steam:<appid>"` biçiminde metin.
- İstemciler (anon/authenticated) puan, başarım ve oyun tablolarına **yazamaz**; yazmayı yalnızca servis anahtarıyla çalışan fonksiyonlar yapar. Herkes okuyabilir (yarı açık model, spec bölüm 9).
- Her görev sonunda commit **ve** `git push` (kullanıcı isteği). Commit mesajı sonu: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Kodda tanımlayıcılar İngilizce, kullanıcıya görünen metinler Türkçe.

## Review Focus

1. **Global yüzdesi 0 veya hiç olmayan başarım** (yeni eklenmiş, Steam henüz yüzde vermemiş): program çökmemeli; 0 → 500 puan/altın, yüzde yok → 15 puan/bronz ve `rarity_at_unlock = null`. Test: Görev 1 ve Görev 5.
2. **"Oyun ayrıntıları" gizli profil:** yarım/boş aktarım yapılmamalı, açık bir `GAME_DETAILS_PRIVATE` hatası dönmeli. Test: Görev 2 ve Görev 5.
3. **Aktarım ortasında Steam 429/5xx:** işlenmeyen oyun `pending` kalmalı, tekrar çalıştırınca kaldığı yerden devam etmeli, aynı başarıma iki kez puan yazılmamalı. Test: Görev 5.
4. **Girişte açık yönlendirme / token sızıntısı:** `next` yalnızca `http://127.0.0.1:<port>/callback` veya izinli site kökenleri olabilir; tokenlar URL'nin sorgu kısmında değil `#` parçasında taşınır. Test: Görev 3.
5. **Oyuna sonradan başarım eklenmesi (DLC):** önceden alınmış platin geri alınmamalı. Test: Görev 5.

---

### Task 0: Hesaplar ve anahtarlar (kullanıcı yapar, rehberle)

Kod yok. Uygulayıcı bu adımları kullanıcıya Türkçe, tek tek anlatır ve her birinin bittiğini kullanıcıdan duyar. Hesap açma ve şifre girme işlerini kullanıcı kendisi yapar.

- [ ] **Step 1:** Kullanıcı supabase.com'da ücretsiz hesap açar ve `kupalik-dev` adlı bir proje oluşturur (bölge: Frankfurt `eu-central-1`). Veritabanı şifresini kendisi saklar.
- [ ] **Step 2:** Kullanıcı `https://steamcommunity.com/dev/apikey` adresinden Steam Web API anahtarı alır (alan adı kutusuna `localhost` yazılabilir).
- [ ] **Step 3:** Kullanıcı Steam profil gizlilik ayarında **Oyun ayrıntıları = Herkese açık** olduğunu kontrol eder.
- [ ] **Step 4:** Kullanıcı terminalde `npx supabase login` çalıştırır (tarayıcıda onay).
- [ ] **Step 5:** Kullanıcı proje ayarlarından değerleri alıp `.env` dosyasına yazar (uygulayıcı `.env`'nin içeriğini sohbete yazdırmaz, okumaz): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PROJECT_REF`, `STEAM_API_KEY`.

Doğrulama: `node -e "require('fs').readFileSync('.env','utf8').split('\n').filter(Boolean).forEach(l=>console.log(l.split('=')[0], l.split('=')[1]?'✓':'BOŞ'))"` beş anahtarın hepsini `✓` gösterir.

---

### Task 1: Proje iskeleti ve puanlama modülü

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.env.example`
- Create: `supabase/config.toml` (`npx supabase init` ile)
- Create: `supabase/functions/_shared/scoring.ts`
- Test: `supabase/functions/_shared/scoring.test.ts`

**Interfaces:**
- Produces:
  - `type Tier = 'bronze' | 'silver' | 'gold'`
  - `const FORMULA_VERSION = 1`
  - `tierFor(percent: number | null): Tier` — `null` → `'bronze'`
  - `pointsFor(percent: number | null): number` — `null` → 15, `p ≤ 0` → 500
  - `platinumPoints(minPercent: number | null): number` — `300 + pointsFor(minPercent)`
  - `pointsToNextLevel(level: number): number` — `100 + 40 × (level − 1)`
  - `levelFor(totalPoints: number): { level: number; intoLevel: number; neededForNext: number }`

- [ ] **Step 1: İskelet.** `npm init -y`; devDependencies: `typescript`, `vitest`, `@supabase/supabase-js@^2`, `supabase` (CLI). Scripts: `"test": "vitest run"`, `"test:db": "vitest run tests/db"`. `tsconfig.json`: `"module": "ESNext"`, `"moduleResolution": "Bundler"`, `"allowImportingTsExtensions": true`, `"noEmit": true`, `"strict": true`, `"lib": ["ES2022","DOM"]`. `vitest.config.ts`: `include: ['supabase/functions/**/*.test.ts','tests/**/*.test.ts']`, `resolve.alias: { 'npm:@supabase/supabase-js@2': '@supabase/supabase-js' }` (Deno dosyaları `npm:` belirteciyle içe aktarır). `npx supabase init` (VS Code/IntelliJ ayar sorularına hayır). `.env.example` Task 0'daki beş anahtarı boş değerle listeler. Tüm `_shared` içi importlar `.ts` uzantılı göreli yollardır (Deno uyumu).

- [ ] **Step 2: Failing test yaz** — `scoring.test.ts`:

```ts
import { tierFor, pointsFor, platinumPoints, pointsToNextLevel, levelFor, FORMULA_VERSION } from './scoring.ts';

test('tier boundaries', () => {
  expect(tierFor(25)).toBe('bronze');  expect(tierFor(24.99)).toBe('silver');
  expect(tierFor(5)).toBe('silver');   expect(tierFor(4.99)).toBe('gold');
  expect(tierFor(null)).toBe('bronze');
});
test('points follow 15*sqrt(100/p), clamped 15..500', () => {
  expect(pointsFor(100)).toBe(15); expect(pointsFor(60)).toBe(19); expect(pointsFor(10)).toBe(47);
  expect(pointsFor(1)).toBe(150);  expect(pointsFor(0.5)).toBe(212); expect(pointsFor(0.1)).toBe(474);
  expect(pointsFor(0.05)).toBe(500); expect(pointsFor(0)).toBe(500); expect(pointsFor(null)).toBe(15);
});
test('platinum = 300 + points(p_min)', () => { expect(platinumPoints(4.1)).toBe(300 + pointsFor(4.1)); });
test('level curve', () => {
  expect(pointsToNextLevel(1)).toBe(100); expect(pointsToNextLevel(10)).toBe(460); expect(pointsToNextLevel(50)).toBe(2060);
  expect(levelFor(0)).toEqual({ level: 1, intoLevel: 0, neededForNext: 100 });
  expect(levelFor(99)).toEqual({ level: 1, intoLevel: 99, neededForNext: 100 });
  expect(levelFor(100)).toEqual({ level: 2, intoLevel: 0, neededForNext: 140 });
  expect(levelFor(240)).toEqual({ level: 3, intoLevel: 0, neededForNext: 180 });
});
test('formula version', () => expect(FORMULA_VERSION).toBe(1));
```

- [ ] **Step 3:** `npx vitest run supabase/functions/_shared/scoring.test.ts` → FAIL (modül yok).
- [ ] **Step 4:** `scoring.ts`'i yukarıdaki imzalarla yaz.
- [ ] **Step 5:** Aynı komut → PASS.
- [ ] **Step 6: Commit + push**

```bash
git add package.json package-lock.json tsconfig.json vitest.config.ts .env.example supabase/config.toml supabase/.gitignore supabase/functions/_shared/scoring.ts supabase/functions/_shared/scoring.test.ts
git commit -m "Proje iskeleti ve puanlama kuralları"
git push
```

---

### Task 2: Steam Web API istemcisi

**Files:**
- Create: `supabase/functions/_shared/steam-api.ts`
- Test: `supabase/functions/_shared/steam-api.test.ts`

**Interfaces:**
- Produces:

```ts
export interface PlayerSummary { steamId: string; personaName: string; avatarUrl: string }
export interface OwnedGame { appId: number; name: string; playtimeMinutes: number; lastPlayed: Date | null; iconUrl: string | null }
export interface SchemaAchievement { apiName: string; name: string; description: string; hidden: boolean; iconUrl: string; iconGrayUrl: string }
export interface PlayerAchievement { apiName: string; unlockedAt: Date }          // yalnızca achieved === 1 olanlar
export type SteamErrorCode = 'GAME_DETAILS_PRIVATE' | 'NO_STATS' | 'RATE_LIMITED' | 'UPSTREAM';
export class SteamApiError extends Error { code: SteamErrorCode }
export interface SteamApi {
  getPlayerSummary(steamId: string): Promise<PlayerSummary>;
  getOwnedGames(steamId: string): Promise<OwnedGame[]>;
  getSchema(appId: number): Promise<SchemaAchievement[]>;                         // başarımı yoksa []
  getGlobalPercentages(appId: number): Promise<Map<string, number>>;              // apiName → yüzde
  getPlayerAchievements(steamId: string, appId: number): Promise<PlayerAchievement[]>;
}
export function createSteamApi(opts: { apiKey: string; fetch: typeof fetch; lang?: string }): SteamApi; // lang varsayılan 'turkish'
```

Uç noktalar (`https://api.steampowered.com`): `ISteamUser/GetPlayerSummaries/v2` (`steamids`), `IPlayerService/GetOwnedGames/v1` (`include_appinfo=1&include_played_free_games=1`), `ISteamUserStats/GetSchemaForGame/v2` (`appid`, `l`), `ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2` (`gameid`), `ISteamUserStats/GetPlayerAchievements/v1` (`steamid`, `appid`, `l`). Oyun simgesi: `https://media.steampowered.com/steamcommunity/public/images/apps/{appid}/{img_icon_url}.jpg`; `img_icon_url` boşsa `null`. `rtime_last_played` 0 ise `lastPlayed = null`.

- [ ] **Step 1: Failing testler** — sahte `fetch` URL'ye göre hazır JSON döner. Test adları ve iddiaları:
  - `getOwnedGames maps fields` — `{response:{game_count:1,games:[{appid:367520,name:'Hollow Knight',playtime_forever:600,rtime_last_played:1700000000,img_icon_url:'abc'}]}}` → `[{appId:367520,name:'Hollow Knight',playtimeMinutes:600,lastPlayed:new Date(1700000000*1000),iconUrl:'https://media.steampowered.com/steamcommunity/public/images/apps/367520/abc.jpg'}]`.
  - `getOwnedGames throws GAME_DETAILS_PRIVATE when response is empty` — `{response:{}}` → `SteamApiError` ve `code === 'GAME_DETAILS_PRIVATE'`.
  - `getOwnedGames returns [] for a public profile with zero games` — `{response:{game_count:0}}` → `[]`.
  - `getSchema returns [] when game has no achievements` — `{game:{}}` → `[]`; `hidden: 1` → `hidden: true`; açıklama alanı yoksa `description: ''`.
  - `getGlobalPercentages parses string percents` — `{achievementpercentages:{achievements:[{name:'A',percent:'12.5'},{name:'B',percent:0.8}]}}` → `Map{A→12.5,B→0.8}`.
  - `getPlayerAchievements keeps only achieved` — `achieved:0` olan dışarıda; `unlocktime` saniye → `Date`.
  - `getPlayerAchievements throws NO_STATS on 400` — HTTP 400 gövdesi `{playerstats:{error:'Requested app has no stats',success:false}}` → `code === 'NO_STATS'`.
  - `429 → RATE_LIMITED, 500 → UPSTREAM` (herhangi bir çağrıda).
  - `sends key and l=turkish` — istenen URL `key=` ve `l=turkish` içerir.
- [ ] **Step 2:** `npx vitest run supabase/functions/_shared/steam-api.test.ts` → FAIL.
- [ ] **Step 3:** `steam-api.ts`'i yaz.
- [ ] **Step 4:** Aynı komut → PASS.
- [ ] **Step 5: Commit + push** — `git add supabase/functions/_shared/steam-api*.ts && git commit -m "Steam Web API istemcisi" && git push`

---

### Task 3: Steam OpenID ve güvenli yönlendirme

**Files:**
- Create: `supabase/functions/_shared/openid.ts`, `supabase/functions/_shared/redirects.ts`
- Test: `supabase/functions/_shared/openid.test.ts`, `supabase/functions/_shared/redirects.test.ts`

**Interfaces:**
- Produces:
  - `const STEAM_OPENID_ENDPOINT = 'https://steamcommunity.com/openid/login'`
  - `buildSteamLoginUrl(returnTo: string, realm: string): string` — `openid.ns=http://specs.openid.net/auth/2.0`, `openid.mode=checkid_setup`, `openid.return_to`, `openid.realm`, `openid.identity` ve `openid.claimed_id` = `http://specs.openid.net/auth/2.0/identifier_select`.
  - `class OpenIdError extends Error { code: 'INVALID' | 'NOT_STEAM' | 'BAD_RETURN_TO' | 'BAD_CLAIMED_ID' }`
  - `verifySteamAssertion(params: URLSearchParams, expectedReturnToPrefix: string, fetchFn: typeof fetch): Promise<string>` — 17 haneli SteamID64 döner.
  - `isAllowedNext(next: string, allowedOrigins: string[]): boolean`
  - `withSessionFragment(next: string, s: { accessToken: string; refreshToken: string; expiresAt: number }): string`

Doğrulama sırası: `openid.op_endpoint` tam olarak `STEAM_OPENID_ENDPOINT` değilse `NOT_STEAM`; `openid.return_to` `expectedReturnToPrefix` ile başlamıyorsa `BAD_RETURN_TO`; `openid.claimed_id` `^https://steamcommunity\.com/openid/id/(\d{17})$` değilse `BAD_CLAIMED_ID`; sonra tüm `openid.*` parametreleri `openid.mode=check_authentication` ile aynı uç noktaya **POST** edilir, gövde `is_valid:true` satırı içermiyorsa `INVALID`.

`isAllowedNext`: URL ayrıştırılamazsa `false`. İzinli: (a) `protocol === 'http:'`, `hostname === '127.0.0.1'`, `port` boş değil, `pathname === '/callback'`; (b) `origin` `allowedOrigins` içinde tam eşleşir.

- [ ] **Step 1: Failing testler:**
  - `buildSteamLoginUrl includes identifier_select and return_to`.
  - `verify returns steamId when Steam says is_valid:true` — sahte fetch `ns:http://specs.openid.net/auth/2.0\nis_valid:true\n` döner → `'76561198000000000'`; fetch'e giden istek `POST`, gövdede `openid.mode=check_authentication`.
  - `verify rejects is_valid:false` → `INVALID`.
  - `verify rejects foreign op_endpoint` → `NOT_STEAM`, fetch çağrılmaz.
  - `verify rejects return_to of another site` → `BAD_RETURN_TO`.
  - `verify rejects malformed claimed_id` (`.../id/123`) → `BAD_CLAIMED_ID`.
  - `isAllowedNext`: `http://127.0.0.1:53111/callback` → true; `http://127.0.0.1/callback` → false; `http://127.0.0.1.evil.com:80/callback` → false; `http://localhost:5000/callback` → false; `https://evil.com` → false; `javascript:alert(1)` → false; `https://kupalik.vercel.app/auth` izinliyse true.
  - `withSessionFragment puts tokens after # not ?` — sonuç `?access_token` içermez, `#access_token=...&refresh_token=...&expires_at=...` içerir.
- [ ] **Step 2:** `npx vitest run supabase/functions/_shared/openid.test.ts supabase/functions/_shared/redirects.test.ts` → FAIL.
- [ ] **Step 3:** İki modülü yaz.
- [ ] **Step 4:** Aynı komut → PASS.
- [ ] **Step 5: Commit + push** — `git add supabase/functions/_shared/openid*.ts supabase/functions/_shared/redirects*.ts && git commit -m "Steam OpenID doğrulaması ve güvenli yönlendirme" && git push`

---

### Task 4: Veritabanı şeması ve erişim kuralları

**Files:**
- Create: `supabase/migrations/20261215000001_core.sql`
- Test: `tests/db/rls.test.ts`

**Interfaces:**
- Produces (tablolar; zaman alanları `timestamptz`):
  - `profiles(id uuid pk references auth.users on delete cascade, steam_id text unique not null, persona_name text not null, avatar_url text, total_points int not null default 0, achievement_count int not null default 0, platinum_count int not null default 0, created_at default now())`
  - `games(id text pk /* 'steam:<appid>' */, platform text not null default 'steam', external_id text not null, name text not null, icon_url text, has_achievements boolean, achievement_count int not null default 0, schema_fetched_at, rarity_fetched_at, unique(platform, external_id))`
  - `achievements(game_id text references games, api_name text, name text not null, description text not null default '', hidden boolean not null default false, icon_url text, icon_gray_url text, global_percent numeric, primary key(game_id, api_name))`
  - `user_games(user_id uuid references profiles on delete cascade, game_id text references games, playtime_minutes int not null default 0, last_played, sync_state text not null default 'pending' check (sync_state in ('pending','done','no_stats','error')), unlocked_count int not null default 0, is_platinum boolean not null default false, platinum_at, platinum_points int, primary key(user_id, game_id))`
  - `user_achievements(user_id uuid references profiles on delete cascade, game_id text, api_name text, unlocked_at not null, rarity_at_unlock numeric, tier text not null check (tier in ('bronze','silver','gold')), points int not null, formula_version int not null, primary key(user_id, game_id, api_name), foreign key(game_id, api_name) references achievements)`
  - `refresh_profile_stats(p_user uuid) returns void` — `security definer`; `total_points = sum(user_achievements.points) + sum(coalesce(user_games.platinum_points,0))`, `achievement_count = count(user_achievements)`, `platinum_count = count(user_games where is_platinum)`. `revoke execute ... from anon, authenticated`.
  - RLS her tabloda açık; yalnızca `select` politikası, `to anon, authenticated using (true)`. Insert/update/delete politikası yok.

- [ ] **Step 1: Failing test** — `tests/db/rls.test.ts`; `.env` değerleri yoksa `describe.skip`. Servis istemcisiyle `auth.admin.createUser({ email: 'rls-test-<rastgele>@steam.invalid', email_confirm: true, password: <rastgele> })`, o kullanıcı için `profiles` ve bir `games`/`achievements`/`user_achievements` satırı yazar; sonra:
  - `anon can read profiles` — anon istemci `profiles` select → hata yok, satır görünür.
  - `anon cannot insert user_achievements` — hata döner.
  - `signed-in user cannot raise own total_points` — test kullanıcısı parolayla giriş yapar, `update profiles set total_points=999999 where id=self` → değer değişmez (tekrar okunur, 999999 değildir).
  - `anon cannot call refresh_profile_stats` — `rpc` hata döner.
  - `refresh_profile_stats sums points and platinum` — 2 açılış (19 + 150) ve bir platin (`platinum_points = 374`) → `total_points = 543`, `achievement_count = 2`, `platinum_count = 1`.
  - `afterAll` test kullanıcısını siler (cascade).
- [ ] **Step 2:** `npm run test:db` → FAIL (tablolar yok).
- [ ] **Step 3:** Migration'ı yaz; `npx supabase link --project-ref $SUPABASE_PROJECT_REF` (şifreyi kullanıcı girer) ve `npx supabase db push`.
- [ ] **Step 4:** `npm run test:db` → PASS.
- [ ] **Step 5: Commit + push** — `git add supabase/migrations tests/db && git commit -m "Veritabanı şeması ve erişim kuralları" && git push`

---

### Task 5: Aktarım mantığı (kütüphane + oyun oyun başarımlar)

**Files:**
- Create: `supabase/functions/_shared/repo.ts` (arayüz), `supabase/functions/_shared/repo-supabase.ts` (supabase-js uygulaması), `supabase/functions/_shared/sync.ts`
- Create: `supabase/functions/_shared/testing/fake-repo.ts`, `supabase/functions/_shared/testing/fake-steam.ts`
- Test: `supabase/functions/_shared/sync.test.ts`

**Interfaces:**
- Consumes: Task 1 `tierFor`, `pointsFor`, `platinumPoints`, `FORMULA_VERSION`; Task 2 `SteamApi`, `SteamApiError`, `OwnedGame`, `SchemaAchievement`.
- Produces (`repo.ts`):

```ts
export type SyncState = 'pending' | 'done' | 'no_stats' | 'error';
export interface GameRow { id: string; appId: number; hasAchievements: boolean | null; achievementCount: number; schemaFetchedAt: Date | null; rarityFetchedAt: Date | null }
export interface PendingGame { gameId: string; appId: number; isPlatinum: boolean }
export interface UnlockRow { apiName: string; unlockedAt: Date; rarityAtUnlock: number | null; tier: Tier; points: number; formulaVersion: number }
export interface Repo {
  upsertOwnedGames(userId: string, games: OwnedGame[]): Promise<void>;     // yeni satır ya da last_played değişmişse sync_state='pending'
  countPending(userId: string): Promise<number>;
  takePending(userId: string, limit: number): Promise<PendingGame[]>;
  getGame(gameId: string): Promise<GameRow | null>;
  saveSchema(gameId: string, achievements: SchemaAchievement[], percents: Map<string, number>, now: Date): Promise<void>; // has_achievements, achievement_count, *_fetched_at
  saveRarity(gameId: string, percents: Map<string, number>, now: Date): Promise<void>;
  getPercents(gameId: string): Promise<Map<string, number | null>>;       // tüm başarımlar, yüzdesi yoksa null
  getUnlockedApiNames(userId: string, gameId: string): Promise<Set<string>>;
  insertUnlocks(userId: string, gameId: string, rows: UnlockRow[]): Promise<void>; // çakışmada hiçbir şey yapma
  updateUserGame(userId: string, gameId: string, patch: { syncState?: SyncState; unlockedCount?: number; isPlatinum?: boolean; platinumAt?: Date; platinumPoints?: number }): Promise<void>;
  refreshProfileStats(userId: string): Promise<void>;
}
export const gameIdFor = (appId: number) => `steam:${appId}`;
```

- Produces (`sync.ts`):
  - `const BATCH_SIZE = 10`, `const RARITY_MAX_AGE_DAYS = 7`
  - `syncLibrary(deps: { steam: SteamApi; repo: Repo }, userId: string, steamId: string): Promise<{ pending: number }>`
  - `syncGamesBatch(deps: { steam: SteamApi; repo: Repo; now: () => Date }, userId: string, steamId: string, batchSize?: number): Promise<{ processed: number; remaining: number; rateLimited: boolean }>`

`syncGamesBatch` oyun başına: şema hiç alınmamışsa şema + yüzdeleri al ve kaydet; yüzdeler `RARITY_MAX_AGE_DAYS`'ten eskiyse yalnızca yüzdeleri yenile. Başarımı yoksa `no_stats`. Varsa oyuncu başarımlarını al; daha önce kaydedilmemiş her açılış için `rarityAtUnlock = o anki global yüzde (yoksa null)`, `tier`, `points`, `FORMULA_VERSION` ile `insertUnlocks`. `unlockedCount` güncelle. `unlockedCount === achievementCount > 0` ve platin yoksa: `isPlatinum`, `platinumAt` = en geç açılış zamanı, `platinumPoints = platinumPoints(en küçük yüzde)`. Durum `done`. `NO_STATS` → `no_stats`. `RATE_LIMITED` → hemen dur, o oyun ve kalanlar `pending` kalır, `rateLimited: true`. Diğer hatalar → o oyun `error`, devam. Sonunda `refreshProfileStats`.

- [ ] **Step 1: Failing testler** (`FakeRepo` bellekte, `FakeSteam` tablo güdümlü):
  - `syncLibrary marks all owned games pending` — 3 oyun → `{ pending: 3 }`.
  - `syncLibrary surfaces GAME_DETAILS_PRIVATE and writes nothing` — hata fırlar, repo boş.
  - `batch scores unlocks with tier, points and frozen rarity` — A %60, B %1, C açılmamış → A bronze/19, B gold/150, ikisi de `formulaVersion: 1`, `rarityAtUnlock` 60 ve 1.
  - `missing global percent → 15 points bronze, rarity null`; `percent 0 → 500 gold`.
  - `full completion awards platinum once` — 2/2 açık, en küçük %4.1 → `isPlatinum`, `platinumPoints = 300 + pointsFor(4.1)`, `platinumAt` = son açılış.
  - `platinum survives new DLC achievements` — platinli oyuna şemada 3. başarım eklenir, yeniden senkron → `isPlatinum` hâlâ true, `unlockedCount` 2, platin puanı değişmez.
  - `re-running batch does not duplicate unlocks` — iki kez çalıştır → açılış sayısı aynı.
  - `rate limit stops batch and leaves games pending` — 2. oyunda `RATE_LIMITED` → `processed: 1`, `rateLimited: true`, 2. ve 3. oyun `pending`; ikinci çağrı kalanı bitirir.
  - `game without achievements → no_stats`.
  - `rarity older than 7 days is refreshed, newer is not` — `getGlobalPercentages` çağrı sayısıyla.
  - `refreshProfileStats is called once per batch`.
- [ ] **Step 2:** `npx vitest run supabase/functions/_shared/sync.test.ts` → FAIL.
- [ ] **Step 3:** `repo.ts`, sahte uygulamalar ve `sync.ts`'i yaz.
- [ ] **Step 4:** Aynı komut → PASS.
- [ ] **Step 5:** `repo-supabase.ts`: `createSupabaseRepo(client: SupabaseClient): Repo` (servis anahtarlı istemci; `insertUnlocks` için `upsert(..., { onConflict: 'user_id,game_id,api_name', ignoreDuplicates: true })`; `refreshProfileStats` için `rpc('refresh_profile_stats', { p_user })`). Birim testi yok; Task 7'deki uçtan uca testle doğrulanır. `npx tsc --noEmit` → hata yok.
- [ ] **Step 6: Commit + push** — `git add supabase/functions/_shared && git commit -m "Başarım aktarım mantığı" && git push`

---

### Task 6: Edge Functions (giriş, geri dönüş, senkron) ve yayın

**Files:**
- Create: `supabase/functions/_shared/session.ts`
- Create: `supabase/functions/steam-login/index.ts`, `supabase/functions/steam-callback/index.ts`, `supabase/functions/sync-library/index.ts`, `supabase/functions/sync-games/index.ts`
- Modify: `supabase/config.toml`

**Interfaces:**
- Consumes: Task 2 `createSteamApi`; Task 3 `buildSteamLoginUrl`, `verifySteamAssertion`, `isAllowedNext`, `withSessionFragment`; Task 5 `createSupabaseRepo`, `syncLibrary`, `syncGamesBatch`.
- Produces (HTTP; temel adres `${SUPABASE_URL}/functions/v1`):
  - `GET /steam-login?next=<url>` → `next` izinsizse 400; değilse 302 Steam'e, `return_to = ${SUPABASE_URL}/functions/v1/steam-callback?next=<encoded next>`, `realm = SUPABASE_URL`.
  - `GET /steam-callback?next=...&openid.*` → doğrula; profili oluştur/güncelle (`getPlayerSummary`'den ad ve avatar); oturum aç; 302 `withSessionFragment(next, session)`. Hata → 302 `next#error=<code>` (next izinliyse), değilse 400.
  - `POST /sync-library` (Authorization: Bearer <access token>) → `200 { pending }` | `409 { error: 'GAME_DETAILS_PRIVATE' }`.
  - `POST /sync-games` → `200 { processed, remaining, rateLimited }`.
  - `session.ts`: `createSessionForSteamUser(admin: SupabaseClient, anon: SupabaseClient, steamId: string): Promise<{ userId: string; accessToken: string; refreshToken: string; expiresAt: number }>` — kullanıcı e-postası `${steamId}@steam.invalid` (hiç e-posta gönderilmez); yoksa `admin.auth.admin.createUser({ email, email_confirm: true })`; `admin.auth.admin.generateLink({ type: 'magiclink', email })` → `properties.hashed_token`; `anon.auth.verifyOtp({ type: 'email', token_hash })` → oturum.

Fonksiyon ortamı: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (Supabase'in kendisi verir), `STEAM_API_KEY`, `ALLOWED_REDIRECT_ORIGINS` (virgülle ayrık; şimdilik boş). Senkron fonksiyonları kullanıcıyı `Authorization` başlığından `admin.auth.getUser(token)` ile bulur, `steam_id`'yi `profiles`'tan okur. `config.toml`: `[functions.steam-login] verify_jwt = false` ve `[functions.steam-callback] verify_jwt = false`.

- [ ] **Step 1:** Dosyaları yaz; `npx tsc --noEmit` → hata yok.
- [ ] **Step 2:** Gizli değerleri sunucuya ver (değerler `.env`'den okunur, ekrana yazılmaz): `npx supabase secrets set --env-file .env` yerine yalnızca `STEAM_API_KEY` ve `ALLOWED_REDIRECT_ORIGINS` içeren geçici bir dosya kullan, sonra o dosyayı sil.
- [ ] **Step 3:** `npx supabase functions deploy steam-login steam-callback sync-library sync-games --use-api` → dört fonksiyon "Deployed".
- [ ] **Step 4:** Duman testi: `curl -s -o /dev/null -w "%{http_code}" "$SUPABASE_URL/functions/v1/steam-login?next=https://evil.com"` → `400`; `...?next=http://127.0.0.1:5555/callback` → `302` ve `Location` başlığı `https://steamcommunity.com/openid/login?` ile başlar.
- [ ] **Step 5: Commit + push** — `git add supabase && git commit -m "Steam girişi ve senkron fonksiyonları" && git push`

---

### Task 7: Uçtan uca deneme betiği (kullanıcının gerçek hesabıyla)

**Files:**
- Create: `scripts/dev-login.ts`
- Modify: `package.json` (`"dev:login": "node scripts/dev-login.ts"` — Node 26 TypeScript'i doğrudan çalıştırır)

**Interfaces:**
- Consumes: Task 6 HTTP uçları; Task 1 `levelFor`.
- Produces: ileride Tauri uygulamasının kopyalayacağı loopback giriş akışı.

Akış: `127.0.0.1` üzerinde rastgele portta HTTP sunucu aç; tarayıcıyı `${SUPABASE_URL}/functions/v1/steam-login?next=http://127.0.0.1:<port>/callback` ile aç (Windows: `start ""`); `/callback` sayfası tokenları `#` parçasından okuyup `POST /token` ile betiğe yollayan küçük bir HTML döner ("Giriş tamam, bu sekmeyi kapatabilirsin."); betik `sync-library`'yi, sonra `remaining === 0` olana kadar `sync-games`'i çağırır (her çağrıda `İşlenen oyun: X / kalan: Y`; `rateLimited` ise 60 sn bekle); sonunda servis anahtarı olmadan, kullanıcının kendi tokenıyla `profiles` satırını okuyup yazdırır: ad, toplam puan, `levelFor` ile seviye ve ilerleme, başarım ve platin sayısı. `409 GAME_DETAILS_PRIVATE` gelirse Türkçe açıklamayla çıkar: "Steam profilinde Oyun ayrıntıları herkese açık olmalı: Profil → Profili düzenle → Gizlilik ayarları."

- [ ] **Step 1:** Betiği yaz.
- [ ] **Step 2:** Kullanıcıyla birlikte `npm run dev:login` → Steam sayfası açılır, kullanıcı onaylar, aktarım ilerler, sonunda seviye/puan yazdırılır.
- [ ] **Step 3:** Supabase panelinde veya SQL ile kontrol: `select count(*) from user_achievements` sıfırdan büyük; bilinen bir platinli oyun `is_platinum = true`. Betiği ikinci kez çalıştır → toplam puan değişmez (tekrar puan yazılmadı).
- [ ] **Step 4: Commit + push** — `git add scripts package.json && git commit -m "Uçtan uca giriş ve aktarım betiği" && git push`

---

### Task 8: Algılama denemesi (spike, atılabilir kod)

Amaç spec 5.2'deki varsayımı doğrulamak: Steam başarım açılınca yerel dosyayı anında güncelliyor mu ve hangi başarımın açıldığı oradan okunabiliyor mu? Test yazılmaz; çıktı bir bulgu notudur.

**Files:**
- Create: `spikes/steam-detect/watch.mjs`
- Create: `docs/superpowers/spikes/2026-12-steam-detect.md`

- [ ] **Step 1:** `watch.mjs`: Steam klasörünü `reg query HKCU\Software\Valve\Steam /v SteamPath` ile bul; `<SteamPath>/appcache/stats/` klasörünü `fs.watch` ile izle; her değişiklikte zaman damgası (ms), dosya adı, boyut ve `reg query HKCU\Software\Valve\Steam /v RunningAppID` değerini yazdır. Değişen `UserGameStats_<accountid>_<appid>.bin` dosyasını Valve ikili KeyValues olarak çöz (tip baytları: `0x00` iç içe, `0x01` dize, `0x02` int32, `0x03` float32, `0x07` uint64, `0x08` bitiş) ve bir önceki hâliyle farkını yazdır; aynı klasördeki `UserGameStatsSchema_<appid>.bin` ile bit → başarım adı eşlemesini dene.
- [ ] **Step 2:** Kullanıcı betiği çalıştırırken kolay açılan bir başarımı olan bir oyunda bir başarım açar; Steam bildiriminin çıktığı an ile betiğin satırı arasındaki süre not edilir. Pencereli/kenarlıksız modda ve mümkünse gerçek tam ekranda denenir.
- [ ] **Step 3:** Bulgu notu: dosya ne kadar sürede değişti, başarım adı çözülebildi mi, oyun kapanmadan mı yazıldı, `RunningAppID` güvenilir mi, ve sonuç: **yerel algılama** mı yoksa yedek yol (oyun açıkken 30–60 sn'de bir Web API) mı. Faz 2 planı bu nota göre yazılır.
- [ ] **Step 4: Commit + push** — `git add spikes docs/superpowers/spikes && git commit -m "Steam yerel algılama denemesi ve bulgular" && git push`
