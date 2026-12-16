import { describe, expect, test } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { GameCover } from "./GameCover";

describe("GameCover", () => {
  test("adult games show an 18+ box instead of the cover", () => {
    const { container } = render(<GameCover appId={10} name="Gizli Oyun" adult />);
    expect(screen.getByText("18+")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
  });

  test("a missing Steam cover falls back to the game name", () => {
    const { container } = render(<GameCover appId={20} name="How to Fish" adult={false} />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/20/library_600x900.jpg");
    // Her Steam sunucusu denenir; hiçbiri açılmazsa oyun adı görünür.
    for (let i = 0; i < 4 && container.querySelector("img"); i++) fireEvent.error(container.querySelector("img")!);
    expect(screen.getByText("How to Fish")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
  });

  test("when the standard covers fail, the store header image is used", () => {
    const { container } = render(<GameCover appId={30} name="Yeni Oyun" adult={false} headerUrl="https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/30/abc/header.jpg?t=1" />);
    for (let i = 0; i < 4; i++) fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")!.getAttribute("src")).toBe("https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/30/abc/header.jpg?t=1");
  });
});
