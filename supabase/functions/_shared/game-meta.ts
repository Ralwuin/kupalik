// Oyun bilgisi tamamlama: Steam mağazasındaki içerik etiketlerinden "yetişkin içerik" bayrağı.
// Kapak görseli yetişkin oyunlarda "18+" kutusuyla değiştirilir (ana tasarım bölüm 9).

import type { Repo } from './repo.ts';
import { SteamApiError } from './steam-api.ts';
import type { SteamApi } from './steam-api.ts';

export const META_BATCH = 20;
/** Kütüphane senkronunu bekletmemek için bu adıma ayrılan en uzun süre. */
export const META_BUDGET_MS = 5000;

/** Steam içerik etiketleri: 3 veya 4 varsa ya da 1 olup 2 (şiddet) yoksa yetişkin. */
export function isAdult(ids: number[]): boolean {
  return ids.includes(3) || ids.includes(4) || (ids.includes(1) && !ids.includes(2));
}

/** Kullanıcının bayrağı bilinmeyen oyunlarından en fazla `limit` tanesini doldurur; doldurulan sayıyı döner. */
export async function fillGameMeta(
  deps: { steam: SteamApi; repo: Repo },
  userId: string,
  limit: number = META_BATCH,
  budgetMs: number = META_BUDGET_MS,
): Promise<number> {
  const stopAt = Date.now() + budgetMs;
  const todo = await deps.repo.gamesMissingAdult(userId, limit);
  let done = 0;
  for (const g of todo) {
    if (Date.now() >= stopAt) break;
    try {
      const d = await deps.steam.getAppDetails(g.appId);
      // Mağazada olmayan oyun: adı korunur; tekrar sorulmasın diye yetişkin değil sayılır.
      await deps.repo.setGameMeta(g.gameId, d
        ? { adult: isAdult(d.descriptors), ...(d.name ? { name: d.name } : {}), headerUrl: d.headerUrl }
        : { adult: false });
      done++;
    } catch (e) {
      if (e instanceof SteamApiError && e.code === 'RATE_LIMITED') break;
      // Diğer hatalar: bu oyun sonraki seferde yeniden denenir.
    }
  }
  return done;
}
