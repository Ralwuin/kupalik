import { describe, expect, test } from "vitest";
import type { AchRow, GameRow } from "../api";
import { filterAchievements, searchGames, sortGames } from "./games";

const g = (name: string, unlocked: number, total: number, lastPlayed: string | null): GameRow => ({
  gameId: `steam:${name}`, appId: 1, name, unlocked, total, isPlatinum: total > 0 && unlocked === total, lastPlayed, playtimeMinutes: 0, adult: false, headerUrl: null,
});
const rows = [g("Çay Ocağı", 5, 10, "2026-01-01T00:00:00Z"), g("Abzu", 10, 10, null), g("Zeta", 1, 10, "2026-06-01T00:00:00Z"), g("Boş", 0, 0, "2026-12-01T00:00:00Z")];

describe("games", () => {
  test("recent puts the last played first and never-played last", () => {
    expect(sortGames(rows, "recent").map((x) => x.name)).toEqual(["Boş", "Zeta", "Çay Ocağı", "Abzu"]);
  });

  test("completion sorts by ratio, games without achievements last", () => {
    expect(sortGames(rows, "completion").map((x) => x.name)).toEqual(["Abzu", "Çay Ocağı", "Zeta", "Boş"]);
  });

  test("name sorts the Turkish way", () => {
    expect(sortGames(rows, "name").map((x) => x.name)).toEqual(["Abzu", "Boş", "Çay Ocağı", "Zeta"]);
  });

  test("search ignores case, the Turkish way and the English way", () => {
    const list = [g("IŞIK AVCISI", 0, 1, null), g("INSIDE", 0, 1, null), g("İstanbul Kıyamet", 0, 1, null)];
    expect(searchGames(list, "ışık").map((x) => x.name)).toEqual(["IŞIK AVCISI"]);
    expect(searchGames(list, "inside").map((x) => x.name)).toEqual(["INSIDE"]);
    expect(searchGames(list, "istanbul").map((x) => x.name)).toEqual(["İstanbul Kıyamet"]);
    expect(searchGames(list, "  ")).toHaveLength(3);
  });

  test("achievement filters", () => {
    const a = (apiName: string, percent: number | null, unlockedAt: string | null): AchRow => ({
      apiName, name: apiName, description: "", hidden: false, iconUrl: null, iconGrayUrl: null, percent, tier: "bronze", points: 15, unlockedAt,
    });
    const list = [a("U1", 40, "2026-01-01"), a("L1", 3, null), a("L2", null, null), a("U2", 0.5, "2026-02-01")];
    expect(filterAchievements(list, "all").map((x) => x.apiName)).toEqual(["U1", "L1", "L2", "U2"]);
    expect(filterAchievements(list, "unlocked").map((x) => x.apiName)).toEqual(["U1", "U2"]);
    expect(filterAchievements(list, "locked").map((x) => x.apiName)).toEqual(["L1", "L2"]);
    expect(filterAchievements(list, "rarest").map((x) => x.apiName)).toEqual(["U2", "L1", "U1", "L2"]);
  });
});
