import { expect, test } from "vitest";
import type { GameRow } from "../api";
import plan from "./assets/cabin.json";
import { ENTRANCE, EYE, exhibits, facing, indexOf, nearTurn, onPage, pageCount, placeOf, seated, settle, shelve, shelved, type Slot, step } from "./layout";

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

test("games without a platinum stand on the shelves by name, hidden ones do not", () => {
  const rows = [g("Portal", null, { isPlatinum: false }), g("Celeste", "2020-01-01T00:00:00Z"), g("Braid", null, { isPlatinum: false }), g("Gizli", null, { isPlatinum: false, hidden: true })];
  expect(shelved(rows).map((x) => x.name)).toEqual(["Braid", "Portal"]);
});

// Duvarları dik sayılacak kadar yüksek bir ev: arkada 2 m yüksekte bir kat, oraya (-z) çıkan merdiven.
const tall = { wall: [6, 1e6], slope: [6, 1e6, 99], deck: [6, 99], front: -6, solids: [] as number[][], floors: [] as number[][], stair: [9, 9, 9, 9, 0] };
const house = { ...tall, floors: [[-6, 6, -6, -2, 2]], stair: [1, 2, -2, 0, 2] };

test("stairs lead up to the loft and back down", () => {
  const up = step({ x: 1.5, z: 1, floor: 0 }, 0, -4, house);
  expect(up.z).toBeCloseTo(-3);
  expect(up.floor).toBe(2);
  expect(step(up, 0, 4, house).floor).toBe(0);
  expect(step({ x: 1.5, z: 0, floor: 0 }, 0, -1, house).floor).toBeCloseTo(1);
});

test("one walks under the loft on the ground, and cannot step off its edge", () => {
  const under = step({ x: -1, z: 0, floor: 0 }, 0, -4, house);
  expect(under.z).toBeCloseTo(-4);
  expect(under.floor).toBe(0);
  const edge = step({ x: -1, z: -3, floor: 2 }, 0, 3, house);
  expect(edge.z).toBeLessThanOrEqual(-2);
  expect(edge.floor).toBe(2);
});

test("furniture only stops those on its own floor", () => {
  const p = { ...house, solids: [[3, 4, -5, -3, 2, 3]] };
  expect(step({ x: 2.2, z: -4, floor: 0 }, 3, 0, p).x).toBeCloseTo(5.2);
  expect(step({ x: 2.2, z: -4, floor: 2 }, 3, 0, p).x).toBeLessThan(3);
});

test("the sloping walls leave less room the higher one stands, and the railing holds on the deck", () => {
  const tent = { ...tall, wall: [6, 9], slope: [6, 9, 4], deck: [5, 8] };
  const far = (z: number, floor: number, p = tent) => step({ x: 0, z, floor }, 20, 0, p).x;
  const low = far(0, 0), high = far(0, 3, { ...tent, floors: [[-9, 9, -9, 9, 3]] });
  // Baş 1,6 m yukarıdadır; tavan orada ne kadar genişse o kadar gidilir.
  expect(low).toBeLessThan(6 * (1 - 1.6 / 9));
  expect(high).toBeLessThan(6 * (1 - 4.6 / 9));
  expect(high).toBeGreaterThan(1);
  expect(far(6, 0)).toBeGreaterThan(low - 0.3);
  expect(far(6, 0)).toBeLessThan(5);
  expect(step({ x: 0, z: 6, floor: 0 }, 0, 20, tent).z).toBeLessThan(8);
});

const box = { ...tall, solids: [[1, 2, -1, 1, 0, 2]] };

test("furniture stops the walker, who slides along it", () => {
  const p = step({ x: 0.5, z: 0, floor: 0 }, 1, 0.4, box);
  expect(p.x).toBeLessThan(1);
  expect(p.z).toBeCloseTo(0.4);
});

test("a long step does not jump over furniture or through a wall", () => {
  expect(step({ x: 0, z: 0, floor: 0 }, 3.5, 0, box).x).toBeLessThan(1);
  expect(step({ x: 0, z: 3, floor: 0 }, 0, -50, box).z).toBeGreaterThan(-6);
});

