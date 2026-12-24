import { describe, expect, test } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { Img } from "./Img";

describe("Img", () => {
  test("a broken image is replaced by a plain placeholder", () => {
    const { container } = render(<Img src="https://x.invalid/a.jpg" className="ic" />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector(".ic.ph")).not.toBeNull();
  });

  test("no source shows the fallback", () => {
    const { getByText } = render(<Img src={null} className="av" fallback="Ö" />);
    expect(getByText("Ö")).toBeTruthy();
  });
});

describe("Img fallback hosts", () => {
  test("a failed Steam host moves on to the next one", () => {
    const { container } = render(<Img src="https://shared.akamai.steamstatic.com/community_assets/images/apps/1/a.jpg" />);
    const img = () => container.querySelector("img")!;
    expect(img().getAttribute("src")).toContain("shared.fastly.");
    fireEvent.error(img());
    expect(img().getAttribute("src")).toContain("shared.akamai.");
    fireEvent.error(img());
    expect(img().getAttribute("src")).toContain("shared.cloudflare.");
    fireEvent.error(img());
    expect(container.querySelector("img")).toBeNull();
  });
});
