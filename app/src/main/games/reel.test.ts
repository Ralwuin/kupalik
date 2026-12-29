import { expect, test } from "vitest";
import type { GameRow } from "../api";
import { neverPlayed, reel } from "./reel";

const g = (id: string, p: Partial<GameRow> = {}): GameRow => ({ gameId: id, appId: 1, name: id, unlocked: 0, total: 5, isPlatinum: false, lastPlayed: null, playtimeMinutes: 0, adult: false, headerUrl: null, ...p });

test("only games never touched and not hidden are in the dice", () => {
  expect(neverPlayed([g("a"), g("b", { playtimeMinutes: 3 }), g("c", { lastPlayed: "2020-01-01T00:00:00Z" }), g("d", { hidden: true }), g("e", { unlocked: 1 })]).map((x) => x.gameId)).toEqual(["a"]);
});

test("the same game does not come up twice in a row, on the reel or as the result", () => {
  const pool = [g("a"), g("b"), g("c")];
  for (let i = 0; i < 50; i++) {
    const r = reel(pool, "a");
    expect(r[r.length - 1].gameId).not.toBe("a");
    r.slice(1).forEach((x, j) => expect(x.gameId).not.toBe(r[j].gameId));
  }
  expect(reel([g("a")], "a").map((x) => x.gameId)).toEqual(["a"]);
});
