// Deno'ya özgü: ortam değişkenlerinden fonksiyon ayarlarını okur. (Node tür denetiminin dışında.)
import type { FnConfig } from './handlers.ts';

declare const Deno: { env: { get(name: string): string | undefined } };

function need(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

export function configFromEnv(): FnConfig {
  return {
    supabaseUrl: need('SUPABASE_URL'),
    anonKey: need('SUPABASE_ANON_KEY'),
    serviceKey: need('SUPABASE_SERVICE_ROLE_KEY'),
    steamApiKey: need('STEAM_API_KEY'),
    allowedOrigins: (Deno.env.get('ALLOWED_REDIRECT_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  };
}
