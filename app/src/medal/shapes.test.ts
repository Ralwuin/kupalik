import { describe, expect, test } from "vitest";
import { SHAPE, edges, medal, socket, type MedalKind } from "./shapes";

const KINDS: MedalKind[] = ["bronze", "silver", "gold", "platinum", "unknown"];

describe("medal shapes", () => {
  test("every tier has its own silhouette", () => {
    const outline = KINDS.map((k) => SHAPE[k].points.map((p) => p.map((v) => v.toFixed(1)).join()).join(" "));
    expect(new Set(outline).size).toBe(KINDS.length);
  });

  test("medals and sockets stay inside the 120 box", () => {
    for (const k of KINDS)
      for (const small of [true, false])
        for (const item of [...medal(k, small), ...socket(k)]) {
          const nums = item.d.match(/-?\d+(\.\d+)?/g)!.map(Number);
          expect(Math.max(...nums.map(Math.abs)), k).toBeLessThanOrEqual(60);
        }
  });

  test("the edge facing the light is brighter than the one facing away", () => {
    const sum = (rgb: string) => rgb.match(/\d+/g)!.map(Number).reduce((a, b) => a + b);
    const [, right, bottom, left, top] = medal("silver", true); // ilk öğe gölge
    expect(right.fill).not.toBe(left.fill);
    const tones = [right, bottom, left, top].map((x) => sum(x.fill));
    expect(Math.max(...tones) - Math.min(...tones)).toBeGreaterThan(150);
  });

  test("only gold and platinum light their edges one by one", () => {
    expect(KINDS.filter((k) => edges(k).length > 0)).toEqual(["gold", "platinum"]);
    expect(edges("platinum").map((e) => e.order).sort((a, b) => a - b)).toEqual([...Array(16).keys()]);
  });
});
