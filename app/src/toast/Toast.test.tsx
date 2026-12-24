import { describe, expect, test } from "vitest";
import { render } from "@testing-library/react";
import { Toast } from "./Toast";

describe("Toast", () => {
  test("the unlock toast does not show points", () => {
    const { container } = render(
      <Toast p={{ kind: "unlock", appId: 1, tier: "gold", title: "Nadir", description: "Açıklama", iconUrl: null, gameName: "Oyun", percent: 2, points: 101, levelUp: null, extraCount: null }} leaving={false} />,
    );
    expect(container.textContent).not.toContain("101");
    expect(container.textContent).toContain("Nadir");
  });

  test("a very rare achievement never reads as %0", () => {
    const { container } = render(
      <Toast p={{ kind: "unlock", appId: 1, tier: "gold", title: "Nadir", description: "", iconUrl: null, gameName: "Oyun", percent: 0.04, points: null, levelUp: null, extraCount: null }} leaving={false} />,
    );
    expect(container.querySelector(".p")?.textContent).toBe("%0,04");
  });
});
