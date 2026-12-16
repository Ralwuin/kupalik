import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { GameDetail, GameRow } from "../api";

const row = (appId: number, name: string, unlocked: number, lastPlayed: string | null): GameRow => ({
  gameId: `steam:${appId}`, appId, name, unlocked, total: 10, isPlatinum: false, lastPlayed, playtimeMinutes: 0, adult: false, headerUrl: null,
});
const games = [row(1, "Eski Oyun", 4, "2014-05-01T00:00:00Z"), row(2, "Yeni Oyun", 2, "2026-12-01T00:00:00Z"), row(3, "Hiç Açılmamış", 0, null)];
const detail: GameDetail = {
  game: games[0], tiers: { bronze: 1, silver: 0, gold: 1 },
  achievements: [
    { apiName: "C", name: "Yaygın", description: "", hidden: false, iconUrl: null, iconGrayUrl: null, percent: 60, tier: "bronze", points: 15, unlockedAt: "2014-05-01T00:00:00Z" },
    { apiName: "R", name: "Nadir", description: "", hidden: false, iconUrl: null, iconGrayUrl: null, percent: 0.9, tier: "gold", points: 158, unlockedAt: "2014-05-02T00:00:00Z" },
    { apiName: "L", name: "Kilitli", description: "", hidden: false, iconUrl: null, iconGrayUrl: null, percent: 1, tier: "gold", points: 150, unlockedAt: null },
  ],
};
vi.mock("../store", () => ({ loadGames: () => Promise.resolve(games) }));
vi.mock("../api", async (orig) => ({
  ...(await orig<typeof import("../api")>()),
  api: { game: () => Promise.resolve(detail), searchUnlocked: () => Promise.resolve([]) },
}));

import { ShowcasePicker } from "./ShowcasePicker";

afterEach(cleanup);

describe("ShowcasePicker", () => {
  test("old achievements are reachable through the game list", async () => {
    const onToggle = vi.fn();
    render(<ShowcasePicker selected={[]} onToggle={onToggle} onClose={() => {}} />);
    expect(await screen.findByRole("button", { name: /Yeni Oyun/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Hiç Açılmamış/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Eski Oyun/ }));
    const items = await screen.findAllByRole("button", { name: /^(Nadir|Yaygın)/ });
    expect(items.map((b) => b.textContent?.split("Eski")[0])).toEqual(["Nadir", "Yaygın"]);
    expect(screen.queryByRole("button", { name: /^Kilitli/ })).toBeNull();
    fireEvent.click(items[0]);
    expect(onToggle).toHaveBeenCalledWith(expect.objectContaining({ gameId: "steam:1", apiName: "R", gameName: "Eski Oyun", tier: "gold" }));
  });

  test("typing filters the game list by name", async () => {
    render(<ShowcasePicker selected={[]} onToggle={() => {}} onClose={() => {}} />);
    await screen.findByRole("button", { name: /Yeni Oyun/ });
    fireEvent.change(screen.getByLabelText("Ara"), { target: { value: "eski" } });
    expect(screen.queryByRole("button", { name: /Yeni Oyun/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Eski Oyun/ })).toBeTruthy();
  });
});
