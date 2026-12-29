import { expect, test } from "vitest";
import type { GameRow } from "../api";
import plan from "./assets/cabin.json";
import { ENTRANCE, exhibits, facing, nearTurn, settle, step } from "./layout";

const g = (id: string, at: string | null, p: Partial<GameRow> = {}): GameRow => ({ gameId: id, appId: 1, name: id, unlocked: 5, total: 5, isPlatinum: true, platinumAt: at, lastPlayed: null, playtimeMinutes: 1, adult: false, headerUrl: null, ...p });

test("the newest platinum comes first, hidden games stay out, numbers count from the oldest", () => {
  const rows = [g("eski", "2015-01-01T00:00:00Z"), g("yeni", "2026-01-01T00:00:00Z"), g("orta", "2020-01-01T00:00:00Z"), g("gizli", "2021-01-01T00:00:00Z", { hidden: true }), g("yarım", null, { isPlatinum: false })];
  expect(exhibits(rows).map((e) => [e.game.gameId, e.no])).toEqual([["yeni", 3], ["orta", 2], ["eski", 1]]);
});

test("a platinum without a real date goes to the end and nobody is numbered", () => {
  expect(exhibits([g("tarihsiz", "1970-01-01T00:00:00Z"), g("a", "2020-01-01T00:00:00Z")]).map((e) => [e.game.gameId, e.no])).toEqual([["a", null], ["tarihsiz", null]]);
});

const box = { size: [4, 4], solids: [[1, 2, -1, 1]] };

test("furniture stops the walker, who slides along it", () => {
  const p = step({ x: 0.5, z: 0 }, 1, 0.4, box);
  expect(p.x).toBeLessThan(1);
  expect(p.z).toBeCloseTo(0.4);
});

test("a long step does not jump over furniture or through a wall", () => {
  expect(step({ x: 0, z: 0 }, 3.5, 0, box).x).toBeLessThan(1);
  expect(step({ x: 0, z: 3 }, 0, 50, box).z).toBeLessThan(4);
});

test("someone stopped inside furniture is put on the nearest free floor and can walk again", () => {
  const p = settle({ x: 1.2, z: 0 }, box);
  expect(p.x).toBeLessThan(0.77);
  expect(p.x).toBeGreaterThan(0.6);
  expect(step(p, -0.05, 0, box).x).toBeLessThan(p.x);
  expect(settle({ x: 0, z: 0 }, box)).toEqual({ x: 0, z: 0 });
});

test("one can start at the entrance and stand in front of every place in the room", () => {
  const free = (x: number, z: number) => Math.hypot(step({ x, z }, 0.001, 0, plan).x - x, step({ x, z }, 0, 0.001, plan).z - z) > 0.001;
  expect(free(ENTRANCE.x, ENTRANCE.z)).toBe(true);
  for (const s of plan.slots) {
    const p = facing(s);
    expect(free(p.x, p.z), JSON.stringify(s.at)).toBe(true);
    // Bakılan yön gözün yüzünün tersidir.
    expect(-Math.sin(p.yaw) * s.face[0] - Math.cos(p.yaw) * s.face[2]).toBeLessThan(-0.99);
  }
});

test("the place above the fireplace is filled first", () => {
  expect(plan.slots[0].kind).toBe("hero");
  expect(plan.slots.filter((s) => s.kind === "hero")).toHaveLength(1);
});

test("turning takes the short way round", () => {
  expect(nearTurn(3, -3)).toBeCloseTo(2 * Math.PI - 3);
  expect(nearTurn(0, 1)).toBeCloseTo(1);
});
