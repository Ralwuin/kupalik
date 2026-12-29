// Kitabın iki sayfası: solda el yazısıyla not, sağda platin kartının dik hali.
import { cover, cup, face, wrap } from "../games/card";
import { boost, lightOf } from "../ui/LitArt";

const W = 880, H = 1320, PAD = 74;
const HAND = '"Segoe Print", "Segoe Script", "Comic Sans MS", cursive';

function paper(spine: "left" | "right"): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#efe4cd";
  c.fillRect(0, 0, W, H);
  // Kâğıdın lifleri ve sırta doğru koyulaşan gölge.
  for (let i = 0; i < 900; i++) {
    const r = (k: number) => { const x = Math.sin(i * 12.9 + k * 78.2) * 43758.5; return x - Math.floor(x); };
    c.fillStyle = `rgba(120, 84, 40, ${0.03 + r(3) * 0.05})`;
    c.fillRect(r(1) * W, r(2) * H, 2 + r(4) * 14, 1.5);
  }
  const g = spine === "left" ? c.createLinearGradient(0, 0, 150, 0) : c.createLinearGradient(W, 0, W - 150, 0);
  g.addColorStop(0, "rgba(60, 34, 12, .42)");
  g.addColorStop(1, "rgba(60, 34, 12, 0)");
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  return [canvas, c];
}

/** Not büyük yazılır; uzadıkça küçülür, hep sayfaya sığar. */
export function notePage(note: string, empty: string, player: string): HTMLCanvasElement {
  const [canvas, c] = paper("right");
  const text = note.trim() || empty;
  const width = W - 2 * PAD;
  const room = H - 2 * PAD - 150;
  let size = 68, lines: string[] = [];
  for (; size > 26; size -= 4) {
    c.font = `400 ${size}px ${HAND}`;
    lines = wrap(text, width, 99, (s) => c.measureText(s).width);
    if (lines.length * size * 1.62 <= room && !lines.some((l) => l.endsWith("…"))) break;
  }
  c.fillStyle = note.trim() ? "#33251a" : "rgba(80, 58, 36, .5)";
  const step = size * 1.62;
  const top = PAD + (room - lines.length * step) * 0.42 + size;
  lines.forEach((l, i) => c.fillText(l, PAD, top + i * step));
  if (note.trim() && player) {
    c.font = `400 40px ${HAND}`;
    c.textAlign = "right";
    c.fillText(player, W - PAD - 20, H - PAD - 24, width);
  }
  return canvas;
}

export function cardPage(name: string, art: HTMLImageElement | null, facts: [string, string][]): HTMLCanvasElement {
  const [canvas, c] = paper("left");
  // Kart sayfaya yapıştırılmış durur.
  const [x, y, w, h] = [58, 52, W - 104, H - 104];
  c.save();
  c.shadowColor = "rgba(50, 28, 8, .55)";
  c.shadowBlur = 22;
  c.shadowOffsetY = 7;
  c.fillStyle = "#0a0908";
  c.fillRect(x, y, w, h);
  c.restore();
  const tall = Math.round(h * 0.52);
  if (art) {
    c.save();
    c.beginPath();
    c.rect(x, y, w, tall);
    c.clip();
    c.filter = `brightness(${boost(lightOf(art))})`;
    cover(c, art, x, y, w, tall);
    c.restore();
    const fade = c.createLinearGradient(0, y + tall * 0.4, 0, y + tall + 1);
    fade.addColorStop(0, "rgba(10, 9, 8, 0)");
    fade.addColorStop(1, "#0a0908");
    c.fillStyle = fade;
    c.fillRect(x, y, w, tall + 1);
  }
  const text = (s: string, at: number, size: number, weight: number, color: string, wide = false) => {
    c.font = `${weight} ${size}px ${face}`;
    c.fontStretch = wide ? "semi-expanded" : "normal";
    c.fillStyle = color;
    c.fillText(s, x + 52, at, w - 104);
  };
  let base = y + h - 62;
  for (const [label, value] of [...facts].reverse()) {
    text(value, base, 40, 500, "#f4f2ee", true);
    text(label, base - 47, 27, 400, "#a6a6a6");
    base -= 122;
  }
  base -= facts.length ? 4 : 0;
  const size = name.length > 34 ? 52 : name.length > 17 ? 66 : 86;
  c.font = `300 ${size}px ${face}`;
  c.fontStretch = "semi-expanded";
  const lines = wrap(name, w - 104, 3, (s) => c.measureText(s).width).reverse();
  lines.forEach((l, i) => text(l, base - i * size * 1.08, size, 300, "#f4f2ee", true));
  cup(c, "platinum", x + 52, base - (lines.length - 1) * size * 1.08 - size * 0.8 - 100, 76);
  return canvas;
}
