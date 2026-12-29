import { useEffect, useState } from "react";
import { api, errorText, type AchRow, type GameRow } from "../api";
import { loadGames, loadProfile } from "../store";
import { Modal } from "../ui/Modal";
import { cardFacts, drawCard } from "./card";

/** Biten oyunun paylaşılacak görseli: önizleme, panoya kopyalama ve dosyaya kaydetme. */
export function PlatinumCard({ game, achievements, onClose }: { game: GameRow; achievements: AchRow[]; onClose: () => void }) {
  const [card, setCard] = useState<{ blob: Blob; url: string; alt: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  // Pencere açılırken bir kez çizilir; arkadaki liste yenilense de kart değişmez.
  useEffect(() => {
    let alive = true;
    let url = "";
    Promise.all([loadProfile().then((p) => p.personaName, () => ""), loadGames().catch((): GameRow[] => [])])
      .then(async ([name, games]) => {
        const facts = cardFacts(game, achievements, games);
        const blob = await drawCard(game, facts, name);
        if (!alive) return;
        url = URL.createObjectURL(blob);
        setCard({ blob, url, alt: [`${game.name} platin kartı`, ...facts.map((f) => f.join(": "))].join(", ") });
      })
      .catch((e) => alive && setErr(typeof e === "string" ? e : "Kart hazırlanamadı. Yeniden dene."));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions">
        <button className="btn" onClick={onClose}>Kapat</button>
        <button className="btn" onClick={save} disabled={!card || saving}>Kaydet</button>
        <button className="btn accent" onClick={copy} disabled={!card}><span role="status">{copied ? "Kopyalandı" : "Kopyala"}</span></button>
      </div>
    </Modal>
  );
}
