import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { GameRow } from "../api";
import plan from "./assets/cabin.json";
import type { RoomEvents } from "./engine";
import { TrophyRoom } from "./TrophyRoom";

const room = vi.hoisted(() => ({ list: [] as unknown[], on: null as unknown, fail: false, wait: undefined as Promise<void> | undefined, view: { show: vi.fn(), face: vi.fn(), pose: vi.fn(), dispose: vi.fn() } }));
vi.mock("../store", async (orig) => ({ ...(await orig<object>()), loadGames: async () => room.list }));
vi.mock("./engine", () => ({
  openRoom: async (_: HTMLElement, on: unknown) => {
    if (room.fail) throw new Error("WebGL yok");
    await room.wait;
    room.on = on;
    return room.view;
  },
}));

const g = (id: string, at: string): GameRow => ({ gameId: id, appId: 1, name: id, unlocked: 5, total: 5, isPlatinum: true, platinumAt: at, lastPlayed: null, playtimeMinutes: 120, adult: false, headerUrl: null });
const nav = () => ({ screen: { name: "room" as const }, go: vi.fn(), back: vi.fn() });
type P = Parameters<typeof TrophyRoom>[0]["nav"];
const open = async (n = nav()) => {
  const r = render(<TrophyRoom nav={n as unknown as P} />);
  await vi.waitFor(() => expect(room.view.show).toHaveBeenCalled());
  return { n, ...r };
};
const shown = () => { const c = room.view.show.mock.calls; return (c[c.length - 1][0] as GameRow[]).map((x) => x.gameId); };
const faced = () => { const c = room.view.face.mock.calls; return c[c.length - 1][0]; };

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  room.fail = false;
  room.wait = undefined;
  room.list = [g("Eski", "2020-01-01T00:00:00Z"), g("Yeni", "2026-01-01T00:00:00Z")];
});

test("stepping up to a platinum shows its plaque, arrows move on, Escape steps back and then leaves", async () => {
  const { n } = await open();
  expect(shown()).toEqual(["Yeni", "Eski"]);
  act(() => (room.on as RoomEvents).onPick(0));
  expect(screen.getByRole("status").textContent).toContain("2. platin");
  expect(faced()).toBe(0);
  fireEvent.keyDown(window, { key: "ArrowRight" });
  expect(screen.getByRole("status").textContent).toContain("1. platin");
  expect(faced()).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "Oyuna git" }));
  expect(n.go).toHaveBeenCalledWith({ name: "game", gameId: "Eski" });
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByRole("status")).toBeNull();
  expect(faced()).toBeNull();
  expect(n.back).not.toHaveBeenCalled();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(n.back).toHaveBeenCalled();
});

test("every platinum can be reached without a mouse", async () => {
  await open();
  fireEvent.click(screen.getByRole("button", { name: "Eski" }));
  expect(faced()).toBe(1);
});

test("platinums that do not fit wait on the next shelves; stepping past the last one turns the shelves", async () => {
  const n = plan.slots.length;
  room.list = Array.from({ length: n + 2 }, (_, i) => g(`o${i}`, new Date(Date.UTC(2020, 0, 1 + n - i)).toISOString()));
  await open();
  expect(shown()).toHaveLength(n);
  fireEvent.click(screen.getByRole("button", { name: `o${n - 1}` }));
  fireEvent.keyDown(window, { key: "ArrowRight" });
  expect(shown()).toEqual([`o${n}`, `o${n + 1}`]);
  expect(faced()).toBe(0);
  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Önceki raflar" }));
  expect(shown()).toHaveLength(n);
});

test("coming back from a game returns to the same place, and leaving closes the room", async () => {
  const n = nav();
  const a = await open(n);
  act(() => (room.on as RoomEvents).onPick(1));
  a.unmount();
  expect(room.view.dispose).toHaveBeenCalledTimes(1);
  room.view.face.mockClear();
  await open(n);
  await vi.waitFor(() => expect(room.view.face).toHaveBeenCalledWith(1, true));
});

test("when 3D cannot open the room says so and the list still works", async () => {
  room.fail = true;
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  render(<TrophyRoom nav={nav() as unknown as P} />);
  expect(await screen.findByText(/Oda bu bilgisayarda açılamadı/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Yeni" }));
  expect(screen.getByRole("status").textContent).toContain("Yeni");
  log.mockRestore();
});

test("without a platinum the room says so and can still be left", async () => {
  room.list = [];
  const n = nav();
  render(<TrophyRoom nav={n as unknown as P} />);
  expect(await screen.findByText(/Henüz platin yok/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Geri" }));
  fireEvent.keyDown(window, { key: "Escape" });
  expect(n.back).toHaveBeenCalledTimes(2);
});

test("holding Escape only steps back", async () => {
  const { n } = await open();
  act(() => (room.on as RoomEvents).onPick(0));
  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent.keyDown(window, { key: "Escape", repeat: true });
  expect(n.back).not.toHaveBeenCalled();
});

test("leaving while the room is still loading closes it as soon as it opens", async () => {
  let opened = () => {};
  room.wait = new Promise<void>((f) => { opened = f; });
  const r = render(<TrophyRoom nav={nav() as unknown as P} />);
  await screen.findByRole("button", { name: "Yeni" });
  r.unmount();
  opened();
  await vi.waitFor(() => expect(room.view.dispose).toHaveBeenCalledTimes(1));
  expect(room.view.show).not.toHaveBeenCalled();
});
