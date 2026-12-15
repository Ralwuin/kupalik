// repo-supabase.ts'in gerçek veritabanına karşı davranışı. .env doluysa çalışır.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { readFileSync, existsSync } from 'node:fs';
import { createSupabaseRepo } from '../../supabase/functions/_shared/repo-supabase.ts';

function loadEnv(): Record<string, string> {
  if (!existsSync('.env')) return {};
  return Object.fromEntries(readFileSync('.env', 'utf8').split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
}

const env = loadEnv();
const ready = Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);

describe.skipIf(!ready)('supabase repo', () => {
  let admin: SupabaseClient;
  let userId: string;
  const tag = Math.random().toString(36).slice(2, 10);
  const gameId = `steam:big${tag}`;
  const N = 1200; // Supabase'in varsayılan 1000 satır sınırının üstünde

  beforeAll(async () => {
    admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `repo-test-${tag}@steam.invalid`, email_confirm: true });
    if (u.error) throw u.error;
    userId = u.data.user.id;
    const must = (r: { error: unknown }) => { if (r.error) throw r.error; };
    must(await admin.from('profiles').insert({ id: userId, steam_id: `repo${tag}`, persona_name: 'Repo Test' }));
    must(await admin.from('games').insert({ id: gameId, external_id: `big${tag}`, name: 'Big Game' }));
    const achs = Array.from({ length: N }, (_, i) => ({ game_id: gameId, api_name: `A${i}`, name: `A${i}`, global_percent: 50 }));
    must(await admin.from('achievements').insert(achs));
    must(await admin.from('user_games').insert({ user_id: userId, game_id: gameId }));
    const unlocks = achs.map((a) => ({ user_id: userId, game_id: gameId, api_name: a.api_name, unlocked_at: new Date().toISOString(), tier: 'bronze', points: 15, formula_version: 1 }));
    must(await admin.from('user_achievements').insert(unlocks));
  }, 60_000);

  afterAll(async () => {
    if (userId) await admin.auth.admin.deleteUser(userId);
    if (admin) await admin.from('games').delete().eq('id', gameId);
  }, 60_000);

  test('getPercents returns every achievement of a game with more than 1000', async () => {
    expect((await createSupabaseRepo(admin).getPercents(gameId)).size).toBe(N);
  });

  test('getUnlockedApiNames returns every unlock beyond 1000', async () => {
    expect((await createSupabaseRepo(admin).getUnlockedApiNames(userId, gameId)).size).toBe(N);
  });
});

describe.skipIf(!ready)('openid nonce claim', () => {
  test('a nonce can be claimed once; the second claim is refused', async () => {
    const { claimNonce } = await import('../../supabase/functions/_shared/handlers.ts');
    const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const nonce = `test-${Math.random().toString(36).slice(2)}`;
    expect(await claimNonce(admin, nonce)).toBe(true);
    expect(await claimNonce(admin, nonce)).toBe(false);
    await admin.from('used_openid_nonces').delete().eq('nonce', nonce);
  });
});
