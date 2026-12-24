/// <reference types="node" />
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

test("index.html is Turkish and titled Kupalık", () => {
  const html = readFileSync("index.html", "utf8") // testler app/ klasöründen çalışır;
  expect(html).toContain('<html lang="tr">');
  expect(html).toContain("<title>Kupalık</title>");
});
