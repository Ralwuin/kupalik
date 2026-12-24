import { expect, test } from "vitest";
import { notches } from "./Notches";

const count = (d: string) => (d.match(/M/g) ?? []).length;

test("one notch per achievement while they are wide enough to see", () => {
  const n = notches(3, 20, 224);
  expect(count(n.done)).toBe(3);
  expect(count(n.left)).toBe(17);
});

test("very large games become one plain bar that never looks finished or untouched by rounding", () => {
  const n = notches(640, 641, 224);
  expect(count(n.done)).toBe(1);
  expect(count(n.left)).toBe(1);
  expect(count(notches(1, 641, 224).done)).toBe(1);
  expect(count(notches(0, 641, 224).done)).toBe(0);
  expect(count(notches(641, 641, 224).left)).toBe(0);
});
