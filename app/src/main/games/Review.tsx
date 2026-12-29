import { t } from "../../i18n";
import { useLayoutEffect, useState } from "react";
import { api, errorText, type GameRow } from "../api";
import { fmtStars } from "../format";
import { invalidate } from "../store";

const STAR = "M12 1.600l3.200 6.700 7.300 1-5.300 5.100 1.300 7.300L12 18.200l-6.500 3.500 1.300-7.300L1.500 9.300l7.300-1z";
const Row = () => <>{[0, 1, 2, 3, 4].map((i) => <svg key={i} viewBox="0 0 24 24" aria-hidden><path d={STAR} /></svg>)}</>;

/** Beş yıldız, yarımları da seçilir (1-10). Klavyede ok tuşlarıyla gezilir. */
export function Stars({ value, onPick }: { value: number | null; onPick: (n: number) => void }) {
  const [over, setOver] = useState<number | null>(null);
  return (
    <div className="stars" role="radiogroup" aria-label={t("Puanın")} onMouseLeave={() => setOver(null)}>
      <span className="stars-off"><Row /></span>
      <span className="stars-on" style={{ width: `${(over ?? value ?? 0) * 10}%` }}><Row /></span>
      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
        <label key={n} style={{ left: `${(n - 1) * 10}%` }} onMouseEnter={() => setOver(n)}>
          <input type="radio" name="yildiz" aria-label={t("{stars} yıldız", { stars: fmtStars(n), n: n / 2 })} checked={value === n} onChange={() => onPick(n)} onClick={() => onPick(n)} />
        </label>
      ))}
    </div>
  );
}

interface Mine { rating: number | null; review: string }

/** Oyuna verdiğin yıldız ve yorum. Yıldıza basınca yazma alanı açılır; Kaydet'e basılmadan bir şey değişmez. */
export function Review({ g, onSaved }: { g: GameRow; onSaved: () => void }) {
  const [saved, setSaved] = useState<Mine | null>(null);
  const [draft, setDraft] = useState<Mine | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Sunucudan yeni gelen, burada kaydedilenin yerine geçer.
  useLayoutEffect(() => setSaved(null), [g]);
  const mine = saved ?? { rating: g.rating ?? null, review: g.review ?? "" };
  const has = mine.rating != null || mine.review !== "";

  const save = async (next: Mine) => {
    setBusy(true);
    setErr(null);
    try {
      await api.setGameReview(g.gameId, next.rating, next.review);
      setSaved(next);
      setDraft(null);
      invalidate();
      onSaved();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="review" aria-label={t("Puanın ve yorumun")}>
      <div className="rhead">
        <Stars value={(draft ?? mine).rating} onPick={(rating) => !busy && setDraft({ ...(draft ?? mine), rating })} />
        {!draft && <button className="link" onClick={() => setDraft(mine)}>{has ? t("Düzenle") : t("Yorum yaz")}</button>}
      </div>
      {!draft && mine.review && <p className="rtext">{mine.review}</p>}
      {draft && (
        <form onSubmit={(e) => { e.preventDefault(); void save({ ...draft, review: draft.review.trim() }); }}>
          <textarea value={draft.review} maxLength={500} rows={3} disabled={busy} aria-label={t("Yorumun")} placeholder={t("Oyun hakkında ne düşünüyorsun?")} onChange={(e) => setDraft({ ...draft, review: e.target.value })} />
          <div className="ract">
            <button className="btn accent" disabled={busy || (draft.rating == null && !draft.review.trim())}>{t("Kaydet")}</button>
            <button type="button" className="btn" disabled={busy} onClick={() => { setDraft(null); setErr(null); }}>{t("Vazgeç")}</button>
            {has && <button type="button" className="link" disabled={busy} onClick={() => save({ rating: null, review: "" })}>{t("Puanı ve yorumu sil")}</button>}
          </div>
        </form>
      )}
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  );
}
