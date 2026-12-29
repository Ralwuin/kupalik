import { expect, test } from "vitest";
import type { GameRow } from "../api";
import { exhibits, facing, walk } from "./layout";

const g = (id: string, at: string | null, p: Partial<GameRow> = {}): GameRow => ({ gameId: id, appId: 1, name: id, unlocked: 5, total: 5, isPlatinum: true, platinumAt: at, lastPlayed: null, playtimeMinutes: 1, adult: false, headerUrl: null, ...p });

test("the newest platinum stands at the entrance, hidden games stay out, numbers count from the oldest", () => {
  const rows = [g("eski", "2015-01-01T00:00:00Z"), g("yeni", "2026-01-01T00:00:00Z"), g("orta", "2020-01-01T00:00:00Z"), g("gizli", "2021-01-01T00:00:00Z", { hidden: true }), g("yarım", null, { isPlatinum: false })];
  expect(exhibits(rows).map((e) => [e.game.gameId, e.no])).toEqual([["yeni", 3], ["orta", 2], ["eski", 1]]);
});

test("a platinum without a real date goes to the far end and nobody is numbered", () => {
  expect(exhibits([g("tarihsiz", "1970-01-01T00:00:00Z"), g("a", "2020-01-01T00:00:00Z")]).map((e) => [e.game.gameId, e.no])).toEqual([["a", null], ["tarihsiz", null]]);
});

test("stands alternate sides, go deeper, and are seen straight on when approached", () => {
  const list = exhibits([1, 2, 3, 4].map((i) => g(`${i}`, `202${i}-01-01T00:00:00Z`)));
  expect(list.map((e) => Math.sign(e.x))).toEqual([-1, 1, -1, 1]);
  list.slice(1).forEach((e, i) => expect(e.z).toBeLessThan(list[i].z));
  for (const e of list) {
    const c = facing(e);
    // Kameranın baktığı yön, sergiden kameraya giden doğrunun tersi.
    expect(Math.atan2(c.x - e.x, c.z - e.z) * (180 / Math.PI)).toBeCloseTo(-c.yaw);
  }
  expect(walk(list).to).toBeLessThan(walk(list).from);
});
