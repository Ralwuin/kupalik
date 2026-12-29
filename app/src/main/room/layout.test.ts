import { expect, test } from "vitest";
import type { GameRow } from "../api";
import plan from "./assets/cabin.json";
import { ENTRANCE, EYE, exhibits, facing, indexOf, nearTurn, onPage, pageCount, placeOf, seated, settle, step } from "./layout";

const g = (id: string, at: string | null, p: Partial<GameRow> = {}): GameRow => ({ gameId: id, appId: 1, name: id, unlocked: 5, total: 5, isPlatinum: true, platinumAt: at, lastPlayed: null, playtimeMinutes: 1, adult: false, headerUrl: null, ...p });

test("the newest platinum comes first, hidden games stay out, numbers count from the oldest", () => {
  const rows = [g("eski", "2015-01-01T00:00:00Z"), g("yeni", "2026-01-01T00:00:00Z"), g("orta", "2020-01-01T00:00:00Z"), g("gizli", "2021-01-01T00:00:00Z", { hidden: true }), g("yarım", null, { isPlatinum: false })];
  expect(exhibits(rows).map((e) => [e.game.gameId, e.no])).toEqual([["yeni", 3], ["orta", 2], ["eski", 1]]);
});

test("a platinum without a real date goes to the end and nobody is numbered", () => {
  expect(exhibits([g("tarihsiz", "1970-01-01T00:00:00Z"), g("a", "2020-01-01T00:00:00Z")]).map((e) => [e.game.gameId, e.no])).toEqual([["a", null], ["tarihsiz", null]]);
});

test("the game chosen for the fireplace comes first and keeps its number; a game that is not in the room changes nothing", () => {
  const rows = [g("a", "2015-01-01T00:00:00Z"), g("b", "2020-01-01T00:00:00Z"), g("c", "2026-01-01T00:00:00Z")];
  expect(exhibits(rows, "a").map((e) => [e.game.gameId, e.no])).toEqual([["a", 1], ["c", 3], ["b", 2]]);
  expect(exhibits(rows, "yok").map((e) => e.game.gameId)).toEqual(["c", "b", "a"]);
});

test("the fireplace game stays on every page while the shelves turn", () => {
  const list = [..."abcdefgh"];
  expect(pageCount(1, 4)).toBe(1);
  expect(pageCount(4, 4)).toBe(1);
  expect(pageCount(8, 4)).toBe(3);
  expect(onPage(list, 0, 4)).toEqual([..."abcd"]);
  expect(onPage(list, 2, 4)).toEqual(["a", "h"]);
  expect(placeOf(0, 2, 4)).toEqual({ page: 2, slot: 0 });
  list.forEach((_, i) => { const p = placeOf(i, 1, 4); expect(indexOf(p.slot, p.page, 4)).toBe(i); expect(onPage(list, p.page, 4)[p.slot]).toBe(list[i]); });
});

// Sağda 2 m yüksekte bir kat, oraya çıkan merdiven; kattan aşağı düşülmez.
const house = { size: [6, 4], solids: [], floors: [[2, 6, -4, 4, 2]], stair: [0, 2, 1, 2, 2] };

test("stairs lead up to the loft and back down", () => {
  const up = step({ x: -1, z: 1.5, floor: 0 }, 4, 0, house);
  expect(up.x).toBeCloseTo(3);
  expect(up.floor).toBe(2);
  expect(step(up, -4, 0, house).floor).toBe(0);
  expect(step({ x: 0, z: 1.5, floor: 0 }, 1, 0, house).floor).toBeCloseTo(1);
});

test("one walks under the loft on the ground, and cannot step off its edge", () => {
  const under = step({ x: 0, z: -1, floor: 0 }, 4, 0, house);
  expect(under.x).toBeCloseTo(4);
  expect(under.floor).toBe(0);
  const edge = step({ x: 3, z: -1, floor: 2 }, -3, 0, house);
  expect(edge.x).toBeGreaterThanOrEqual(2);
  expect(edge.floor).toBe(2);
});

test("furniture only stops those on its own floor", () => {
  const p = { ...house, solids: [[3, 4, -2, 0, 2, 3]] };
  expect(step({ x: 2.2, z: -1, floor: 0 }, 3, 0, p).x).toBeCloseTo(5.2);
  expect(step({ x: 2.2, z: -1, floor: 2 }, 3, 0, p).x).toBeLessThan(3);
});

const box = { size: [4, 4], solids: [[1, 2, -1, 1, 0, 2]], floors: [], stair: [9, 9, 9, 9, 0] };

test("furniture stops the walker, who slides along it", () => {
  const p = step({ x: 0.5, z: 0, floor: 0 }, 1, 0.4, box);
  expect(p.x).toBeLessThan(1);
  expect(p.z).toBeCloseTo(0.4);
});

test("a long step does not jump over furniture or through a wall", () => {
  expect(step({ x: 0, z: 0, floor: 0 }, 3.5, 0, box).x).toBeLessThan(1);
  expect(step({ x: 0, z: 3, floor: 0 }, 0, 50, box).z).toBeLessThan(4);
});

test("someone stopped inside furniture is put on the nearest free floor and can walk again", () => {
  const p = settle({ x: 1.2, z: 0, floor: 0 }, box);
  expect(p.x).toBeLessThan(0.77);
  expect(p.x).toBeGreaterThan(0.6);
  expect(step(p, -0.05, 0, box).x).toBeLessThan(p.x);
  expect(settle({ x: 0, z: 0, floor: 0 }, box)).toEqual({ x: 0, z: 0, floor: 0 });
});

test("one can start at the entrance and stand in front of every place in the room", () => {
  const free = (x: number, z: number) => Math.hypot(step({ x, z, floor: 0 }, 0.001, 0, plan).x - x, step({ x, z, floor: 0 }, 0, 0.001, plan).z - z) > 0.001;
  expect(free(ENTRANCE.x, ENTRANCE.z)).toBe(true);
  for (const s of plan.slots) {
    const p = facing(s);
    expect(free(p.x, p.z), JSON.stringify(s.at)).toBe(true);
    // Bakılan yön gözün yüzünün tersidir.
    expect(-Math.sin(p.yaw) * s.face[0] - Math.cos(p.yaw) * s.face[2]).toBeLessThan(-0.99);
  }
});

test("in the real house the stairs can be climbed and the loft walked to its far end", () => {
  let at: { x: number; z: number; floor: number } = { ...ENTRANCE };
  for (const [x, z] of [[0.3, 4.1], [4.6, 4.1], [4.6, 3], [2.4, 2.7], [0.4, 2.6], [-0.9, 3.3], [-1.6, 3.6]]) at = step(at, x - at.x, z - at.z, plan);
  expect(at.floor).toBe(2.75);
  expect(at.x).toBeCloseTo(-1.6);
  // Korkuluktan aşağı atlanmaz.
  expect(step(at, 0, -6, plan).floor).toBe(2.75);
});

test("someone who stands up from any seat can walk", () => {
  for (const s of plan.spots.filter((x) => x.eye && x.id !== "scope")) {
    const p = seated(s as never, s.at[1] > 2.75 ? 2.75 : 0);
    expect(p.y - p.floor).toBeLessThan(EYE);
    const up = settle(p, plan);
    expect(up.floor).toBe(p.floor);
    expect(Math.hypot(up.x - p.x, up.z - p.z)).toBeLessThan(1.3);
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
