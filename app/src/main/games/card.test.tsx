import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AchRow, GameRow } from "../api";

const saveCard = vi.fn();
const draw = vi.fn();
const put = vi.fn();
const profile = vi.fn();
const invalidate = vi.fn();
const games = vi.fn();
vi.mock("../store", () => ({ loadGames: () => games(), loadProfile: (force?: boolean) => profile(force), invalidate: () => invalidate() }));
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), api: { saveCard: (...a: unknown[]) => saveCard(...a), setPlatinumCard: (...a: unknown[]) => put(...a) } }));
vi.mock("./card", async (orig) => ({ ...(await orig<typeof import("./card")>()), loadArt: () => Promise.resolve(null), drawCard: (...a: unknown[]) => draw(...a) }));

import { cardFacts, cardOf, platinumNo, wrap } from "./card";
import { PlatinumCard } from "./PlatinumCard";

const game: GameRow = { gameId: "steam:5", appId: 5, name: "Örnek Oyun", unlocked: 3, total: 3, isPlatinum: true, platinumAt: "2026-01-04T05:00:00Z", lastPlayed: null, playtimeMinutes: 90, adult: false, headerUrl: null };
const ach = (apiName: string, percent: number | null, unlockedAt: string | null): AchRow =>
  ({ apiName, name: apiName, description: "", hidden: false, iconUrl: null, iconGrayUrl: null, percent, tier: "bronze", points: 1, unlockedAt });

describe("cardFacts", () => {
  test("date, time to platinum, playtime and which platinum it is", () => {
    const list = [ach("A", 40, "2026-01-01T00:00:00Z"), ach("B", 2, "2026-01-04T05:00:00Z")];
    expect(cardFacts({ ...cardOf(game, list), no: 1 })).toEqual([
      ["Platin tarihi", "4 Ocak 2026"], ["İlk başarımdan platine", "3 gün 5 saat"], ["Oynama süresi", "2 saat"], ["Kaçıncı platinim", "1. platin"],
    ]);
  });

  test("what is not known is left out instead of being made up", () => {
    const old = "1970-01-01T00:00:00Z";
    const g = { ...game, platinumAt: old, playtimeMinutes: 0 };
    expect(cardFacts({ ...cardOf(g, [ach("A", null, old)]), no: null })).toEqual([]);
    expect(cardFacts({ ...cardOf({ ...game, platinumAt: null, playtimeMinutes: 0 }, []), no: null })).toEqual([]);
  });

  test("the order counts earlier platinums, without hidden games, and is not guessed", () => {
    const other = (gameId: string, platinumAt: string | null, more = {}) => ({ ...game, gameId, platinumAt, ...more });
    const rows = [other("a", "2020-05-01T00:00:00Z"), game, other("b", "2027-01-01T00:00:00Z"), other("c", "2021-01-01T00:00:00Z", { hidden: true }), other("d", null, { isPlatinum: false })];
    expect(platinumNo(game.gameId, rows)).toBe(2);
    expect(platinumNo("c", rows)).toBeNull();
    expect(platinumNo(game.gameId, [...rows, other("e", null)])).toBeNull();
  });
});

describe("wrap", () => {
  const m = (s: string) => s.length;
  test("breaks at words, and shortens what does not fit", () => {
    expect(wrap("Total War ROME", 10, 3, m)).toEqual(["Total War", "ROME"]);
    expect(wrap("bir iki üç dört beş", 7, 2, m)).toEqual(["bir iki", "üç dör…"]);
    expect(wrap("Uzunbirkelime", 6, 2, m)).toEqual(["Uzunb…"]);
    expect(wrap("Kısa", 10, 1, m)).toEqual(["Kısa"]);
  });
});

