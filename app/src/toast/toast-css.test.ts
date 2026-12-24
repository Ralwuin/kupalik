import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

// Bildirim ve ana pencere aynı ön yüzden derlenir: ana pencerenin genel bir sınıfı (ör. kupa elması `.d`)
// bildirimdeki aynı adlı öğeyi bozar.
const css = (dir: string): string =>
  readdirSync(dir, { withFileTypes: true })
    .map((f) => (f.isDirectory() ? css(join(dir, f.name)) : f.name.endsWith(".css") ? readFileSync(join(dir, f.name), "utf8") : ""))
    .join("\n");

test("no unscoped main window class restyles the toast", () => {
  const toast = readFileSync("src/toast/Toast.tsx", "utf8");
  const used = new Set([...toast.matchAll(/className="([^"]+)"/g)].flatMap((m) => m[1].split(" ")));
  const global = [...css("src/main").matchAll(/(?:^|[},])\s*\.([\w-]+)\s*(?=[,{])/g)].map((m) => m[1]);
  expect([...used].filter((c) => global.includes(c))).toEqual([]);
});
