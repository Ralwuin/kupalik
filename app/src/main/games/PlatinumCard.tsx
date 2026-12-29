import { useEffect, useRef, useState } from "react";
import { api, errorText, type AchRow, type GameRow } from "../api";
import { loadGames, loadProfile } from "../store";
import { Modal } from "../ui/Modal";
import { cardFacts, drawCard, loadArt } from "./card";

const NOTE_MAX = 90;

/** Biten oyunun paylaşılacak görseli: kendi notun, önizleme, panoya kopyalama ve dosyaya kaydetme. */
export function PlatinumCard({ game, achievements, onClose }: { game: GameRow; achievements: AchRow[]; onClose: () => void }) {
  const [card, setCard] = useState<{ blob: Blob; url: string; alt: string; note: string } | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const note = text.trim();
  // Kart son yazılanı göstermiyorsa eski hali paylaşılmasın.
  const ready = card?.note === note;

  // Bilgiler pencere açılırken bir kez alınır; arkadaki liste yenilense de kart değişmez.
  const base = useRef<Promise<[string, GameRow[], HTMLImageElement | null]> | null>(null);
  useEffect(() => {
    let alive = true;
    base.current ??= Promise.all([
      loadProfile().then((p) => p.personaName, () => ""),
      loadGames().catch((): GameRow[] => []),
      loadArt(game),
    ]);
    const draw = async () => {
      try {
        const [name, games, art] = await base.current!;
        if (!alive) return;
        const facts = cardFacts(game, achievements, games);
        const blob = await drawCard(game, art, facts, name, note);
        if (!alive) return;
        setCard({ blob, url: URL.createObjectURL(blob), note, alt: [`${game.name} platin kartı`, note, ...facts.map((f) => f.join(": "))].filter(Boolean).join(", ") });
      } catch {
        if (alive) setErr("Kart hazırlanamadı. Yeniden dene.");
      }
    };
    setCopied(false);
    setErr(null);
    const t = window.setTimeout(draw, card ? 250 : 0); // yazarken her harfte çizilmez
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [note]); // eslint-disable-line react-hooks/exhaustive-deps

  const url = card?.url;
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const copy = async () => {
    setErr(null);
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": card!.blob })]);
      setCopied(true);
    } catch {
      setCopied(false);
      setErr("Kart kopyalanamadı. Kaydet düğmesini kullanabilirsin.");
    }
  };
  const save = async () => {
    setErr(null);
    setSaving(true);
    try {
      await api.saveCard(game.name, new Uint8Array(await card!.blob.arrayBuffer()));
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal label="Platin kartı" className="pcard" onClose={onClose}>
      <div className="shot">{card ? <img src={card.url} alt={card.alt} /> : !err && "Hazırlanıyor…"}</div>
      <input className="note" value={text} maxLength={NOTE_MAX} onChange={(e) => setText(e.target.value)} placeholder="Karta notunu yaz (istersen)" aria-label="Karttaki notun" />
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions">
        <button className="btn" onClick={onClose}>Kapat</button>
        <button className="btn" onClick={save} disabled={!ready || saving}>Kaydet</button>
        <button className="btn accent" onClick={copy} disabled={!ready}><span role="status">{copied ? "Kopyalandı" : "Kopyala"}</span></button>
      </div>
    </Modal>
  );
}
