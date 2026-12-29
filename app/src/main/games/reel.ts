// "Zar at": hiç oynanmamış oyunlar arasından rastgele seçim.
import type { GameRow } from "../api";

/** Makaradaki kapak sayısı; sonuncusu çıkan oyundur. */
const REEL = 18;

export const neverPlayed = (rows: GameRow[]): GameRow[] => rows.filter((g) => !g.hidden && g.playtimeMinutes === 0 && !g.lastPlayed && g.unlocked === 0);

/** Önünden akan oyunlar ve sonunda çıkan. `last`: az önce çıkan oyun, üst üste iki kez gelmez. */
export function reel(pool: GameRow[], last: string | null, rnd: () => number = Math.random): GameRow[] {
  const pick = (not: string | null | undefined) => {
    const from = pool.length > 1 ? pool.filter((g) => g.gameId !== not) : pool;
    return from[Math.floor(rnd() * from.length)];
  };
  const out = [pick(last)];
  while (out.length < Math.min(REEL, pool.length > 1 ? REEL : 1)) out.unshift(pick(out[0].gameId));
  return out;
}
