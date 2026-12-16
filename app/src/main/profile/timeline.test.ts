import { describe, expect, test } from "vitest";
import { buildYears, chartScale, firstYear, sinceYear } from "./timeline";

const NOW = new Date("2026-12-16T12:00:00");

describe("timeline", () => {
  test("years always run from this year back to 2007 (Steam achievements began then)", () => {
    const ys = buildYears([], NOW);
    expect(ys).toHaveLength(20);
    expect(ys[0]).toEqual({ year: 2026, total: 0, months: Array(12).fill(0), platinumMonths: Array(12).fill(false) });
    expect(ys[19].year).toBe(2007);
  });

  test("months are filled in; impossible years (1970 from missing dates) are ignored", () => {
    const ys = buildYears([
      { year: 1970, month: 1, unlocks: 99, platinums: 0 },
      { year: 2013, month: 3, unlocks: 6, platinums: 0 },
      { year: 2026, month: 5, unlocks: 40, platinums: 1 },
    ], NOW);
    expect(ys.map((y) => y.year)).not.toContain(1970);
    expect(ys[0].total).toBe(40);
    expect(ys[0].platinumMonths[4]).toBe(true);
    expect(ys.find((y) => y.year === 2013)!.months[2]).toBe(6);
    expect(ys.reduce((a, y) => a + y.total, 0)).toBe(46);
  });

  test("an extreme month is capped and flagged", () => {
    const s = chartScale([3494, 126, 97]);
    expect(s.cap).toBeCloseTo(163.8);
    expect(s.outliers).toEqual([true, false, false]);
  });

  test("scale without an outlier uses the max; all zero uses 1", () => {
    expect(chartScale([50, 40, 3])).toEqual({ cap: 50, outliers: [false, false, false] });
    expect(chartScale([5, 0, 0])).toEqual({ cap: 5, outliers: [false, false, false] });
    expect(chartScale([0, 0])).toEqual({ cap: 1, outliers: [false, false] });
  });

  test("first year and the Turkish 'since' suffix", () => {
    expect(firstYear([])).toBeNull();
    expect(firstYear([{ year: 2015, month: 1, unlocks: 1, platinums: 0 }, { year: 2013, month: 2, unlocks: 1, platinums: 0 }])).toBe(2013);
    expect(firstYear([{ year: 1970, month: 1, unlocks: 3, platinums: 0 }, { year: 2013, month: 2, unlocks: 1, platinums: 0 }])).toBe(2013);
    expect(sinceYear(2013)).toBe("2013'ten");
    expect(sinceYear(2016)).toBe("2016'dan");
    expect(sinceYear(2019)).toBe("2019'dan");
    expect(sinceYear(2020)).toBe("2020'den");
    expect(sinceYear(2000)).toBe("2000'den");
    expect(sinceYear(2040)).toBe("2040'tan");
  });
});
