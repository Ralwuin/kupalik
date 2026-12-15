import { createSessionForSteamUser } from './session.ts';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

interface FakeUser { id: string; email: string; app_metadata: Record<string, unknown> }

/** Minimal fake of the admin/anon clients session.ts uses. */
function fakes(opts: { users?: FakeUser[]; profiles?: { id: string; steam_id: string }[] }) {
  const users = [...(opts.users ?? [])];
  const profiles = opts.profiles ?? [];
  const created: FakeUser[] = [];
  const admin = {
    from: (_t: string) => ({
      select: () => ({
        eq: (_c: string, v: string) => ({
          maybeSingle: async () => ({ data: profiles.find((p) => p.steam_id === v) ?? null, error: null }),
        }),
      }),
    }),
    auth: {
      admin: {
        getUserById: async (id: string) => {
          const user = users.find((u) => u.id === id);
          return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: 'not found' } };
        },
        createUser: async (a: { email: string; app_metadata?: Record<string, unknown> }) => {
          if (users.some((u) => u.email === a.email)) return { data: { user: null }, error: { message: 'already registered' } };
          const user = { id: `u${users.length + 1}`, email: a.email, app_metadata: a.app_metadata ?? {} };
          users.push(user);
          created.push(user);
          return { data: { user }, error: null };
        },
        generateLink: async (a: { email: string }) => {
          const user = users.find((u) => u.email === a.email);
          return { data: { user, properties: { hashed_token: `h-${user?.id}` } }, error: null };
        },
      },
    },
  } as unknown as SupabaseClient;
  const anon = {
    auth: {
      verifyOtp: async (a: { token_hash: string }) => ({
        data: { session: { access_token: `at-${a.token_hash}`, refresh_token: 'rt', expires_at: 1 } }, error: null,
      }),
    },
  } as unknown as SupabaseClient;
  return { admin, anon, users, created };
}

const SID = '76561198000000000';

test('new Steam user gets an unguessable email bound to the SteamID in app_metadata', async () => {
  const f = fakes({});
  const s = await createSessionForSteamUser(f.admin, f.anon, SID);
  expect(f.created).toHaveLength(1);
  expect(f.created[0].app_metadata).toEqual({ steam_id: SID });
  expect(f.created[0].email).not.toBe(`${SID}@steam.invalid`);
  expect(f.created[0].email).toContain(SID);
  expect(s.userId).toBe(f.created[0].id);
});

test('a pre-registered squatter account with the old guessable email is never used', async () => {
  const squatter = { id: 'attacker', email: `${SID}@steam.invalid`, app_metadata: {} };
  const f = fakes({ users: [squatter] });
  const s = await createSessionForSteamUser(f.admin, f.anon, SID);
  expect(s.userId).not.toBe('attacker');
  expect(s.accessToken).not.toContain('attacker');
});

test('returning user is found through the profile and must carry the same steam_id', async () => {
  const me = { id: 'me', email: `${SID}.abc@steam.invalid`, app_metadata: { steam_id: SID } };
  const f = fakes({ users: [me], profiles: [{ id: 'me', steam_id: SID }] });
  const s = await createSessionForSteamUser(f.admin, f.anon, SID);
  expect(s.userId).toBe('me');
  expect(f.created).toHaveLength(0);
});

test('refuses when the profile points to an auth user bound to another SteamID', async () => {
  const other = { id: 'x', email: 'x@steam.invalid', app_metadata: { steam_id: '76561198000000001' } };
  const f = fakes({ users: [other], profiles: [{ id: 'x', steam_id: SID }] });
  await expect(createSessionForSteamUser(f.admin, f.anon, SID)).rejects.toThrow(/steam_id/);
});
