import { handleSteamLogin, handleSteamCallback, rateGate, RATE, type FnConfig } from './handlers.ts';
import { FakeRepo } from './testing/fake-repo.ts';

const cfg: FnConfig = {
  supabaseUrl: 'https://ref.supabase.co', anonKey: 'anon', serviceKey: 'service', steamApiKey: 'steam', allowedOrigins: [],
};
const neverFetch = (() => { throw new Error('no network in this test'); }) as unknown as typeof fetch;

test('steam-login rejects a foreign next with 400', () => {
  const res = handleSteamLogin(new Request('https://x/steam-login?next=https://evil.com'), cfg);
  expect(res.status).toBe(400);
});

test('steam-login redirects a loopback next to Steam with our callback as return_to', () => {
  const res = handleSteamLogin(new Request('https://x/steam-login?next=http://127.0.0.1:5555/callback'), cfg);
  expect(res.status).toBe(302);
  const loc = new URL(res.headers.get('Location')!);
  expect(loc.origin + loc.pathname).toBe('https://steamcommunity.com/openid/login');
  const returnTo = new URL(loc.searchParams.get('openid.return_to')!);
  expect(returnTo.origin + returnTo.pathname).toBe('https://ref.supabase.co/functions/v1/steam-callback');
  expect(returnTo.searchParams.get('next')).toBe('http://127.0.0.1:5555/callback');
  expect(loc.searchParams.get('openid.realm')).toBe('https://ref.supabase.co');
});

test('steam-callback with a forged assertion sends the error back in the fragment', async () => {
  const q = new URLSearchParams({
    next: 'http://127.0.0.1:5555/callback',
    'openid.op_endpoint': 'https://evil.example/openid/login',
    'openid.return_to': 'https://ref.supabase.co/functions/v1/steam-callback?next=http%3A%2F%2F127.0.0.1%3A5555%2Fcallback',
  });
  const res = await handleSteamCallback(new Request(`https://x/steam-callback?${q}`), cfg, neverFetch);
  expect(res.status).toBe(302);
  expect(res.headers.get('Location')).toBe('http://127.0.0.1:5555/callback#error=NOT_STEAM');
});

test('steam-callback rejects a foreign next before touching Steam', async () => {
  const res = await handleSteamCallback(new Request('https://x/steam-callback?next=https://evil.com'), cfg, neverFetch);
  expect(res.status).toBe(400);
});

test('steam-callback refuses when the outer next differs from the next inside the signed return_to', async () => {
  const q = new URLSearchParams({
    next: 'http://127.0.0.1:6666/callback',
    'openid.op_endpoint': 'https://steamcommunity.com/openid/login',
    'openid.return_to': 'https://ref.supabase.co/functions/v1/steam-callback?next=http%3A%2F%2F127.0.0.1%3A5555%2Fcallback',
  });
  const res = await handleSteamCallback(new Request(`https://x/steam-callback?${q}`), cfg, neverFetch);
  expect(res.headers.get('Location')).toBe('http://127.0.0.1:6666/callback#error=BAD_RETURN_TO');
});

test('steam-callback refuses a repeated next parameter', async () => {
  const q = new URLSearchParams([
    ['next', 'http://127.0.0.1:5555/callback'],
    ['next', 'http://127.0.0.1:6666/callback'],
    ['openid.return_to', 'https://ref.supabase.co/functions/v1/steam-callback?next=http%3A%2F%2F127.0.0.1%3A5555%2Fcallback'],
  ]);
  const res = await handleSteamCallback(new Request(`https://x/steam-callback?${q}`), cfg, neverFetch);
  expect(res.status).toBe(400);
});

test('record-unlock rejects a malformed body with 400 before touching anything', async () => {
  const { handleRecordUnlock } = await import('./handlers.ts');
  for (const body of ['nope', '{}', '{"app_id":"10","api_names":["A"]}', '{"app_id":10,"api_names":[]}', `{"app_id":10,"api_names":${JSON.stringify(Array(201).fill('A'))}}`]) {
    const res = await handleRecordUnlock(new Request('https://x/record-unlock', { method: 'POST', body }), cfg, neverFetch);
    expect(res.status).toBe(400);
  }
});

test('register-local-games rejects a malformed body with 400', async () => {
  const { handleRegisterLocalGames } = await import('./handlers.ts');
  for (const body of ['{}', '{"app_ids":"10"}', '{"app_ids":[1.5]}', '{"app_ids":[-3]}']) {
    const res = await handleRegisterLocalGames(new Request('https://x/register-local-games', { method: 'POST', body }), cfg, neverFetch);
    expect(res.status).toBe(400);
  }
});

test('sync-library and sync-games have per-user rate limits', () => {
  expect(RATE.syncLibrary.limit).toBeGreaterThan(0);
  expect(RATE.syncGames.limit).toBeGreaterThan(0);
  expect(RATE.localGameCheck.limit).toBeLessThan(RATE.registerLocalGames.limit * 300);
});

test('rateGate answers 429 when the bucket is empty and nothing when it is not', async () => {
  const repo = new FakeRepo();
  expect(await rateGate(repo, 'u', RATE.syncLibrary)).toBeNull();
  repo.rateAllowed = false;
  const r = await rateGate(repo, 'u', RATE.syncLibrary);
  expect(r!.status).toBe(429);
  expect(await r!.json()).toEqual({ error: 'RATE_LIMITED' });
});
