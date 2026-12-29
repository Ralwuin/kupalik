import { expect, test } from "vitest";
import type { GameRow } from "../api";
import { platinumsOnThisDay } from "./anniversary";

const g = (id: string, at: Date | null, p: Partial<GameRow> = {}): GameRow => ({ gameId: id, appId: 1, name: id, unlocked: 5, total: 5, isPlatinum: true, platinumAt: at?.toISOString() ?? null, lastPlayed: null, playtimeMinutes: 1, adult: false, headerUrl: null, ...p });

test("shows platinums earned on this day in earlier years, oldest first, hidden games left out", () => {
  const now = new Date(2026, 11, 29, 9);
  const on = (y: number, m = 11, d = 29, h = 23) => new Date(y, m, d, h);
  const rows = [g("bugün", on(2026)), g("geçen yıl", on(2025)), g("üç yıl", on(2023, 11, 29, 0)), g("dün", on(2025, 11, 28)), g("gizli", on(2024), { hidden: true }), g("platin değil", on(2024), { isPlatinum: false }), g("tarihsiz", null)];
  expect(platinumsOnThisDay(rows, now).map((x) => [x.game.gameId, x.years])).toEqual([["üç yıl", 3], ["geçen yıl", 1]]);
});
