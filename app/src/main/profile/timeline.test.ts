import { describe, expect, test } from "vitest";
import { buildYears, chartScale, firstYear, sinceYear } from "./timeline";

const NOW = new Date("2026-12-16T12:00:00");

describe("timeline", () => {
  test("no data → only this year, all zero", () => {
    const ys = buildYears([], NOW);
    expect(ys).toHaveLength(1);
    expect(ys[0]).toEqual({ year: 2026, total: 0, months: Array(12).fill(0), platinumMonths: Array(12).fill(false) });
  });

  test("years run from the first year to this year, newest first, gaps are zero", () => {
    const ys = buildYears([
      { year: 2013, month: 3, unlocks: 6, platinums: 0 },
      { year: 2026, month: 5, unlocks: 40, platinums: 1 },
    ], NOW);
    expect(ys.map((y) => y.year)).toEqual([2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016, 2015, 2014, 2013]);
    expect(ys[0].total).toBe(40);
    expect(ys[0].platinumMonths[4]).toBe(true);
    expect(ys[13].months[2]).toBe(6);
    expect(ys[6].total).toBe(0);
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
    expect(sinceYear(2013)).toBe("2013'ten");
    expect(sinceYear(2016)).toBe("2016'dan");
    expect(sinceYear(2019)).toBe("2019'dan");
    expect(sinceYear(2020)).toBe("2020'den");
    expect(sinceYear(2000)).toBe("2000'den");
    expect(sinceYear(2040)).toBe("2040'tan");
  });
});
