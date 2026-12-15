// Doğrulanmış bir SteamID için Supabase oturumu açar. Kullanıcıya hiçbir e-posta gönderilmez:
// e-posta adresi yalnızca Supabase Auth'un iç kimliğidir (.invalid alan adı hiçbir yere ulaşmaz).

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const emailForSteamId = (steamId: string) => `${steamId}@steam.invalid`;

export async function createSessionForSteamUser(
  admin: SupabaseClient,
  anon: SupabaseClient,
  steamId: string,
): Promise<{ userId: string; accessToken: string; refreshToken: string; expiresAt: number }> {
  const email = emailForSteamId(steamId);

  const created = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (created.error && !/already|exists|registered/i.test(created.error.message)) {
    throw new Error(`create user: ${created.error.message}`);
  }

  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error || !link.data.properties?.hashed_token) {
    throw new Error(`generate link: ${link.error?.message ?? 'no token'}`);
  }

  const verified = await anon.auth.verifyOtp({ type: 'email', token_hash: link.data.properties.hashed_token });
  const s = verified.data.session;
  if (verified.error || !s) throw new Error(`verify otp: ${verified.error?.message ?? 'no session'}`);

  return { userId: link.data.user.id, accessToken: s.access_token, refreshToken: s.refresh_token, expiresAt: s.expires_at ?? 0 };
}