describe("PlatinumCard", () => {
  const write = vi.fn();
  beforeEach(() => {
    draw.mockReset().mockResolvedValue(new Blob(["png"], { type: "image/png" }));
    games.mockReset().mockRejectedValue("çevrimdışı");
    put.mockReset().mockResolvedValue(undefined);
    profile.mockReset().mockResolvedValue({ personaName: "Oyuncu", cards: [] });
    write.mockReset().mockResolvedValue(undefined);
    saveCard.mockReset().mockResolvedValue(undefined);
    URL.createObjectURL = () => "blob:kart";
    URL.revokeObjectURL = () => {};
    vi.stubGlobal("ClipboardItem", class { constructor(public items: Record<string, Blob>) {} });
    Object.defineProperty(navigator, "clipboard", { value: { write }, configurable: true });
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  const ready = async () => {
    render(<PlatinumCard game={cardOf(game, [])} onClose={() => {}} />);
    await screen.findByRole("img", { name: "Örnek Oyun platin kartı, Platin tarihi: 4 Ocak 2026, Oynama süresi: 2 saat" });
  };

  test("one press copies the picture", async () => {
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Kopyala" }));
    await screen.findByRole("button", { name: "Kopyalandı" });
    expect(write.mock.calls[0][0][0].items["image/png"].type).toBe("image/png");
  });

  test("the note is drawn on the card, and an outdated card cannot be shared", async () => {
    await ready();
    const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
    fireEvent.click(button("Kopyala"));
    await screen.findByRole("button", { name: "Kopyalandı" });
    const noted = new Blob(["notlu"], { type: "image/png" });
    draw.mockResolvedValue(noted);
    fireEvent.change(screen.getByLabelText("Karttaki notun"), { target: { value: "  Bir daha asla " } });
    expect(button("Kopyala").disabled).toBe(true);
    expect(button("İndir").disabled).toBe(true);
    await waitFor(() => expect(button("Kopyala").disabled).toBe(false));
    expect(draw.mock.lastCall![4]).toBe("Bir daha asla");
    fireEvent.click(button("Kopyala"));
    await screen.findByRole("button", { name: "Kopyalandı" });
    expect(write.mock.lastCall![0][0].items["image/png"]).toBe(noted);
  });

  test("when copying is refused it says so and saving still works", async () => {
    write.mockRejectedValue(new Error("NotAllowed"));
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Kopyala" }));
    expect((await screen.findByRole("alert")).textContent).toContain("kopyalanamadı");
    fireEvent.click(screen.getByRole("button", { name: "İndir" }));
    await waitFor(() => expect(saveCard).toHaveBeenCalledWith("Örnek Oyun", expect.any(Uint8Array)));
  });

  const typeNote = (value: string) => fireEvent.change(screen.getByLabelText("Karttaki notun"), { target: { value } });

  test("the card goes to the profile with its note, is renewed and taken off", async () => {
    const changed = vi.fn();
    render(<PlatinumCard game={cardOf(game, [])} onChanged={changed} onClose={() => {}} />);
    await screen.findByRole("button", { name: "Vitrine ekle" });
    typeNote("Bir daha asla ");
    fireEvent.click(screen.getByRole("button", { name: "Vitrine ekle" }));
    await screen.findByRole("button", { name: "Vitrinden çıkar" });
    expect(put).toHaveBeenLastCalledWith("steam:5", "Bir daha asla");
    expect(invalidate).toHaveBeenCalled();
    expect(changed).toHaveBeenCalledTimes(1);
    typeNote("Belki");
    fireEvent.click(screen.getByRole("button", { name: "Vitrini güncelle" }));
    await waitFor(() => expect(put).toHaveBeenLastCalledWith("steam:5", "Belki"));
    fireEvent.click(await screen.findByRole("button", { name: "Vitrinden çıkar" }));
    await waitFor(() => expect(put).toHaveBeenLastCalledWith("steam:5", null));
    await screen.findByRole("button", { name: "Vitrine ekle" });
  });

  test("a card already on the profile opens with its last note; a refusal is said and changes nothing", async () => {
    profile.mockResolvedValue({ personaName: "Oyuncu", cards: [{ ...cardOf(game, []), no: 1, note: "Eski not" }] });
    put.mockRejectedValue("Vitrinde en çok 6 kart durur.");
    render(<PlatinumCard game={cardOf(game, [])} onClose={() => {}} />);
    await screen.findByDisplayValue("Eski not");
    fireEvent.click(screen.getByRole("button", { name: "Vitrinden çıkar" }));
    expect((await screen.findByRole("alert")).textContent).toContain("en çok 6");
    expect(profile).toHaveBeenLastCalledWith(true); // belirsiz hatadan sonra sunucudaki hal sorulur
    expect(screen.getByRole("button", { name: "Vitrinden çıkar" })).toBeTruthy();
  });

  test("a card that could not be drawn says so and offers nothing to copy", async () => {
    draw.mockRejectedValue(new Error("canvas"));
    render(<PlatinumCard game={cardOf(game, [])} onClose={() => {}} />);
    expect((await screen.findByRole("alert")).textContent).toContain("hazırlanamadı");
    expect((screen.getByRole("button", { name: "Kopyala" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
