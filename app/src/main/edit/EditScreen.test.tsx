import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AchCard, ProfileView } from "../api";

const card = (n: string): AchCard => ({ gameId: "steam:1", appId: 1, gameName: "Oyun", apiName: n, name: n, iconUrl: null, percent: 5, tier: "silver", points: 30, unlockedAt: null });
let profile: ProfileView = {
  personaName: "Oyuncu", avatarUrl: null, coverUrl: null, bio: "Merhaba", level: 2, levelInto: 10, levelNext: 140,
  totalPoints: 110, achievementCount: 6, platinumCount: 0, tiers: { bronze: 6, silver: 0, gold: 0 },
  showcase: [card("A"), card("B"), card("C")], recent: [], platinums: [], shelf: [], showInLeaderboard: true, sections: ["featured"], rarest: [], cards: [],
};
const saveProfile = vi.fn();
const removeMedia = vi.fn();
vi.mock("../store", () => ({ loadProfile: () => Promise.resolve(profile), loadGames: () => Promise.resolve([]), invalidate: () => {} }));
vi.mock("../api", async (orig) => ({
  ...(await orig<typeof import("../api")>()),
  api: {
    searchUnlocked: () => Promise.resolve([card("A"), card("D"), card("E")]),
    saveProfile: (e: unknown) => saveProfile(e),
    uploadMedia: vi.fn(),
    removeMedia: (k: string) => removeMedia(k),
  },
}));

import { EditScreen } from "./EditScreen";

const nav = { screen: { name: "edit" as const }, canBack: true, go: vi.fn(), back: vi.fn() };
afterEach(cleanup);

describe("EditScreen", () => {
  test("the bio stops at 160 characters", async () => {
    render(<EditScreen nav={nav} />);
    const bio = (await screen.findByLabelText("Tanıtım")) as HTMLTextAreaElement;
    fireEvent.change(bio, { target: { value: "ğ".repeat(161) } });
    expect(bio.value).toHaveLength(160);
    expect(screen.getByText("160 / 160")).toBeTruthy();
  });

  test("the showcase holds at most 4 achievements", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<EditScreen nav={nav} />);
    fireEvent.click(await screen.findByRole("button", { name: "Vitrine başarım ekle" }));
    fireEvent.change(screen.getByLabelText("Ara"), { target: { value: "x" } });
    await act(async () => { vi.advanceTimersByTime(400); });
    fireEvent.click(await screen.findByRole("button", { name: /^D/ }));
    const e = screen.getByRole("button", { name: /^E/ }) as HTMLButtonElement;
    expect(e.disabled).toBe(true);
    expect(screen.getByText("Vitrin dolu (4/4)")).toBeTruthy();
    vi.useRealTimers();
  });

  test("a failed save keeps what was typed", async () => {
    saveProfile.mockRejectedValueOnce("Profil kaydedilemedi.");
    render(<EditScreen nav={nav} />);
    const bio = (await screen.findByLabelText("Tanıtım")) as HTMLTextAreaElement;
    fireEvent.change(bio, { target: { value: "Yeni tanıtım" } });
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(screen.getByText("Profil kaydedilemedi.")).toBeTruthy());
    expect(bio.value).toBe("Yeni tanıtım");
    expect(nav.go).not.toHaveBeenCalled();
  });
});

