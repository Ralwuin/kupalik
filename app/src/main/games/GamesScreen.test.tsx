import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { GameRow } from "../api";

const row = (appId: number, name: string, unlocked: number, total: number): GameRow => ({
  gameId: `steam:${appId}`, appId, name, unlocked, total, isPlatinum: total > 0 && unlocked === total, lastPlayed: null, playtimeMinutes: 0, adult: false, headerUrl: null,
});
let load: () => Promise<GameRow[]> = () => Promise.resolve([row(1, "Bitmiş Oyun", 4, 4), row(2, "Yarım Oyun", 2, 10), row(3, "Başarımsız Oyun", 0, 0)]);
vi.mock("../store", () => ({ loadGames: () => load() }));
const setGameHidden = vi.fn();
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), api: { setGameHidden: (...a: unknown[]) => setGameHidden(...a) } }));

import { GamesScreen } from "./GamesScreen";
import type { Nav, Screen } from "../nav";
import { RevContext } from "../rev";

const nav = (s: Screen): Nav => ({ screen: s, canBack: false, go: vi.fn(), back: vi.fn() });
afterEach(cleanup);

describe("GamesScreen", () => {
  test("the platinum cup and the full light are only for a finished game", async () => {
    render(<GamesScreen nav={nav({ name: "games" })} />);
    const done = (await screen.findByText("Bitmiş Oyun")).closest("button")!;
    expect(done.querySelector('[aria-label="Platin alındı"]')).toBeTruthy();
    const half = screen.getByText("Yarım Oyun").closest("button")!;
    expect(half.querySelector('[aria-label="Platin alındı"]')).toBeNull();
    expect(half.textContent).toContain("2/10");
    expect(half.textContent).toContain("8 başarım kaldı");
    const lit = (b: HTMLElement) => b.querySelector<HTMLElement>(".lit")!.style.getPropertyValue("--p");
    expect([lit(done), lit(half)]).toEqual(["1", "0.2"]);
    expect(screen.getByText("Başarımsız Oyun").closest("button")!.textContent).toContain("Başarımı yok");
  });

  test("search, sorting and filter are kept when coming back from a game, and fresh from the menu", async () => {
    const s: Screen = { name: "games" };
    const first = render(<GamesScreen nav={nav(s)} />);
    fireEvent.change(await screen.findByLabelText("Oyun ara"), { target: { value: "oyun" } });
    fireEvent.click(screen.getByRole("button", { name: "Ad" }));
    fireEvent.click(screen.getByRole("button", { name: "Platinler" }));
    first.unmount();
    const again = render(<GamesScreen nav={nav(s)} />);
    expect(((await screen.findByLabelText("Oyun ara")) as HTMLInputElement).value).toBe("oyun");
    expect(screen.getByRole("button", { name: "Ad" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText("Yarım Oyun")).toBeNull();
    again.unmount();
    render(<GamesScreen nav={nav({ name: "games" })} />);
    expect(((await screen.findByLabelText("Oyun ara")) as HTMLInputElement).value).toBe("");
    expect(screen.getByText("Yarım Oyun")).toBeTruthy();
  });

  test("a game can be hidden from the list, found under Gizlenenler and shown again", async () => {
    setGameHidden.mockResolvedValue(undefined);
    render(<GamesScreen nav={nav({ name: "games" })} />);
    await screen.findByText("Yarım Oyun");
    expect(screen.queryByRole("button", { name: /Gizlenenler/ })).toBeNull(); // gizli oyun yokken kalabalık etmez
    fireEvent.click(screen.getByRole("button", { name: "Yarım Oyun, profilden gizle" }));
    expect(setGameHidden).toHaveBeenLastCalledWith("steam:2", true);
    expect(screen.queryByText("Yarım Oyun")).toBeNull();
    expect(screen.getByPlaceholderText("2 oyunda ara")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Gizlenenler/ }));
    expect(screen.queryByText("Bitmiş Oyun")).toBeNull();
    const show = () => screen.getByRole("button", { name: "Yarım Oyun, profilde göster" }) as HTMLButtonElement;
    await waitFor(() => expect(show().disabled).toBe(false));
    fireEvent.click(show());
    expect(setGameHidden).toHaveBeenLastCalledWith("steam:2", false);
    expect(screen.getByText("Gizlediğin oyun yok.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Gizlenenler/ }));
    expect(screen.getByText("Yarım Oyun")).toBeTruthy();
  });

  test("a game that could not be hidden stays in the list and says why", async () => {
    setGameHidden.mockRejectedValue("İnternet bağlantısı yok.");
    render(<GamesScreen nav={nav({ name: "games" })} />);
    fireEvent.click(await screen.findByRole("button", { name: "Yarım Oyun, profilden gizle" }));
    expect((await screen.findByRole("alert")).textContent).toContain("İnternet bağlantısı yok.");
    expect(screen.getByText("Yarım Oyun")).toBeTruthy();
  });

  test("while a game is being hidden it cannot be shown again, so the answers cannot cross", async () => {
    let done: () => void = () => {};
    setGameHidden.mockReturnValue(new Promise<void>((r) => { done = r; }));
    render(<GamesScreen nav={nav({ name: "games" })} />);
    fireEvent.click(await screen.findByRole("button", { name: "Yarım Oyun, profilden gizle" }));
    fireEvent.click(screen.getByRole("button", { name: /Gizlenenler/ }));
    const show = () => screen.getByRole("button", { name: "Yarım Oyun, profilde göster" }) as HTMLButtonElement;
    expect(show().disabled).toBe(true);
    await act(async () => done());
    expect(show().disabled).toBe(false);
  });

  test("a refreshed list wins over what was pressed here before", async () => {
    setGameHidden.mockResolvedValue(undefined);
    const still = nav({ name: "games" });
    const screenAt = (rev: number) => <RevContext.Provider value={rev}><GamesScreen nav={still} /></RevContext.Provider>;
    const { rerender } = render(screenAt(1));
    fireEvent.click(await screen.findByRole("button", { name: "Yarım Oyun, profilden gizle" }));
    await act(async () => {});
    expect(screen.queryByText("Yarım Oyun")).toBeNull();
    rerender(screenAt(2)); // başka bir yerden yeniden gösterilmiş
    await screen.findByText("Yarım Oyun");
  });

  test("hiding with the keyboard moves the focus to the next game", async () => {
    setGameHidden.mockResolvedValue(undefined);
    render(<GamesScreen nav={nav({ name: "games" })} />);
    await screen.findByText("Yarım Oyun");
    const buttons = () => screen.getAllByRole("button", { name: /profilden gizle$/ });
    const second = buttons()[1].getAttribute("aria-label");
    buttons()[0].focus();
    fireEvent.click(buttons()[0]);
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe(second));
  });
});
