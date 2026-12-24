// Oyun listesi sıralama/arama ve başarım filtreleri (saf işlevler).
import type { AchRow, GameRow } from "../api";

export type SortMode = "recent" | "completion" | "name";
export type AchFilter = "all" | "unlocked" | "locked" | "rarest";

const byName = (a: GameRow, b: GameRow) => a.name.localeCompare(b.name, "tr");
const ratio = (g: GameRow) => (g.total > 0 ? g.unlocked / g.total : -1);

/** Tamamlanma yüzdesi: %100 yalnızca bitmiş oyunda, %0 yalnızca hiç başlanmamış oyunda görünür. */
export function completionPct(unlocked: number, total: number): number {
  if (total <= 0 || unlocked <= 0) return 0;
  if (unlocked >= total) return 100;
  return Math.min(99, Math.max(1, Math.round((unlocked / total) * 100)));
}

export function sortGames(rows: GameRow[], mode: SortMode): GameRow[] {
  const out = [...rows];
  if (mode === "name") return out.sort(byName);
  if (mode === "completion") return out.sort((a, b) => ratio(b) - ratio(a) || byName(a, b));
  return out.sort((a, b) => {
    if (a.lastPlayed && b.lastPlayed) return b.lastPlayed.localeCompare(a.lastPlayed);
    if (a.lastPlayed) return -1;
    if (b.lastPlayed) return 1;
    return byName(a, b);
  });
}

/** Türkçe ve İngilizce adlarda büyük/küçük harf duyarsız: "IŞIK" ↔ "ışık", "INSIDE" ↔ "inside". */
export const fold = (s: string) => s.toLocaleLowerCase("tr").replace(/ı/g, "i");

export function searchGames(rows: GameRow[], q: string): GameRow[] {
  const n = fold(q.trim());
  return n ? rows.filter((g) => fold(g.name).includes(n)) : rows;
}

export function filterAchievements(list: AchRow[], f: AchFilter): AchRow[] {
  if (f === "unlocked") return list.filter((a) => a.unlockedAt);
  if (f === "locked") return list.filter((a) => !a.unlockedAt);
  if (f === "rarest") {
    return [...list].sort((a, b) => (a.percent ?? Infinity) - (b.percent ?? Infinity));
  }
  return list;
}
