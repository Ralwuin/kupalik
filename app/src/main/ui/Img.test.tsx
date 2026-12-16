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
