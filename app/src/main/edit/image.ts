// Profil görselleri: tür/boyut denetimi ve kırpılmış alanın WebP'ye çevrilmesi.
import { k, t } from "../../i18n";
import type { MediaKind } from "../api";

export const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MIN_SIZE: Record<MediaKind, { w: number; h: number }> = { cover: { w: 1200, h: 400 }, avatar: { w: 200, h: 200 } };
const OUT: Record<MediaKind, { w: number; h: number }> = { cover: { w: 1500, h: 500 }, avatar: { w: 400, h: 400 } };
export const ASPECT: Record<MediaKind, number> = { cover: 3, avatar: 1 };

/** null = uygun; değilse kullanıcıya gösterilecek hata. */
export function validateImage(file: { type: string; size: number }): string | null {
  if (!TYPES.includes(file.type)) return k("Yalnızca JPEG, PNG ya da WebP yükleyebilirsin.");
  if (file.size > MAX_BYTES) return k("Görsel en fazla 5 MB olabilir.");
  return null;
}

export function tooSmall(kind: MediaKind, w: number, h: number): string | null {
  const m = MIN_SIZE[kind];
  return w < m.w || h < m.h ? t("Görsel çok küçük, en az {size} olmalı.", { size: `${m.w}×${m.h}` }) : null;
}

export interface Area { x: number; y: number; width: number; height: number }

/** Seçilen alanı sabit boyuta ölçekleyip WebP (kalite 0,86) olarak verir. */
export async function cropToWebp(img: HTMLImageElement, area: Area, kind: MediaKind): Promise<Uint8Array> {
  const out = OUT[kind];
  const canvas = document.createElement("canvas");
  canvas.width = out.w;
  canvas.height = out.h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw k("Görsel hazırlanamadı.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, area.x, area.y, area.width, area.height, 0, 0, out.w, out.h);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.86));
  if (!blob) throw k("Görsel hazırlanamadı.");
  return new Uint8Array(await blob.arrayBuffer());
}

/** Dosyayı yükleyip boyutunu denetler; uygunsa görseli ve geçici adresini verir. */
export function openImage(file: File, kind: MediaKind): Promise<{ img: HTMLImageElement; url: string }> {
  const bad = validateImage(file);
  if (bad) return Promise.reject(bad);
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const small = tooSmall(kind, img.naturalWidth, img.naturalHeight);
      if (small) {
        URL.revokeObjectURL(url);
        reject(small);
      } else resolve({ img, url });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(k("Görsel açılamadı. Başka bir dosya dene."));
    };
    img.src = url;
  });
}
