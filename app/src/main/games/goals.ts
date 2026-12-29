// Hedef başarımlar: kullanıcının kendi işaretledikleri. Yalnızca bu bilgisayarda durur.
import type { AchRow } from "../api";

const KEY = "kupalik.hedefler";
type Goals = Record<string, string[]>;

function read(): Goals {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Goals) : {};
  } catch {
    return {};
  }
}

export function goalsOf(gameId: string): string[] {
  const list = read()[gameId];
  return Array.isArray(list) ? list.filter((x) => typeof x === "string") : [];
}

export function setGoal(gameId: string, apiName: string, on: boolean): string[] {
  const all = read();
  const list = goalsOf(gameId).filter((x) => x !== apiName);
  if (on) list.push(apiName);
  if (list.length) all[gameId] = list;
  else delete all[gameId];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Kaydedilemezse işaret kalıcı olmaz; ekran yine çalışır.
  }
  return list;
}

/** Açılmamış hedefler (işaretlenme sırasıyla) ve geri kalanlar. Açılan hedef yerine döner. */
export function splitGoals(list: AchRow[], goals: string[]): [AchRow[], AchRow[]] {
  const mine = goals.flatMap((g) => list.filter((a) => a.apiName === g && !a.unlockedAt));
  return [mine, list.filter((a) => !mine.includes(a))];
}
