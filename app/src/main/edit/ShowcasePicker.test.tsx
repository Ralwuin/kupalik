import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { AchCard, GameDetail, GameRow } from "../api";

const row = (appId: number, name: string, unlocked: number, lastPlayed: string | null): GameRow => ({
  gameId: `steam:${appId}`, appId, name, unlocked, total: 10, isPlatinum: false, lastPlayed, playtimeMinutes: 0, adult: false, headerUrl: null,
});
const games = [row(1, "Eski Oyun", 4, "2014-05-01T00:00:00Z"), row(2, "Yeni Oyun", 2, "2026-12-01T00:00:00Z"), row(3, "Hiç Açılmamış", 0, null), { ...row(4, "Gizli Oyun", 3, null), hidden: true }];
const detail: GameDetail = {
  game: games[0], tiers: { bronze: 1, silver: 0, gold: 1 },
  achievements: [
    { apiName: "C", name: "Yaygın", description: "", hidden: false, iconUrl: null, iconGrayUrl: null, percent: 60, tier: "bronze", points: 15, unlockedAt: "2014-05-01T00:00:00Z" },
    { apiName: "R", name: "Nadir", description: "", hidden: false, iconUrl: null, iconGrayUrl: null, percent: 0.9, tier: "gold", points: 158, unlockedAt: "2014-05-02T00:00:00Z" },
    { apiName: "L", name: "Kilitli", description: "", hidden: false, iconUrl: null, iconGrayUrl: null, percent: 1, tier: "gold", points: 150, unlockedAt: null },
  ],
};
vi.mock("../store", () => ({ loadGames: () => Promise.resolve(games) }));
let searchImpl: (q: string) => Promise<AchCard[]> = () => Promise.resolve([]);
vi.mock("../api", async (orig) => ({
  ...(await orig<typeof import("../api")>()),
  api: { game: () => Promise.resolve(detail), searchUnlocked: (q: string) => searchImpl(q) },
}));

import { ShowcasePicker } from "./ShowcasePicker";

afterEach(cleanup);

describe("ShowcasePicker", () => {
  test("old achievements are reachable through the game list", async () => {
    const onToggle = vi.fn();
    render(<ShowcasePicker selected={[]} onToggle={onToggle} onClose={() => {}} />);
    expect(await screen.findByRole("button", { name: /Yeni Oyun/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Hiç Açılmamış/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Gizli Oyun/ })).toBeNull();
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

  test("a slow, older search result never replaces a newer one", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const ach = (name: string): AchCard => ({ gameId: "steam:1", appId: 1, gameName: "Oyun", apiName: name, name, iconUrl: null, percent: 5, tier: "silver", points: 30, unlockedAt: null });
    let releaseOld: (v: AchCard[]) => void = () => {};
    searchImpl = (q) => (q === "es" ? new Promise((r) => { releaseOld = r; }) : Promise.resolve([ach("Yeni Sonuç")]));
    render(<ShowcasePicker selected={[]} onToggle={() => {}} onClose={() => {}} />);
    await screen.findByRole("button", { name: /Yeni Oyun/ });
    fireEvent.change(screen.getByLabelText("Ara"), { target: { value: "es" } });
    await act(async () => { vi.advanceTimersByTime(400); });
    fireEvent.change(screen.getByLabelText("Ara"), { target: { value: "esk" } });
    await act(async () => { vi.advanceTimersByTime(400); });
    expect(await screen.findByRole("button", { name: /^Yeni Sonuç/ })).toBeTruthy();
    await act(async () => { releaseOld([ach("Eski Sonuç")]); });
    expect(screen.queryByRole("button", { name: /^Eski Sonuç/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Yeni Sonuç/ })).toBeTruthy();
    vi.useRealTimers();
    searchImpl = () => Promise.resolve([]);
  });

  test("Escape first goes back to the game list, then closes", async () => {
    const onClose = vi.fn();
    render(<ShowcasePicker selected={[]} onToggle={() => {}} onClose={onClose} />);
    fireEvent.click(await screen.findByRole("button", { name: /Eski Oyun/ }));
    await screen.findByRole("button", { name: /^Nadir/ });
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(await screen.findByRole("button", { name: /Yeni Oyun/ }), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("does not claim there is no result before the search has answered", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<ShowcasePicker selected={[]} onToggle={() => {}} onClose={() => {}} />);
    await screen.findByRole("button", { name: /Yeni Oyun/ });
    fireEvent.change(screen.getByLabelText("Ara"), { target: { value: "zzz" } });
    expect(screen.getByText("Aranıyor…")).toBeTruthy();
    expect(screen.queryByText(/Eşleşen oyun/)).toBeNull();
    await act(async () => { vi.advanceTimersByTime(400); });
    expect(screen.getByText(/Eşleşen oyun/)).toBeTruthy();
    vi.useRealTimers();
  });

  test("an old search error disappears with the next search", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    searchImpl = () => Promise.reject("Arama olmadı.");
    render(<ShowcasePicker selected={[]} onToggle={() => {}} onClose={() => {}} />);
    await screen.findByRole("button", { name: /Yeni Oyun/ });
    fireEvent.change(screen.getByLabelText("Ara"), { target: { value: "es" } });
    await act(async () => { vi.advanceTimersByTime(400); });
    expect(screen.getByText("Arama olmadı.")).toBeTruthy();
    searchImpl = () => Promise.resolve([]);
    fireEvent.change(screen.getByLabelText("Ara"), { target: { value: "esk" } });
    expect(screen.queryByText("Arama olmadı.")).toBeNull();
    vi.useRealTimers();
  });
});
