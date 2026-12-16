import { describe, expect, test } from "vitest";
import { MAX_BYTES, tooSmall, validateImage } from "./image";

describe("image checks", () => {
  test("only JPEG, PNG or WebP up to 5 MB", () => {
    expect(validateImage({ type: "image/png", size: 6 * 1024 * 1024 })).toBe("Görsel en fazla 5 MB olabilir.");
    expect(validateImage({ type: "image/gif", size: 1000 })).toBe("Yalnızca JPEG, PNG ya da WebP yükleyebilirsin.");
    expect(validateImage({ type: "image/webp", size: 4 * 1024 * 1024 })).toBeNull();
    expect(validateImage({ type: "image/jpeg", size: MAX_BYTES })).toBeNull();
  });

  test("too small images are refused with the minimum size", () => {
    expect(tooSmall("cover", 800, 300)).toBe("Görsel çok küçük, en az 1200×400 olmalı.");
    expect(tooSmall("cover", 1600, 900)).toBeNull();
    expect(tooSmall("avatar", 120, 400)).toBe("Görsel çok küçük, en az 200×200 olmalı.");
    expect(tooSmall("avatar", 200, 200)).toBeNull();
  });
});
