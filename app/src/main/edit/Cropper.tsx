import { useEffect, useRef, useState, type CSSProperties } from "react";
import EasyCrop from "react-easy-crop";
import { errorText, type MediaKind } from "../api";
import { Modal } from "../ui/Modal";
import { ASPECT, cropToWebp, type Area } from "./image";

/** Kırpma penceresi: sürükle, yakınlaştır, "Kırp ve kullan". */
export function Cropper(props: { kind: MediaKind; img: HTMLImageElement; src: string; onDone: (bytes: Uint8Array) => void; onCancel: () => void }) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area | null>(null);
  const [busy, setBusy] = useState(false);

  const [err, setErr] = useState<string | null>(null);
  // Hazırlanırken vazgeçildiyse geç biten kırpma uygulanmaz.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const done = async () => {
    if (!area) return;
    setBusy(true);
    setErr(null);
    try {
      const bytes = await cropToWebp(props.img, area, props.kind);
      if (open.current) props.onDone(bytes);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal label={props.kind === "cover" ? "Kapak görselini kırp" : "Profil fotoğrafını kırp"} className="crop-sheet" onClose={props.onCancel}>
        <h2 className="wide">{props.kind === "cover" ? "Kapak görselini ayarla" : "Profil fotoğrafını ayarla"}</h2>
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
          <input type="range" min={1} max={3} step={0.01} value={zoom} style={{ "--v": `${(zoom - 1) * 50}%` } as CSSProperties} onChange={(e) => setZoom(Number(e.target.value))} />
        </label>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="actions">
          <button className="btn" onClick={props.onCancel}>Vazgeç</button>
          <button className="btn accent" onClick={done} disabled={!area || busy}>{busy ? "Hazırlanıyor…" : "Kırp ve kullan"}</button>
        </div>
    </Modal>
  );
}
