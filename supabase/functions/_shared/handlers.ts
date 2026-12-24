// Edge Function HTTP işleyicileri. Ortam değerleri ve fetch dışarıdan gelir; Deno'ya özgü kod yalnızca index.ts dosyalarında.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { buildSteamLoginUrl, OpenIdError, verifySteamAssertion } from './openid.ts';
import { isAllowedNext, withSessionFragment } from './redirects.ts';
import { createSupabaseRepo } from './repo-supabase.ts';
import type { Repo } from './repo.ts';
import { createSessionForSteamUser } from './session.ts';
import { createSteamApi, SteamApiError } from './steam-api.ts';
import { syncGamesBatch, syncLibrary } from './sync.ts';
import { fillGameMeta } from './game-meta.ts';
import { recordUnlocks, registerLocalGames, UnlockError, MAX_LOCAL_GAMES } from './unlocks.ts';

export interface FnConfig {
  supabaseUrl: string;
  anonKey: string;
  serviceKey: string;
  steamApiKey: string;
  allowedOrigins: string[];
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const callbackUrl = (cfg: FnConfig) => `${cfg.supabaseUrl}/functions/v1/steam-callback`;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const text = (status: number, body: string) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
const redirect = (location: string) => new Response(null, { status: 302, headers: { Location: location } });

/** GET /steam-login?next=... → Steam giriş sayfasına yönlendirir. */
export function handleSteamLogin(req: Request, cfg: FnConfig): Response {
  const next = new URL(req.url).searchParams.get('next') ?? '';
  if (!isAllowedNext(next, cfg.allowedOrigins)) return text(400, 'Geçersiz dönüş adresi.');
  const returnTo = `${callbackUrl(cfg)}?${new URLSearchParams({ next })}`;
  return redirect(buildSteamLoginUrl(returnTo, cfg.supabaseUrl));
}

/** GET /steam-callback → Steam'i doğrular, profili yazar, oturumu # ile next'e taşır. */
export async function handleSteamCallback(req: Request, cfg: FnConfig, fetchFn: typeof fetch): Promise<Response> {
  const params = new URL(req.url).searchParams;
  if (params.getAll('next').length !== 1) return text(400, 'Geçersiz dönüş adresi.');
  const next = params.get('next') ?? '';
  if (!isAllowedNext(next, cfg.allowedOrigins)) return text(400, 'Geçersiz dönüş adresi.');

  const fail = (code: string) => {
    const u = new URL(next);
    u.hash = new URLSearchParams({ error: code }).toString();
    return redirect(u.toString());
  };

  try {
    // Dış next, Steam'in imzaladığı return_to içindeki next ile aynı olmalı (başka bir adrese yönlendirilmesin).
    let signedNext: string | null = null;
    try { signedNext = new URL(params.get('openid.return_to') ?? '').searchParams.get('next'); } catch { /* aşağıda reddedilir */ }
    if (signedNext !== next) throw new OpenIdError('BAD_RETURN_TO', 'next does not match the signed return_to');

    const steamId = await verifySteamAssertion(params, callbackUrl(cfg), fetchFn);
    const admin = createClient(cfg.supabaseUrl, cfg.serviceKey, noSession);
    const anon = createClient(cfg.supabaseUrl, cfg.anonKey, noSession);
    if (!(await claimNonce(admin, params.get('openid.response_nonce') ?? ''))) {
      throw new OpenIdError('REPLAY', 'Assertion was already used');
    }
    const steam = createSteamApi({ apiKey: cfg.steamApiKey, fetch: fetchFn });

    const summary = await steam.getPlayerSummary(steamId);
    const session = await createSessionForSteamUser(admin, anon, steamId);
    const up = await admin.from('profiles').upsert({
      id: session.userId, steam_id: steamId, persona_name: summary.personaName, avatar_url: summary.avatarUrl,
    }, { onConflict: 'id' });
    if (up.error) throw new Error(`upsert profile: ${up.error.message}`);

    return redirect(withSessionFragment(next, session));
  } catch (e) {
    if (e instanceof OpenIdError) return fail(e.code);
    console.error('steam-callback', e);
    return fail('SERVER');
  }
}

/** Steam yanıtını tek kullanımlık yapar: nonce ilk kez görülüyorsa true, daha önce kullanıldıysa false. */
export async function claimNonce(admin: SupabaseClient, nonce: string): Promise<boolean> {
  const r = await admin.from('used_openid_nonces').insert({ nonce });
  if (!r.error) return true;
  if (r.error.code === '23505') return false; // unique violation: tekrar kullanım
  throw new Error(`claim nonce: ${r.error.message}`);
}

/** Authorization başlığındaki oturumdan kullanıcıyı ve SteamID'sini bulur. */
async function currentUser(req: Request, admin: SupabaseClient): Promise<{ userId: string; steamId: string } | Response> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json(401, { error: 'NO_SESSION' });
  const u = await admin.auth.getUser(token);
  if (u.error || !u.data.user) return json(401, { error: 'NO_SESSION' });
  const p = await admin.from('profiles').select('steam_id').eq('id', u.data.user.id).maybeSingle();
  if (p.error || !p.data) return json(404, { error: 'NO_PROFILE' });
  return { userId: u.data.user.id, steamId: p.data.steam_id as string };
}

function steamErrorResponse(e: unknown): Response {
  if (e instanceof SteamApiError && e.code === 'GAME_DETAILS_PRIVATE') return json(409, { error: 'GAME_DETAILS_PRIVATE' });
  if (e instanceof SteamApiError && e.code === 'RATE_LIMITED') return json(429, { error: 'RATE_LIMITED' });
  console.error('sync', e);
  return json(502, { error: 'UPSTREAM' });
}

