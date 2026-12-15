// Doğrulanmış bir SteamID için Supabase oturumu açar. Kullanıcıya hiçbir e-posta gönderilmez:
// e-posta yalnızca Supabase Auth'un iç kimliğidir (.invalid alan adı hiçbir yere ulaşmaz).
//
// Güvenlik: e-posta tahmin edilemez (rastgele ek) ve kullanıcı app_metadata.steam_id ile SteamID'ye bağlanır.
// app_metadata'yı yalnızca servis rolü yazabilir; bu yüzden biri önceden "<steamid>@..." adresiyle hesap açsa bile
// o hesap asla kullanılmaz.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

const newEmailFor = (steamId: string) => `${steamId}.${crypto.randomUUID()}@steam.invalid`;

interface AuthUser { id: string; email?: string; app_metadata?: Record<string, unknown> }

async function findOrCreateUser(admin: SupabaseClient, steamId: string): Promise<AuthUser> {
  const profile = await admin.from('profiles').select('id').eq('steam_id', steamId).maybeSingle();
  if (profile.error) throw new Error(`find profile: ${profile.error.message}`);

  if (profile.data) {
    const got = await admin.auth.admin.getUserById(profile.data.id as string);
    if (got.error || !got.data.user) throw new Error(`get user: ${got.error?.message ?? 'missing'}`);
    return got.data.user as AuthUser;
  }

  const created = await admin.auth.admin.createUser({
    email: newEmailFor(steamId),
    email_confirm: true,
    app_metadata: { steam_id: steamId },
  });
  if (created.error || !created.data.user) throw new Error(`create user: ${created.error?.message ?? 'no user'}`);
  return created.data.user as AuthUser;
}

export async function createSessionForSteamUser(
  admin: SupabaseClient,
  anon: SupabaseClient,
  steamId: string,
): Promise<{ userId: string; accessToken: string; refreshToken: string; expiresAt: number }> {
  const user = await findOrCreateUser(admin, steamId);
  if (user.app_metadata?.steam_id !== steamId || !user.email) {
    throw new Error('auth user is not bound to this steam_id');
  }

  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email: user.email });
  if (link.error || !link.data.properties?.hashed_token || link.data.user?.id !== user.id) {
    throw new Error(`generate link: ${link.error?.message ?? 'unexpected user'}`);
  }

  const verified = await anon.auth.verifyOtp({ type: 'email', token_hash: link.data.properties.hashed_token });
  const s = verified.data.session;
  if (verified.error || !s) throw new Error(`verify otp: ${verified.error?.message ?? 'no session'}`);

  return { userId: user.id, accessToken: s.access_token, refreshToken: s.refresh_token, expiresAt: s.expires_at ?? 0 };
}
