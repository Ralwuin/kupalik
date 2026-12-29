import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { GameRow } from "../api";
import { TrophyRoom } from "./TrophyRoom";

const rows = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("../store", async (orig) => ({ ...(await orig<object>()), loadGames: async () => rows.list }));

const g = (id: string, at: string): GameRow => ({ gameId: id, appId: 1, name: id, unlocked: 5, total: 5, isPlatinum: true, platinumAt: at, lastPlayed: null, playtimeMinutes: 120, adult: false, headerUrl: null });
const nav = () => ({ screen: { name: "room" as const }, go: vi.fn(), back: vi.fn() });
type P = Parameters<typeof TrophyRoom>[0]["nav"];

afterEach(cleanup);
beforeEach(() => {
  rows.list = [g("Eski", "2020-01-01T00:00:00Z"), g("Yeni", "2026-01-01T00:00:00Z")];
});

test("stepping up to a platinum shows its plaque, arrows move on, Escape steps back and then leaves", async () => {
  const n = nav();
  render(<TrophyRoom nav={n as unknown as P} />);
  fireEvent.click(await screen.findByRole("button", { name: "Yeni" }));
  expect(screen.getByRole("status").textContent).toContain("2. platin");
  fireEvent.keyDown(window, { key: "ArrowRight" });
  expect(screen.getByRole("status").textContent).toContain("1. platin");
  fireEvent.click(screen.getByRole("button", { name: "Oyuna git" }));
  expect(n.go).toHaveBeenCalledWith({ name: "game", gameId: "Eski" });
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByRole("status")).toBeNull();
  expect(n.back).not.toHaveBeenCalled();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(n.back).toHaveBeenCalled();
});

test("without a platinum the room says so", async () => {
  rows.list = [];
  render(<TrophyRoom nav={nav() as unknown as P} />);
  expect(await screen.findByText(/Henüz platin yok/)).toBeTruthy();
});
