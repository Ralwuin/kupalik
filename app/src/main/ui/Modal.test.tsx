import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Modal } from "./Modal";
afterEach(cleanup);

describe("Modal", () => {
  test("Tab stays inside and focus returns to where it was", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const { unmount } = render(<Modal label="Pencere" onClose={() => {}}><button>ilk</button><button>son</button></Modal>);
    expect(document.activeElement?.textContent).toBe("ilk");
    fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true });
    expect(document.activeElement?.textContent).toBe("son");
    fireEvent.keyDown(document.activeElement!, { key: "Tab" });
    expect(document.activeElement?.textContent).toBe("ilk");
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  test("Escape closes only the top layer", () => {
    const outer = vi.fn();
    const inner = vi.fn();
    render(<Modal label="Dış" onClose={outer}><Modal label="İç" onClose={inner}><button>x</button></Modal></Modal>);
    fireEvent.keyDown(screen.getByText("x"), { key: "Escape" });
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });
});
