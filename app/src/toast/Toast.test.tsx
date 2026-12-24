import { describe, expect, test } from "vitest";
import { render } from "@testing-library/react";
import { Toast, type ToastPayload } from "./Toast";

const base: ToastPayload = { kind: "unlock", appId: 1, tier: "gold", title: "Nadir", description: "Açıklama", iconUrl: null, gameName: "Oyun", percent: 2, points: 101, levelUp: null, extraCount: null };
const show = (p: Partial<ToastPayload>) => render(<Toast p={{ ...base, ...p }} leaving={false} />).container;

describe("Toast", () => {
  test("the unlock toast does not show points", () => {
    const c = show({});
    expect(c.textContent).not.toContain("101");
    expect(c.textContent).toContain("Nadir");
  });

  test("a very rare achievement never reads as %0", () => {
    expect(show({ percent: 0.04 }).querySelector(".tk-percent")?.textContent).toBe("%0,04");
  });

  test("shows the description, and the tier when there is none", () => {
    expect(show({}).querySelector(".tk-desc")?.textContent).toBe("Altın başarım. Açıklama");
    expect(show({ description: "" }).querySelector(".tk-desc")?.textContent).toBe("Altın başarım");
    expect(show({ description: "", tier: null, percent: null }).querySelector(".tk-desc")?.textContent).toBe("Başarım açıldı");
  });

  test("platinum shows no percentage: it would be the rarest achievement's, not the share of players who finished", () => {
    const c = show({ kind: "platinum", tier: "platinum", title: "ELDEN RING", percent: 4.1 });
    expect(c.querySelector(".tk-percent")).toBeNull();
    expect(c.querySelectorAll(".tk-strike")).toHaveLength(3);
  });

  test("a level up is announced on the same toast", () => {
    expect(show({ levelUp: 144 }).querySelector(".tk-level")?.textContent).toBe("Seviye 144");
  });

  test("the summary shows at most four medals and no big one", () => {
    const c = show({ kind: "summary", tier: null, title: "+5 başarım daha", description: "", percent: null, tiers: ["gold", "silver", "bronze", "bronze", "bronze"] });
    expect(c.querySelectorAll(".tk-drop")).toHaveLength(4);
    expect(c.querySelector(".tk-medal")).toBeNull();
    expect(show({ kind: "summary", tier: null, tiers: undefined }).querySelector(".tk-pile")).toBeNull();
  });
});
