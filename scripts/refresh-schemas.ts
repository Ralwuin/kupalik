// Bütün oyunların başarım listesini Steam'den yeniden alır (ad ve açıklamalar üç dilde, yüzdeler güncel).
// Yeni bir metin sütunu eklenince bir kez çalıştırılır: node scripts/refresh-schemas.ts   (yalnızca eksikler: aynı komut yeniden)

import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseRepo } from '../supabase/functions/_shared/repo-supabase.ts';
import { createSteamApi } from '../supabase/functions/_shared/steam-api.ts';
import { refreshSchema } from '../supabase/functions/_shared/sync.ts';

const env = Object.fromEntries(readFileSync('.env', 'utf8').split(/\r?\n/)
  .filter((l) => l && !l.startsWith('#') && l.includes('='))
  .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const deps = { repo: createSupabaseRepo(db as unknown as Parameters<typeof createSupabaseRepo>[0]), steam: createSteamApi({ apiKey: env.STEAM_API_KEY, fetch }) };

const todo: { id: string; external_id: string }[] = [];
for (;;) {
  const r = await db.from('games').select('id,external_id,achievements!inner(game_id)').eq('has_achievements', true)
    .is('achievements.name_en', null).limit(1, { referencedTable: 'achievements' }).order('id').range(todo.length, todo.length + 999);
  if (r.error) throw new Error(r.error.message);
  todo.push(...r.data);
  if (r.data.length < 1000) break;
}
console.log(`${todo.length} oyun`);
let done = 0;
let failed = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let g = todo.shift(); g; g = todo.shift()) {
    try {
      await refreshSchema(deps, g.id, Number(g.external_id), new Date());
    } catch (e) {
      failed++;
      console.log(`${g.id}: ${(e as Error).message}`);
    }
    if (++done % 100 === 0) console.log(done);
  }
}));
console.log(`bitti: ${done - failed} tamam, ${failed} olmadı`);
