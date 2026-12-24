/// <reference types="node" />
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";

const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")); // testler app/ klasöründen çalışır
const imgSrc = String(conf.app.security.csp).split(";").map((s) => s.trim()).find((s) => s.startsWith("img-src")) ?? "";

describe("window security policy", () => {
  test("local images chosen for upload (blob:) can be shown and cropped", () => {
    expect(imgSrc.split(/\s+/)).toContain("blob:");
  });

  test("Steam image hosts stay allowed", () => {
    expect(imgSrc).toContain("https://*.steamstatic.com");
  });
});
