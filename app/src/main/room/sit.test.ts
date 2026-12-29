import { expect, test } from "vitest";
import plan from "./assets/cabin.json";
import { blocked, ENTRANCE, EYE, seated, settle, type Pose, type Spot } from "./layout";
import { router } from "./route";
import { along, before, getUp, sitDown } from "./sit";

const seats = (plan.spots as Spot[]).filter((s) => s.eye);
const human = router(plan, { body: 0.24, head: 1.6, up: 0.3 }), cat = router(plan, { body: 0.15, head: 0.45, up: 0.02 });
const legs = (from: { x: number; z: number }, way: { x: number; z: number }[]) => way.map((w, i) => [i ? way[i - 1] : from, w]);

test("sitting ends exactly in the seat and never dips under the cushion for long; the camera moves without jumps", () => {
  for (const s of seats) {
    const seat = seated(s, plan), front = settle(before(seat), plan), from: Pose = s.id === "reading" ? { ...ENTRANCE, x: 0.6, z: -4.4, floor: 3.05, y: 3.05 + EYE } : { ...ENTRANCE };
    const keys = sitDown(from, seat, [front]);
    let last = from, low = Infinity;
    for (let t = 0; ; t += 1 / 60) {
      const { p, done } = along(from, keys, t);
      expect(Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z), s.id).toBeLessThan(0.08);
      expect(Math.abs(p.yaw - last.yaw), s.id).toBeLessThan(0.35);
      low = Math.min(low, p.y);
      last = p;
      if (done) break;
    }
    expect(Math.hypot(last.x - seat.x, last.y - seat.y, last.z - seat.z), s.id).toBeLessThan(1e-6);
    expect(Math.cos(last.yaw - seat.yaw)).toBeCloseTo(1);
    // Minder biraz çöker, sonra geri kaldırır.
    expect(seat.y - low, s.id).toBeGreaterThan(0.02);
    expect(seat.y - low, s.id).toBeLessThan(0.08);
  }
});

test("getting up ends standing on free floor", () => {
  for (const s of seats) {
    const seat = seated(s, plan), front = settle(before(seat), plan), keys = getUp(seat, front);
    const { p, done } = along(seat, keys, 99);
    expect(done).toBe(true);
    expect(p.y).toBeCloseTo(front.floor + EYE);
    expect(blocked(p.x, p.z, p.floor, plan), s.id).toBe(false);
  }
});

test("from the door one can walk to every seat downstairs, around the furniture", () => {
  for (const s of seats.filter((x) => x.id !== "reading")) {
    const front = settle(before(seated(s, plan)), plan), way = human(ENTRANCE, front);
    expect(way, s.id).not.toBeNull();
    for (const [a, b] of legs(ENTRANCE, way!)) for (let k = 0.1; k < 0.95; k += 0.1) {
      const z = a.z + (b.z - a.z) * k;
      expect(blocked(a.x + (b.x - a.x) * k, z, z > plan.deck[1] ? plan.yard[4] : 0, plan, 0.2), s.id).toBe(false);
    }
  }
});

test("no furniture stands in the way from the door to the shelves and the stairs", () => {
  for (const to of [{ x: 0.6, z: -6.6 }, { x: 2.25, z: 1.75 }]) expect(human({ x: 0.7, z: 6 }, to)!.length).toBeLessThanOrEqual(3);
  for (let z = 6.8; z > -6.8; z -= 0.1) expect(blocked(0.8, z, 0, plan), `z ${z}`).toBe(false);
});

test("a way never squeezes through a gap a walker cannot pass", () => {
  for (const [x, z] of [[-2.5, 14], [-3.5, 6], [3, 13], [3.6, 0]]) {
    const way = human({ x, z }, before(seated(seats.find((s) => s.id === "porch")!, plan)));
    // İlk ve son parça eşyanın dibinden başlayabilir; aradakiler hep açık olmalı.
    for (const [a, b] of legs({ x, z }, way ?? []).slice(1, -1)) for (let k = 0; k <= 1; k += 0.05) {
      const pz = a.z + (b.z - a.z) * k;
      expect(blocked(a.x + (b.x - a.x) * k, pz, pz > plan.deck[1] ? plan.yard[4] : 0, plan, 0.21), `${x},${z}`).toBe(false);
    }
  }
});

test("the cat finds its way between its places", () => {
  const places = [{ x: -2.45, z: 2.3 }, { x: 0.5, z: -6.4 }, { x: 2.1, z: 5.6 }, { x: 0.8, z: 6.4 }];
  for (const a of places) for (const b of places) if (a !== b) expect(cat(a, b), JSON.stringify([a, b])).not.toBeNull();
});
