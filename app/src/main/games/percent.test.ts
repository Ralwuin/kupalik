import { expect, test } from "vitest";
import { completionPct } from "./games";

test("only a finished game reads %100 and a started one never reads %0", () => {
  expect(completionPct(199, 200)).toBe(99);
  expect(completionPct(200, 200)).toBe(100);
  expect(completionPct(1, 637)).toBe(1);
  expect(completionPct(0, 10)).toBe(0);
  expect(completionPct(0, 0)).toBe(0);
});
