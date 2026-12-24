import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { SettingsView } from "../api";

const base: SettingsView = { notifications: true, sound: true, volume: 0.7, autostart: true, showInLeaderboard: true };
const calls = { setSettings: vi.fn(), setLeaderboardVisible: vi.fn(), signOut: vi.fn() };
vi.mock("../store", () => ({ loadProfile: () => Promise.resolve({ personaName: "Oyuncu" }) }));
vi.mock("../api", async (orig) => ({
  ...(await orig<typeof import("../api")>()),
  api: {
    settings: () => Promise.resolve({ ...base }),
    appInfo: () => Promise.resolve({ version: "0.2.0", update: "upToDate" }),
    setSettings: (v: SettingsView) => calls.setSettings(v),
    setLeaderboardVisible: (v: boolean) => calls.setLeaderboardVisible(v),
    signOut: () => calls.signOut(),
    previewSound: () => Promise.resolve(),
  },
}));

import { SettingsScreen } from "./SettingsScreen";

const nav = { screen: { name: "settings" as const }, canBack: false, go: vi.fn(), back: vi.fn() };
beforeEach(() => {
  calls.setSettings.mockReset().mockResolvedValue(undefined);
  calls.setLeaderboardVisible.mockReset().mockResolvedValue(undefined);
  calls.signOut.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

describe("SettingsScreen", () => {
  test("hiding from the leaderboard sends showInLeaderboard false", async () => {
    render(<SettingsScreen nav={nav} />);
    const sw = await screen.findByRole("switch", { name: "Sıralamada görünme" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    await waitFor(() => expect(calls.setLeaderboardVisible).toHaveBeenCalledWith(false));
    expect(sw.getAttribute("aria-checked")).toBe("true");
  });

  test("a failed save puts the switch back and says why", async () => {
    calls.setSettings.mockRejectedValueOnce("Ayar kaydedilemedi.");
    render(<SettingsScreen nav={nav} />);
    const sw = await screen.findByRole("switch", { name: "Ses" });
    fireEvent.click(sw);
    await waitFor(() => expect(screen.getByText("Ayar kaydedilemedi.")).toBeTruthy());
    expect(sw.getAttribute("aria-checked")).toBe("true");
  });

  test("signing out asks first", async () => {
    render(<SettingsScreen nav={nav} />);
    fireEvent.click(await screen.findByRole("button", { name: "Çıkış yap" }));
    expect(calls.signOut).not.toHaveBeenCalled();
    expect(screen.getByText(/Emin misin\?/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
    expect(calls.signOut).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Çıkış yap" }));
    fireEvent.click(screen.getByRole("button", { name: "Evet, çıkış yap" }));
    await waitFor(() => expect(calls.signOut).toHaveBeenCalledTimes(1));
  });

  test("a delayed volume save does not undo a switch changed meanwhile", async () => {
    render(<SettingsScreen nav={nav} />);
    fireEvent.change(await screen.findByLabelText("Ses seviyesi"), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("switch", { name: "Windows ile başlat" }));
    await waitFor(() => expect(calls.setSettings).toHaveBeenCalledTimes(2));
    expect(calls.setSettings.mock.calls[1][0]).toMatchObject({ volume: 0.2, autostart: false });
  });

  test("a failed leaderboard save leaves the other settings alone", async () => {
    let fail: (e: string) => void = () => {};
    calls.setLeaderboardVisible.mockReturnValueOnce(new Promise((_, no) => { fail = no; }));
    render(<SettingsScreen nav={nav} />);
    fireEvent.click(await screen.findByRole("switch", { name: "Sıralamada görünme" }));
    fireEvent.click(screen.getByRole("switch", { name: "Ses" }));
    fail("Olmadı.");
    await screen.findByText("Olmadı.");
    expect(screen.getByRole("switch", { name: "Ses" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("switch", { name: "Sıralamada görünme" }).getAttribute("aria-checked")).toBe("false");
  });

  test("quick leaderboard changes are sent one after the other", async () => {
    let finish: () => void = () => {};
    calls.setLeaderboardVisible.mockReturnValueOnce(new Promise<void>((ok) => { finish = ok; }));
    render(<SettingsScreen nav={nav} />);
    const sw = await screen.findByRole("switch", { name: "Sıralamada görünme" });
    fireEvent.click(sw);
    fireEvent.click(sw);
    await waitFor(() => expect(calls.setLeaderboardVisible).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.setLeaderboardVisible).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(calls.setLeaderboardVisible).toHaveBeenCalledTimes(2));
    expect(calls.setLeaderboardVisible.mock.calls.map((c) => c[0])).toEqual([false, true]);
  });

  test("an old failed volume save does not pull the slider back while it is moving", async () => {
    let fail: (e: string) => void = () => {};
    calls.setSettings.mockReturnValueOnce(new Promise((_, no) => { fail = no; }));
    render(<SettingsScreen nav={nav} />);
    const slider = (await screen.findByLabelText("Ses seviyesi")) as HTMLInputElement;
    fireEvent.change(slider, { target: { value: "20" } });
    await waitFor(() => expect(calls.setSettings).toHaveBeenCalledTimes(1));
    fireEvent.change(slider, { target: { value: "60" } });
    fail("Olmadı.");
    await screen.findByText("Olmadı.");
    expect(slider.value).toBe("60");
  });
});
