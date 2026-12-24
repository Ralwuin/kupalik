import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";

vi.mock("react-easy-crop", () => ({
  default: ({ onCropComplete }: { onCropComplete: (a: unknown, b: unknown) => void }) => {
    useEffect(() => onCropComplete(null, { x: 0, y: 0, width: 1, height: 1 }), []); // eslint-disable-line react-hooks/exhaustive-deps
    return null;
  },
}));
let finish: { ok: (b: Uint8Array) => void; no: (e: unknown) => void };
vi.mock("./image", async (orig) => ({
  ...(await orig<typeof import("./image")>()),
  cropToWebp: () => new Promise((ok, no) => { finish = { ok, no }; }),
}));

import { Cropper } from "./Cropper";
afterEach(cleanup);

describe("Cropper", () => {
  test("a crop cancelled while it is being prepared is not applied", async () => {
    const onDone = vi.fn();
    const { unmount } = render(<Cropper kind="avatar" img={new Image()} src="" onDone={onDone} onCancel={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Kırp ve kullan" }));
    unmount();
    await act(async () => finish.ok(new Uint8Array([1])));
    expect(onDone).not.toHaveBeenCalled();
  });

  test("a failed crop says why", async () => {
    render(<Cropper kind="avatar" img={new Image()} src="" onDone={() => {}} onCancel={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Kırp ve kullan" }));
    await act(async () => finish.no("Görsel hazırlanamadı."));
    expect(screen.getByRole("alert").textContent).toBe("Görsel hazırlanamadı.");
  });
});
