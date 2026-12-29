// Faz 2b veritabanı eklemeleri: profil kişiselleştirme, medya kovası, başarım geçmişi. .env doluysa çalışır.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { readFileSync, existsSync } from 'node:fs';

function loadEnv(): Record<string, string> {
  if (!existsSync('.env')) return {};
  return Object.fromEntries(readFileSync('.env', 'utf8').split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
}

const env = loadEnv();
const ready = Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.SUPABASE_SERVICE_ROLE_KEY);
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const MEDIA = 'https://fqxtrauisuevupydnbjv.supabase.co/storage/v1/object/public/profile-media/';
// 1×1 saydam PNG.
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='), (c) => c.charCodeAt(0));

describe.skipIf(!ready)('faz2b database additions', () => {
  let admin: SupabaseClient;
  let me: SupabaseClient;
  let myId: string;
  let otherId: string;
  const tag = Math.random().toString(36).slice(2, 10);
  const gameId = `steam:f2b${tag}`;

  beforeAll(async () => {
    admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, opts);
    const must = (r: { error: unknown }) => { if (r.error) throw r.error; };
    const pw = `pw-${tag}-${Math.random().toString(36)}`;
    const a = await admin.auth.admin.createUser({ email: `f2b-me-${tag}@steam.invalid`, password: pw, email_confirm: true });
    const b = await admin.auth.admin.createUser({ email: `f2b-other-${tag}@steam.invalid`, email_confirm: true });
    if (a.error || b.error) throw a.error ?? b.error;
    myId = a.data.user.id;
    otherId = b.data.user.id;
    must(await admin.from('profiles').insert([
      { id: myId, steam_id: `bme${tag}`, persona_name: 'Me' },
      { id: otherId, steam_id: `bot${tag}`, persona_name: 'Other' },
    ]));
    must(await admin.from('games').insert({ id: gameId, external_id: `f2b${tag}`, name: 'F2B Game' }));
    must(await admin.from('achievements').insert([
      { game_id: gameId, api_name: 'A', name: 'A' },
      { game_id: gameId, api_name: 'B', name: 'B' },
      { game_id: gameId, api_name: 'C', name: 'C' },
    ]));
    must(await admin.from('user_games').insert({ user_id: myId, game_id: gameId, is_platinum: true, platinum_at: '2026-12-31T22:40:00Z', platinum_points: 400 }));
    must(await admin.from('user_achievements').insert([
      { user_id: myId, game_id: gameId, api_name: 'A', unlocked_at: '2026-12-31T22:30:00Z', tier: 'gold', points: 100, formula_version: 1 },
      { user_id: myId, game_id: gameId, api_name: 'B', unlocked_at: '2026-06-10T10:00:00Z', tier: 'bronze', points: 15, formula_version: 1 },
      { user_id: myId, game_id: gameId, api_name: 'C', unlocked_at: '2026-06-11T10:00:00Z', tier: 'silver', points: 40, formula_version: 1 },
    ]));
    me = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, opts);
    const s = await me.auth.signInWithPassword({ email: `f2b-me-${tag}@steam.invalid`, password: pw });
    if (s.error) throw s.error;
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    await admin.storage.from('profile-media').remove([`${myId}/cover.webp`, `${myId}/avatar.webp`, `${myId}/big.png`, `${myId}/a.gif`, `${myId}/extra-1.png`, `${myId}/sub/cover.webp`]);
    for (const id of [myId, otherId]) if (id) await admin.auth.admin.deleteUser(id);
    await admin.from('games').delete().eq('id', gameId);
  }, 60_000);

  const profile = async (id: string) => (await admin.from('profiles').select('*').eq('id', id).single()).data!;

  test('user can update own bio/showcase/show_in_leaderboard but not total_points', async () => {
    const r = await me.from('profiles').update({ bio: 'Merhaba', showcase: [{ game_id: gameId, api_name: 'A' }], show_in_leaderboard: false }).eq('id', myId);
    expect(r.error).toBeNull();
    const p = await profile(myId);
    expect(p.bio).toBe('Merhaba');
    expect(p.showcase).toEqual([{ game_id: gameId, api_name: 'A' }]);
    expect(p.show_in_leaderboard).toBe(false);
    const bad = await me.from('profiles').update({ total_points: 999999 }).eq('id', myId);
    expect(bad.error).not.toBeNull();
  });

  test("user cannot update another user's profile", async () => {
    await me.from('profiles').update({ bio: 'hack' }).eq('id', otherId);
    expect((await profile(otherId)).bio).toBeNull();
  });

  test('profile sections accept the known showcase types once each, nothing else', async () => {
    expect((await me.from('profiles').update({ sections: ['featured', 'rarest', 'platinums', 'recent'] }).eq('id', myId)).error).toBeNull();
    expect((await admin.from('profiles').select('sections').eq('id', myId).single()).data!.sections).toEqual(['featured', 'rarest', 'platinums', 'recent']);
    // v0.2.0 tanımadığı türde çöker: yeni türler bu listeye giremez.
    expect((await me.from('profiles').update({ sections: ['cards'] }).eq('id', myId)).error).not.toBeNull();
    expect((await me.from('profiles').update({ sections: ['hacked'] }).eq('id', myId)).error).not.toBeNull();
    expect((await me.from('profiles').update({ sections: ['recent', 'recent'] }).eq('id', myId)).error).not.toBeNull();
    expect((await me.from('profiles').update({ sections: [] }).eq('id', myId)).error).toBeNull();
  });

  test('bio over 160 chars is rejected', async () => {
    expect((await me.from('profiles').update({ bio: 'ğ'.repeat(161) }).eq('id', myId)).error).not.toBeNull();
    expect((await me.from('profiles').update({ bio: 'ğ'.repeat(160) }).eq('id', myId)).error).toBeNull();
  });

  test('showcase with 5 items is rejected', async () => {
    const five = ['A', 'B', 'C', 'A', 'B'].map((n) => ({ game_id: gameId, api_name: n }));
    expect((await me.from('profiles').update({ showcase: five }).eq('id', myId)).error).not.toBeNull();
  });

  test('showcase with an achievement the user has not unlocked raises SHOWCASE_INVALID', async () => {
    const r = await me.from('profiles').update({ showcase: [{ game_id: gameId, api_name: 'NOPE' }] }).eq('id', myId);
    expect(r.error?.message).toContain('SHOWCASE_INVALID');
    const r2 = await me.from('profiles').update({ showcase: [{ x: 1 }] }).eq('id', myId);
    expect(r2.error?.message).toContain('SHOWCASE_INVALID');
  });

  test('cover_url outside own media folder is rejected', async () => {
    expect((await me.from('profiles').update({ cover_url: 'https://evil.example/x.jpg' }).eq('id', myId)).error).not.toBeNull();
    expect((await me.from('profiles').update({ avatar_custom_url: `${MEDIA}${otherId}/avatar.webp` }).eq('id', myId)).error).not.toBeNull();
    expect((await me.from('profiles').update({ cover_url: `${MEDIA}${myId}/cover.webp?v=1` }).eq('id', myId)).error).toBeNull();
  });

  test("user can upload to own folder, not to another user's folder", async () => {
    const own = await me.storage.from('profile-media').upload(`${myId}/cover.webp`, PNG, { contentType: 'image/png', upsert: true });
    expect(own.error).toBeNull();
    const other = await me.storage.from('profile-media').upload(`${otherId}/cover.webp`, PNG, { contentType: 'image/png', upsert: true });
    expect(other.error).not.toBeNull();
  });

  test('an account without a Steam profile cannot upload', async () => {
    const pw = `pw-np-${tag}-${Math.random().toString(36)}`;
    const u = await admin.auth.admin.createUser({ email: `f2b-np-${tag}@steam.invalid`, password: pw, email_confirm: true });
    if (u.error) throw u.error;
    const id = u.data.user.id;
    try {
      const c = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, opts);
      const s = await c.auth.signInWithPassword({ email: `f2b-np-${tag}@steam.invalid`, password: pw });
      if (s.error) throw s.error;
      const r = await c.storage.from('profile-media').upload(`${id}/cover.webp`, PNG, { contentType: 'image/png', upsert: true });
      expect(r.error).not.toBeNull();
    } finally {
      await admin.storage.from('profile-media').remove([`${id}/cover.webp`]);
      await admin.auth.admin.deleteUser(id);
    }
  });

  test('only cover.webp and avatar.webp may be stored in the own folder', async () => {
    const r = await me.storage.from('profile-media').upload(`${myId}/extra-1.png`, PNG, { contentType: 'image/png', upsert: true });
    expect(r.error).not.toBeNull();
    const nested = await me.storage.from('profile-media').upload(`${myId}/sub/cover.webp`, PNG, { contentType: 'image/png', upsert: true });
    expect(nested.error).not.toBeNull();
    const ok = await me.storage.from('profile-media').upload(`${myId}/avatar.webp`, PNG, { contentType: 'image/png', upsert: true });
    expect(ok.error).toBeNull();
  });

  test('a 6 MB file is rejected', async () => {
    const big = new Uint8Array(6 * 1024 * 1024);
    const r = await me.storage.from('profile-media').upload(`${myId}/big.png`, big, { contentType: 'image/png', upsert: true });
    expect(r.error).not.toBeNull();
  }, 60_000);

  test('image/gif is rejected', async () => {
    const r = await me.storage.from('profile-media').upload(`${myId}/a.gif`, PNG, { contentType: 'image/gif', upsert: true });
    expect(r.error).not.toBeNull();
  });

  test('profile_timeline groups by month in the given time zone', async () => {
    const ist = await me.rpc('profile_timeline', { p_user: myId, p_tz: 'Europe/Istanbul' });
    expect(ist.error).toBeNull();
    expect(ist.data).toEqual(expect.arrayContaining([
      { year: 2027, month: 1, unlocks: 1, platinums: 1 },
      { year: 2026, month: 6, unlocks: 2, platinums: 0 },
    ]));
    expect(ist.data).toHaveLength(2);
    const utc = await me.rpc('profile_timeline', { p_user: myId, p_tz: 'UTC' });
    expect(utc.data).toEqual(expect.arrayContaining([{ year: 2026, month: 12, unlocks: 1, platinums: 1 }]));
  });

  test('profile_tiers counts tiers', async () => {
    const r = await me.rpc('profile_tiers', { p_user: myId });
    expect(r.error).toBeNull();
    expect(r.data).toEqual([{ bronze: 1, silver: 1, gold: 1 }]);
  });
});
