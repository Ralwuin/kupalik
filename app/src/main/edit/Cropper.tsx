import { useEffect, useState } from "react";
import EasyCrop from "react-easy-crop";
import type { MediaKind } from "../api";
import { ASPECT, cropToWebp, type Area } from "./image";

/** Kırpma penceresi: sürükle, yakınlaştır, "Kırp ve kullan". */
export function Cropper(props: { kind: MediaKind; img: HTMLImageElement; src: string; onDone: (bytes: Uint8Array) => void; onCancel: () => void }) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && props.onCancel();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [props]);

  const done = async () => {
    if (!area) return;
    setBusy(true);
    try {
      props.onDone(await cropToWebp(props.img, area, props.kind));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={props.kind === "cover" ? "Kapak görselini kırp" : "Profil fotoğrafını kırp"}>
      <div className="sheet crop-sheet">
        <h2 className="serif">{props.kind === "cover" ? "Kapak görselini ayarla" : "Profil fotoğrafını ayarla"}</h2>
        <div className="crop-area">
          <EasyCrop
            image={props.src}
            crop={crop}
            zoom={zoom}
            aspect={ASPECT[props.kind]}
            cropShape={props.kind === "avatar" ? "round" : "rect"}
            showGrid={false}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={(_, px) => setArea(px)}
          />
        </div>
        <label className="zoom">
          <span>Yakınlaştır</span>
          <input type="range" min={1} max={3} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
        </label>
        <div className="actions">
          <button className="btn" onClick={props.onCancel}>Vazgeç</button>
          <button className="btn accent" onClick={done} disabled={!area || busy}>{busy ? "Hazırlanıyor…" : "Kırp ve kullan"}</button>
        </div>
      </div>
    </div>
  );
}