/** POST /sync-library → { pending } */
export async function handleSyncLibrary(req: Request, cfg: FnConfig, fetchFn: typeof fetch): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'METHOD' });
  const admin = createClient(cfg.supabaseUrl, cfg.serviceKey, noSession);
  const who = await currentUser(req, admin);
  if (who instanceof Response) return who;
  try {
    const repo = createSupabaseRepo(admin);
    const limited = await rateGate(repo, who.userId, RATE.syncLibrary);
    if (limited) return limited;
    const steam = createSteamApi({ apiKey: cfg.steamApiKey, fetch: fetchFn });
    const result = await syncLibrary({ steam, repo }, who.userId, who.steamId);
    // Yetişkin içerik bayrağı: küçük bir parti; hatası kütüphane senkronunu asla bozmaz.
    await fillGameMeta({ steam, repo }, who.userId).catch(() => 0);
    return json(200, result);
  } catch (e) {
    return steamErrorResponse(e);
  }
}

/** POST /sync-games → { processed, remaining, rateLimited } */
export async function handleSyncGames(req: Request, cfg: FnConfig, fetchFn: typeof fetch): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'METHOD' });
  const admin = createClient(cfg.supabaseUrl, cfg.serviceKey, noSession);
  const who = await currentUser(req, admin);
  if (who instanceof Response) return who;
  try {
    const repo = createSupabaseRepo(admin);
    const limited = await rateGate(repo, who.userId, RATE.syncGames);
    if (limited) return limited;
    const steam = createSteamApi({ apiKey: cfg.steamApiKey, fetch: fetchFn });
    const deps = { steam, repo, now: () => new Date() };
    return json(200, await syncGamesBatch(deps, who.userId, who.steamId));
  } catch (e) {
    return steamErrorResponse(e);
  }
}

const isAppId = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) < 2 ** 31;
const MAX_API_NAMES = 200;
/** Kullanıcı başına istek sınırları (Steam anahtarının günlük kotasını tek bir kullanıcının tüketmesine karşı). */
export const RATE = {
  recordUnlock: { bucket: 'record-unlock', limit: 120, windowSecs: 600 },
  registerLocalGames: { bucket: 'register-local-games', limit: 20, windowSecs: 3600 },
  /** Yerel oyun kaydında Steam'e sorulan her oyun bir hak harcar. */
  localGameCheck: { bucket: 'local-game-check', limit: 100, windowSecs: 3600 },
  syncLibrary: { bucket: 'sync-library', limit: 12, windowSecs: 3600 },
  /** İlk aktarım 10'arlı partilerle yürür: 2.000 oyunluk kütüphane de bir saatte biter. */
  syncGames: { bucket: 'sync-games', limit: 240, windowSecs: 3600 },
} as const;

type RateRule = { bucket: string; limit: number; windowSecs: number };

/** Kova boşsa 429 yanıtı, değilse null. */
export async function rateGate(repo: Pick<Repo, 'takeRateToken'>, userId: string, rule: RateRule): Promise<Response | null> {
  return (await repo.takeRateToken(userId, rule.bucket, rule.limit, rule.windowSecs)) ? null : json(429, { error: 'RATE_LIMITED' });
}

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const b = await req.json();
    return b && typeof b === 'object' && !Array.isArray(b) ? b as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** POST /record-unlock {app_id, api_names} → kayıt sonucu */
export async function handleRecordUnlock(req: Request, cfg: FnConfig, fetchFn: typeof fetch): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'METHOD' });
  const body = await readJson(req);
  const names = body?.api_names;
  if (!body || !isAppId(body.app_id) || !Array.isArray(names) || names.length === 0 || names.length > MAX_API_NAMES
    || !names.every((n) => typeof n === 'string' && n.length > 0 && n.length <= 200)) {
    return json(400, { error: 'BAD_REQUEST' });
  }
  const admin = createClient(cfg.supabaseUrl, cfg.serviceKey, noSession);
  const who = await currentUser(req, admin);
  if (who instanceof Response) return who;
  const repo = createSupabaseRepo(admin);
  const limited = await rateGate(repo, who.userId, RATE.recordUnlock);
  if (limited) return limited;
  try {
    const steam = createSteamApi({ apiKey: cfg.steamApiKey, fetch: fetchFn });
    const deps = { steam, repo, now: () => new Date() };
    return json(200, await recordUnlocks(deps, who.userId, who.steamId, body.app_id, [...new Set(names as string[])]));
  } catch (e) {
    if (e instanceof UnlockError) return json(409, { error: e.code });
    return steamErrorResponse(e);
  }
}

/** POST /register-local-games {app_ids} → { added, skipped } */
export async function handleRegisterLocalGames(req: Request, cfg: FnConfig, fetchFn: typeof fetch): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'METHOD' });
  const body = await readJson(req);
  const ids = body?.app_ids;
  if (!body || !Array.isArray(ids) || ids.length > MAX_LOCAL_GAMES || !ids.every(isAppId)) {
    return json(400, { error: 'BAD_REQUEST' });
  }
  const admin = createClient(cfg.supabaseUrl, cfg.serviceKey, noSession);
  const who = await currentUser(req, admin);
  if (who instanceof Response) return who;
  const repo = createSupabaseRepo(admin);
  const limited = await rateGate(repo, who.userId, RATE.registerLocalGames);
  if (limited) return limited;
  const c = RATE.localGameCheck;
  const allowCheck = () => repo.takeRateToken(who.userId, c.bucket, c.limit, c.windowSecs);
  try {
    const steam = createSteamApi({ apiKey: cfg.steamApiKey, fetch: fetchFn });
    const deps = { steam, repo, now: () => new Date() };
    return json(200, await registerLocalGames(deps, who.userId, who.steamId, ids as number[], allowCheck));
  } catch (e) {
    return steamErrorResponse(e);
  }
}
