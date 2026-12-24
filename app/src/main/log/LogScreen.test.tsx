import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { LogRow } from "../api";

const row = (i: number, p: Partial<LogRow> = {}): LogRow => ({
  gameId: `steam:${i}`, gameName: `Oyun ${i}`, apiName: `A${i}`, name: `Başarım ${i}`, description: `Tarif ${i}`, hidden: false, iconUrl: null, iconGrayUrl: null,
  percent: 10, tier: "silver", points: 47, unlockedAt: "2026-01-01T00:00:00Z", ...p,
});
const unlockLog = vi.fn();
const locked = vi.fn();
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), api: { unlockLog: (...a: unknown[]) => unlockLog(...a), locked: (...a: unknown[]) => locked(...a) } }));

import { LogScreen } from "./LogScreen";

const nav = (tab?: "locked") => ({ screen: { name: "log" as const, tab }, canBack: false, go: vi.fn(), back: vi.fn() });
beforeEach(() => {
  unlockLog.mockReset().mockResolvedValue([row(1)]);
  locked.mockReset().mockResolvedValue([row(2, { unlockedAt: null }), row(3, { unlockedAt: null, hidden: true })]);
});
afterEach(cleanup);

describe("LogScreen", () => {
  test("lists what you unlocked and opens the game from its name", async () => {
    const n = nav();
    render(<LogScreen nav={n} />);
    await screen.findByText("Başarım 1");
    expect(unlockLog).toHaveBeenCalledWith(null, false, 0);
    fireEvent.click(screen.getByRole("button", { name: "Oyun 1" }));
    expect(n.go).toHaveBeenCalledWith({ name: "game", gameId: "steam:1" });
    expect(document.body.textContent).not.toMatch(/puan/i);
  });

  test("the cup and rarity choices ask for a new list", async () => {
    render(<LogScreen nav={nav()} />);
    await screen.findByText("Başarım 1");
    fireEvent.click(screen.getByRole("button", { name: "Altın" }));
    await waitFor(() => expect(unlockLog).toHaveBeenLastCalledWith("gold", false, 0));
    fireEvent.click(screen.getByRole("button", { name: "En nadir" }));
    await waitFor(() => expect(unlockLog).toHaveBeenLastCalledWith("gold", true, 0));
    fireEvent.click(screen.getByRole("button", { name: "Altın" }));
    await waitFor(() => expect(unlockLog).toHaveBeenLastCalledWith(null, true, 0));
  });

  test("what is left comes easiest first and keeps hidden ones covered", async () => {
    render(<LogScreen nav={nav("locked")} />);
    await screen.findByText("Başarım 2");
    expect(locked).toHaveBeenCalledWith(false, 0);
    expect(screen.queryByText("Başarım 3")).toBeNull();
    expect(screen.getByText("Gizli başarım")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Altın" })).toBeNull();
  });

  test("more rows are added below, without asking for the first page again", async () => {
    unlockLog.mockImplementation((_t, _r, page: number) => Promise.resolve(page === 0 ? Array.from({ length: 50 }, (_, i) => row(i)) : [row(99)]));
    render(<LogScreen nav={nav()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Daha fazla göster" }));
    await screen.findByText("Başarım 99");
    expect(screen.getByText("Başarım 0")).toBeTruthy();
    expect(unlockLog.mock.calls.filter((c) => c[2] === 0)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Daha fazla göster" })).toBeNull();
  });

  test("an old answer never shows under a new choice", async () => {
    render(<LogScreen nav={nav()} />);
    await screen.findByText("Başarım 1");
    locked.mockReturnValue(new Promise(() => {}));
    fireEvent.click(screen.getByRole("button", { name: "Kalanlar" }));
    expect(screen.queryByText("Başarım 1")).toBeNull();
    expect(screen.getByRole("img", { name: "Yükleniyor" })).toBeTruthy();
  });

  test("when loading more fails the rows stay and it can be tried again", async () => {
    unlockLog.mockImplementation((_t, _r, page: number) => (page === 0 ? Promise.resolve(Array.from({ length: 50 }, (_, i) => row(i))) : Promise.reject("İnternet yok.")));
    render(<LogScreen nav={nav()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Daha fazla göster" }));
    await screen.findByText(/Yenilenemedi/);
    expect(screen.getByText("Başarım 0")).toBeTruthy();
    unlockLog.mockResolvedValue([row(99)]);
    fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" }));
    await screen.findByText("Başarım 99");
  });

  test("a row that moved to the next page is not shown twice", async () => {
    unlockLog.mockImplementation((_t, _r, page: number) => Promise.resolve(page === 0 ? Array.from({ length: 50 }, (_, i) => row(i)) : [row(49), row(50)]));
    render(<LogScreen nav={nav()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Daha fazla göster" }));
    await screen.findByText("Başarım 50");
    expect(screen.getAllByText("Başarım 49")).toHaveLength(1);
  });

  test("coming back returns to the same place, once the rows are there", async () => {
    const n = nav();
    const first = render(<div className="main"><LogScreen nav={n} /></div>);
    await screen.findByText("Başarım 1");
    const main = first.container.querySelector<HTMLElement>(".main")!;
    main.scrollTop = 700;
    fireEvent.scroll(main);
    first.unmount();
    const rowsWhenMoved: number[] = [];
    const again = document.createElement("div");
    again.className = "main";
    Object.defineProperty(again, "scrollTop", { get: () => 0, set: (v: number) => { if (v === 700) rowsWhenMoved.push(again.querySelectorAll(".aline").length); } });
    document.body.append(again);
    render(<LogScreen nav={n} />, { container: again });
    await screen.findByText("Başarım 1");
    expect(rowsWhenMoved).toEqual([1]);
  });

  test("an unlock without a real date does not claim 1970", async () => {
    unlockLog.mockResolvedValue([row(1, { unlockedAt: "1970-01-01T00:00:00Z" })]);
    render(<LogScreen nav={nav()} />);
    await screen.findByText("Tarihi bilinmiyor");
    expect(document.body.textContent).not.toMatch(/1970/);
  });
});