describe("EditScreen showcases", () => {
  test("showcases are added from a list, reordered, removed, and saved in that order", async () => {
    saveProfile.mockReset().mockResolvedValue(undefined);
    render(<EditScreen nav={nav} />);
    fireEvent.click(await screen.findByRole("button", { name: "Vitrin ekle" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /En nadir başarımlarım/ }));
    fireEvent.click(screen.getByRole("button", { name: "Vitrin ekle" }));
    expect(screen.queryByRole("menuitem", { name: /En nadir başarımlarım/ })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: /Son açılanlar/ }));
    fireEvent.click(screen.getByRole("button", { name: "En nadir başarımlarım yukarı taşı" }));
    fireEvent.click(screen.getByRole("button", { name: "Son açılanlar vitrinini kaldır" }));
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(saveProfile).toHaveBeenCalled());
    expect(saveProfile.mock.calls[0][0].sections).toEqual(["rarest", "featured"]);
  });

  test("'Steam fotoğrafına dön' appears only when a custom photo is set", async () => {
    render(<EditScreen nav={nav} />);
    await screen.findByLabelText("Tanıtım");
    expect(screen.queryByRole("button", { name: "Steam fotoğrafına dön" })).toBeNull();
    cleanup();
    profile.avatarUrl = "https://avatars.steamstatic.com/a.jpg";
    render(<EditScreen nav={nav} />);
    await screen.findByLabelText("Tanıtım");
    expect(screen.queryByRole("button", { name: "Steam fotoğrafına dön" })).toBeNull();
    cleanup();
    profile.avatarUrl = "https://fqxtrauisuevupydnbjv.supabase.co/storage/v1/object/public/profile-media/u/avatar.webp?v=1";
    render(<EditScreen nav={nav} />);
    expect(await screen.findByRole("button", { name: "Steam fotoğrafına dön" })).toBeTruthy();
    profile.avatarUrl = null;
  });

  test("the add-showcase menu closes with Escape and with a click outside", async () => {
    render(<EditScreen nav={nav} />);
    const open = await screen.findByRole("button", { name: "Vitrin ekle" });
    fireEvent.click(open);
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(open);
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  test("the bio limit counts an emoji as one character and never cuts it in half", async () => {
    render(<EditScreen nav={nav} />);
    const bio = (await screen.findByLabelText("Tanıtım")) as HTMLTextAreaElement;
    fireEvent.change(bio, { target: { value: "a".repeat(159) + "🏆🏆" } });
    expect(bio.value).toBe("a".repeat(159) + "🏆");
    expect(screen.getByText("160 / 160")).toBeTruthy();
  });

  test("a saved step is not repeated after a later step fails, and nothing can change while saving", async () => {
    profile.coverUrl = "https://x.supabase.co/storage/v1/object/public/profile-media/u/cover.webp?v=1";
    removeMedia.mockReset().mockResolvedValue(undefined);
    let fail: (e: string) => void = () => {};
    saveProfile.mockReset().mockReturnValueOnce(new Promise((_, no) => { fail = no; })).mockResolvedValue(undefined);
    render(<EditScreen nav={nav} />);
    fireEvent.click(await screen.findByRole("button", { name: "Kaldır" }));
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(saveProfile).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText("Tanıtım").matches(":disabled")).toBe(true);
    await act(async () => fail("Olmadı."));
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(saveProfile).toHaveBeenCalledTimes(2));
    expect(removeMedia).toHaveBeenCalledTimes(1);
    profile.coverUrl = null;
  });

  test("untouched showcases are not sent, so one added meanwhile is not overwritten", async () => {
    saveProfile.mockReset().mockResolvedValue(undefined);
    render(<EditScreen nav={nav} />);
    fireEvent.click(await screen.findByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(saveProfile).toHaveBeenCalledTimes(1));
    expect(saveProfile.mock.calls[0][0].sections).toBeUndefined();
  });

  test("a showcase added by a newer version survives a save from this one", async () => {
    saveProfile.mockReset().mockResolvedValue(undefined);
    profile.newerSections = ["yeni-tur"];
    render(<EditScreen nav={nav} />);
    fireEvent.click(await screen.findByRole("button", { name: "Vitrin ekle" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Son açılanlar/ }));
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(saveProfile).toHaveBeenCalledWith(expect.objectContaining({ sections: ["featured", "recent", "yeni-tur"] })));
    delete profile.newerSections;
  });
});

describe("EditScreen platinum shelf", () => {
  const game = (n: number) => ({ gameId: `steam:${n}`, appId: n, name: `Oyun ${n}`, adult: false, headerUrl: null });
  const before = profile;
  afterEach(() => { profile = before; });

  test("games are picked for the shelf, at most 5, and saved in the picked order", async () => {
    saveProfile.mockReset().mockResolvedValue(undefined);
    profile = { ...before, sections: ["platinums"], platinums: [1, 2, 3, 4, 5, 6, 7].map(game) };
    render(<EditScreen nav={nav} />);
    expect(await screen.findByText(/Oyun seçmedin/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Rafa oyun ekle" }));
    const pick = (n: number) => screen.getByRole("button", { name: new RegExp(`^Oyun ${n}(?! raftan)`) }) as HTMLButtonElement;
    for (const n of [7, 2, 3, 4, 1]) fireEvent.click(pick(n));
    expect(pick(5).disabled).toBe(true);
    fireEvent.click(pick(3));
    fireEvent.change(screen.getByLabelText("Ara"), { target: { value: "oyun 6" } });
    expect(screen.queryByRole("button", { name: /^Oyun 5/ })).toBeNull();
    fireEvent.click(pick(6));
    fireEvent.click(screen.getByRole("button", { name: "Tamam" }));
    fireEvent.click(screen.getByRole("button", { name: "Oyun 2 raftan çıkar" }));
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(saveProfile).toHaveBeenCalled());
    expect(saveProfile.mock.calls[0][0].shelf).toEqual(["steam:7", "steam:4", "steam:1", "steam:6"]);
  });

  test("an untouched shelf is not sent; an emptied one is", async () => {
    saveProfile.mockReset().mockResolvedValue(undefined);
    profile = { ...before, sections: ["platinums"], platinums: [1, 2].map(game), shelf: ["steam:2", "steam:99"] };
    const first = render(<EditScreen nav={nav} />);
    fireEvent.change(await screen.findByLabelText("Tanıtım"), { target: { value: "Yeni" } });
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(saveProfile).toHaveBeenCalledTimes(1));
    expect(saveProfile.mock.calls[0][0].shelf).toBeUndefined();
    first.unmount();
    render(<EditScreen nav={nav} />);
    fireEvent.click(await screen.findByRole("button", { name: "Oyun 2 raftan çıkar" }));
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(saveProfile).toHaveBeenCalledTimes(2));
    expect(saveProfile.mock.calls[1][0].shelf).toEqual([]);
  });
});
