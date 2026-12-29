import { t } from "../../i18n";
import { useState, type KeyboardEvent } from "react";
import { MedalIcon } from "../../medal/Medal";
import { errorText, type AchRow, type Progress } from "../api";
import { fmtDate, fmtInt, fmtPercent } from "../format";
import { hasRealDate } from "../profile/timeline";
import { Img } from "./Img";
import { steamAlternates } from "./steamImg";
import { tierName } from "./States";
import "./achline.css";

/** Açtığın başarımın altındaki kendi notun; basınca düzenlenir. */
function Note({ name, note, onSave, onClose }: { name: string; note: string; onSave: (note: string) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState<string | null>(note ? null : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (text === null) {
    return <button className="anote" aria-label={`${t("Notu düzenle")}: ${note}`} title={t("Notu düzenle")} onClick={() => setText(note)}>{note}</button>;
  }
  const close = () => { setText(null); setErr(null); onClose(); };
  const save = async () => {
    if (busy) return;
    if (text.trim() === note) return close();
    setBusy(true);
    setErr(null);
    try {
      await onSave(text.trim());
      close();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
  };
  return (
    <form className="anote-edit" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <input autoFocus value={text} maxLength={140} disabled={busy} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} placeholder={t("Bu başarım için bir cümle")} aria-label={`${t("Notun")}: ${name}`} />
      <button className="link" disabled={busy}>{t("Kaydet")}</button>
      <button type="button" className="link" disabled={busy} onClick={close}>{t("Vazgeç")}</button>
      {err && <p className="err" role="alert">{err}</p>}
    </form>
  );
}

/** Oyun sayfasındaki başarım satırı. Kilitliyken sağında "Nasıl açılır?" ve hedef işareti durur. */
export function AchLine({ a, progress: p, goal, onGoal, onGuide, onNote }: { a: AchRow; progress?: Progress; goal: boolean; onGoal: (on: boolean) => void; onGuide: () => void; onNote: (note: string) => Promise<void> }) {
  const [reveal, setReveal] = useState(false);
  const [writing, setWriting] = useState(false);
  const locked = !a.unlockedAt;
  const noText = !a.description.trim();
  const covered = a.hidden && locked;
  const secret = covered && !reveal;
  // Kilitliyken gri simge; açılmazsa renklisi (soluk görünür).
  const icons = (locked ? [a.iconGrayUrl, a.iconUrl] : [a.iconUrl]).flatMap((u) => (u ? steamAlternates(u) : []));
  return (
    <div className={`aline ${locked ? "locked" : ""} ${covered && reveal ? "revealed" : ""}`}>
      <span className="aic">
        {!secret && <Img src={icons} />}
        {covered && <span className="veil" aria-hidden>?</span>}
      </span>
      <div className="amain">
        <div className="aname">{secret ? t("Gizli başarım") : a.name}</div>
        {secret ? (
          <div className="adesc">{t("Hikâyeyi ele verebilir.")}<button className="secret" aria-label={t("Gizli başarımı göster")} onClick={() => setReveal(true)}>{t("Göster")}</button></div>
        ) : (
          <div className="adesc">{noText ? (a.hidden ? t("Steam bu gizli başarımın açıklamasını paylaşmıyor.") : "") : a.description}
            {/* Notu olmayan satırda, satırın üstüne gelince görünür. */}
            {!locked && !a.note && !writing && <button className="secret addnote" aria-label={`${t("Not ekle")}: ${a.name}`} onClick={() => setWriting(true)}>{t("Not ekle")}</button>}
          </div>
        )}
        {!locked && (a.note || writing) && <Note name={a.name} note={a.note ?? ""} onSave={onNote} onClose={() => setWriting(false)} />}
        {locked && !secret && p && (
          <div className="aprog"><span aria-hidden><i style={{ width: `${(100 * p.current) / p.max}%` }} /></span><b>{`${fmtInt(p.current)}/${fmtInt(p.max)}`}</b></div>
        )}
      </div>
      <span className="apct"><MedalIcon kind={a.tier} size={18} empty={locked} label={locked ? t("{tier}, açılmadı", { tier: tierName(a.tier) }) : tierName(a.tier)} />{fmtPercent(a.percent)}</span>
      {a.unlockedAt ? (
        <span className="when">{hasRealDate(a.unlockedAt) ? fmtDate(a.unlockedAt) : t("Tarihi bilinmiyor")}</span>
      ) : (
        <span className="when todo">
          {/* Aramada başarımın adı geçer; gizli olan önce gösterilmeli. */}
          {!secret && <button className="how" aria-label={`${t("Nasıl açılır?")} ${a.name}`} onClick={onGuide}>{t("Nasıl açılır?")}</button>}
          <button
            className="flag"
            aria-pressed={goal}
            aria-label={`${t("Hedefim")}: ${secret ? t("Gizli başarım") : a.name}`}
            title={goal ? t("Hedeflerimden çıkar") : t("Hedeflerime ekle")}
            onClick={(e) => {
              const b = e.currentTarget;
              onGoal(!goal);
              // Satır yer değiştirince odak düğmede kalır; fareyle basıldıysa sayfa kaymaz, klavyeyle basıldıysa düğmeye gidilir.
              const mouse = e.detail > 0;
              requestAnimationFrame(() => b.focus({ preventScroll: mouse }));
            }}
          >
            <svg viewBox="0 0 16 16" aria-hidden><path d="M3.500 15V1.500h9.500L10.500 5l2.500 3.500H3.500" /></svg>
          </button>
        </span>
      )}
    </div>
  );
}
