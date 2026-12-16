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
});
