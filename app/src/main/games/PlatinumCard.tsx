import { t } from "../../i18n";
import { useEffect, useRef, useState } from "react";
import { api, errorText, type GameRow, type PlatinumCardView } from "../api";
import { invalidate, loadGames, loadProfile } from "../store";
import { Modal } from "../ui/Modal";
import { cardFacts, drawCard, loadArt, platinumNo } from "./card";

const NOTE_MAX = 90;

interface Base { name: string; no: number | null; art: HTMLImageElement | null }

/** Biten oyunun kartı: kendi notun, önizleme, panoya kopyalama, indirme ve profildeki vitrine koyma. */
export function PlatinumCard({ game, onChanged, onClose }: { game: Omit<PlatinumCardView, "no" | "note">; onChanged?: () => void; onClose: () => void }) {
  const [base, setBase] = useState<Base | null>(null);
  const [card, setCard] = useState<{ blob: Blob; url: string; alt: string; note: string } | null>(null);
  const [text, setText] = useState("");
  // Vitrindeki halinin notu; vitrinde değilse null, henüz bilinmiyorsa undefined.
  const [shown, setShown] = useState<string | null | undefined>(undefined);
  const typed = useRef(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const note = text.trim();
  // Kart son yazılanı göstermiyorsa eski hali paylaşılmasın.
  const ready = card?.note === note;

  // Bilgiler pencere açılırken bir kez alınır; arkadaki ekran yenilense de kart değişmez.
  useEffect(() => {
    let alive = true;
    Promise.all([loadProfile().catch(() => null), loadGames().catch((): GameRow[] => []), loadArt(game)])
      .then(([p, games, art]) => {
        if (!alive) return;
        if (p) {
          const mine = p.cards.find((c) => c.gameId === game.gameId);
          setShown(mine ? mine.note : null);
          if (mine && !typed.current) setText(mine.note);
        } else {
          setErr(t("Vitrin bilgisi alınamadı. Vitrine eklemek için kartı kapatıp yeniden aç."));
        }
        setBase({ name: p?.personaName ?? "", no: platinumNo(game.gameId, games), art });
      })
      .catch(() => alive && setErr(t("Kart hazırlanamadı. Yeniden dene.")));
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setCopied(false);
    if (!base) return;
    let alive = true;
    const timer = window.setTimeout(async () => {
      try {
        const facts = cardFacts({ ...game, no: base.no });
        const blob = await drawCard(game, base.art, facts, base.name, note);
        if (!alive) return;
        setCard({ blob, url: URL.createObjectURL(blob), note, alt: [t("{game} platin kartı", { game: game.name }), note, ...facts.map((f) => f.join(": "))].filter(Boolean).join(", ") });
      } catch {
        if (alive) setErr(t("Kart hazırlanamadı. Yeniden dene."));
      }
    }, card ? 250 : 0); // yazarken her harfte çizilmez
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [note, base]); // eslint-disable-line react-hooks/exhaustive-deps

  const url = card?.url;
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const copy = async () => {
    setErr(null);
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": card!.blob })]);
      setCopied(true);
    } catch {
      setCopied(false);
      setErr(t("Kart kopyalanamadı. İndir düğmesini kullanabilirsin."));
    }
  };
  const run = async (work: () => Promise<void>) => {
    setErr(null);
    setBusy(true);
    try {
      await work();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const save = () => run(async () => api.saveCard(game.name, new Uint8Array(await card!.blob.arrayBuffer())));
  const put = (next: string | null) => run(async () => {
    try {
      await api.setPlatinumCard(game.gameId, next);
      setShown(next);
    } catch (e) {
      // Yanıt yolda kaybolmuş olabilir: düğme sunucudaki son hale göre yazılsın.
      const p = await loadProfile(true).catch(() => null);
      if (p) setShown(p.cards.find((c) => c.gameId === game.gameId)?.note ?? null);
      throw e;
    } finally {
      invalidate();
      onChanged?.();
    }
  });

  return (
    <Modal label={t("Platin kartı")} className="pcard" onClose={() => { if (!busy) onClose(); }}>
      <div className="shot">{card ? <img src={card.url} alt={card.alt} /> : !err && t("Hazırlanıyor…")}</div>
      <input className="note" value={text} maxLength={NOTE_MAX} onChange={(e) => { typed.current = true; setErr(null); setText(e.target.value); }} placeholder={t("Karta notunu yaz (istersen)")} aria-label={t("Karttaki notun")} />
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions">
        <button className="btn" onClick={onClose} disabled={busy}>{t("Kapat")}</button>
        <button className="btn" onClick={save} disabled={!ready || busy}>{t("İndir")}</button>
        {shown !== undefined && (
          <button className="btn" onClick={() => put(shown === note ? null : note)} disabled={busy}>{shown === null ? t("Vitrine ekle") : shown === note ? t("Vitrinden çıkar") : t("Vitrini güncelle")}</button>
        )}
        <button className="btn accent" onClick={copy} disabled={!ready}><span role="status">{copied ? t("Kopyalandı") : t("Kopyala")}</span></button>
      </div>
    </Modal>
  );
}
