import type { GameRow } from "../api";
import { MIN_YEAR } from "./timeline";

/** Geçmiş yıllarda bugün alınan platinler, en eskisi önce. Gizlenen oyunlar gelmez. */
export function platinumsOnThisDay(rows: GameRow[], now: Date): { game: GameRow; years: number }[] {
  return rows.flatMap((game) => {
    if (!game.isPlatinum || !game.platinumAt || game.hidden) return [];
    const d = new Date(game.platinumAt);
    const years = now.getFullYear() - d.getFullYear();
    return years > 0 && d.getFullYear() >= MIN_YEAR && d.getMonth() === now.getMonth() && d.getDate() === now.getDate() ? [{ game, years }] : [];
  }).sort((a, b) => b.years - a.years);
}