test("someone stopped inside furniture is put on the nearest free floor and can walk again", () => {
  const p = settle({ x: 1.2, z: 0, floor: 0 }, box);
  expect(p.x).toBeLessThan(0.77);
  expect(p.x).toBeGreaterThan(0.6);
  expect(step(p, -0.05, 0, box).x).toBeLessThan(p.x);
  expect(settle({ x: 0, z: 0, floor: 0 }, box)).toEqual({ x: 0, z: 0, floor: 0 });
});

test("one can start at the entrance and stand in front of every place in the room", () => {
  expect(settle(ENTRANCE, plan)).toEqual({ x: ENTRANCE.x, z: ENTRANCE.z, floor: 0 });
  for (const s of plan.slots) {
    const p = facing(s);
    // Yerdeki bir fenerin üstünde bırakılırsa bir adım yana konur, başka kata değil.
    const down = settle(p, plan);
    expect(down.floor, JSON.stringify(s.at)).toBe(s.floor);
    expect(Math.hypot(down.x - p.x, down.z - p.z), JSON.stringify(s.at)).toBeLessThan(0.7);
    // Bakılan yön gözün yüzünün tersidir.
    expect(-Math.sin(p.yaw) * s.face[0] - Math.cos(p.yaw) * s.face[2]).toBeLessThan(-0.99);
  }
});

test("in the real house the stairs can be climbed and the loft walked to its far end", () => {
  let at: { x: number; z: number; floor: number } = { ...ENTRANCE };
  for (const [x, z] of [[0.9, 2.4], [2.25, 2.4], [2.25, -3.3], [0.2, -3.6], [0.2, -5.2]]) at = step(at, x - at.x, z - at.z, plan);
  expect(at.floor).toBe(3.05);
  expect(at.z).toBeCloseTo(-5.2);
  // Korkuluktan aşağı atlanmaz.
  expect(step(at, 0, 6, plan).floor).toBe(3.05);
});

test("someone who stands up from any seat can walk", () => {
  for (const s of plan.spots.filter((x) => x.eye)) {
    const p = seated(s as never, plan);
    expect(p.floor).toBe(s.id === "reading" ? 3.05 : s.id === "camp" ? -0.22 : 0);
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

test("in the real house one can walk out through the door onto the porch and back", () => {
  let at: { x: number; z: number; floor: number } = { ...ENTRANCE };
  at = step(at, 0, 4, plan);
  expect(at.z).toBeGreaterThan(8.5);
  expect(step(at, 0, -4, plan).z).toBeLessThan(7);
});

test("the shelves hold a big library: every game once, in order, inside its bay and never behind a cover", () => {
  const covers = (plan.slots as Slot[]).slice(0, 40), loft = plan.floors[0][4];
  for (const games of [0, 1, 25, 800]) {
    const all = shelve(plan.bays, covers, games, loft);
    expect(all.filter((s) => s.game !== null).map((s) => s.game)).toEqual(Array.from({ length: games }, (_, i) => i));
    for (const s of all) {
      expect(plan.bays.some(([x0, x1, y]) => y === s.y && s.x - s.w / 2 >= x0 - 1e-6 && s.x + s.w / 2 <= x1 + 1e-6)).toBe(true);
      expect(covers.some((c) => c.kind !== "hero" && Math.abs(c.at[1] - s.y - 0.157) < 0.02 && Math.abs(c.at[0] - s.x) < 0.1 + s.w / 2)).toBe(false);
    }
  }
});

test("turning takes the short way round", () => {
  expect(nearTurn(3, -3)).toBeCloseTo(2 * Math.PI - 3);
  expect(nearTurn(0, 1)).toBeCloseTo(1);
});

test("from the porch one steps down to the campfire and back up, but not into the forest or through the fire", () => {
  const down = step({ x: 0.9, z: 13, floor: 0 }, 0, 3, plan);
  expect(down.z).toBeCloseTo(16);
  expect(down.floor).toBe(plan.yard[4]);
  const at = step(down, 0, 9, plan);
  expect(at.z).toBeLessThan(plan.camp[2]);
  expect(step(down, 30, 0, plan).x).toBeLessThan(plan.yard[0] + plan.yard[2]);
  expect(step(down, 0, -3, plan)).toMatchObject({ floor: 0 });
  expect(step({ x: -5, z: 13, floor: 0 }, 0, 3, plan).z).toBeLessThan(14);
});
