// Oyun kapaklarını kutulara giydirilecek dokuya çevirir.
import * as T from "three";
import type { GameRow } from "../api";
import { coverCandidates } from "../ui/steamImg";

const image = (url: string) => new Promise<HTMLImageElement>((ok, no) => {
  const i = new Image();
  i.crossOrigin = "anonymous";
  i.onload = () => ok(i);
  i.onerror = () => no(new Error(url));
  i.src = url;
});

/** Görseli olmayan oyunun kapağı: adı, düz zeminde. */
function named(name: string, w: number, h: number) {
  const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
  const x = c.getContext("2d")!;
  x.fillStyle = "#33424a";
  x.fillRect(0, 0, w, h);
  x.fillStyle = "#e9e2d2";
  const size = Math.round(w / 9);
  x.font = `700 ${size}px "Archivo", "Segoe UI", sans-serif`;
  x.textAlign = "center";
  const lines: string[] = [];
  for (const word of name.split(/\s+/)) {
    const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length && x.measureText(joined).width < w * 0.84) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  const shown = lines.slice(0, 7);
  shown.forEach((l, i) => x.fillText(l, w / 2, h / 2 + (i - (shown.length - 1) / 2) * size * 1.2 + size / 3, w * 0.9));
  return c;
}

/** `width`: rafta 300 yeter, yakından bakılınca 600. */
export async function coverTexture(g: GameRow, width: number, anisotropy: number): Promise<T.Texture> {
  const height = width * 1.5;
  let source: HTMLCanvasElement | null = null;
  for (const url of g.appId ? coverCandidates(g.appId, "portrait") : []) {
    try {
      const img = await image(url);
      source = Object.assign(document.createElement("canvas"), { width, height });
      const k = Math.max(width / img.naturalWidth, height / img.naturalHeight);
      const [w, h] = [img.naturalWidth * k, img.naturalHeight * k];
      source.getContext("2d")!.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
      break;
    } catch { /* sıradaki sunucu */ }
  }
  const x = new T.CanvasTexture(source ?? named(g.name, width, height));
  x.colorSpace = T.SRGBColorSpace;
  x.anisotropy = anisotropy;
  return x;
}
