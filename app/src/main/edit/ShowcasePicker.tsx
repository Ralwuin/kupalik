import { useEffect, useState } from "react";
import { api, errorText, type AchCard } from "../api";
import { fmtPercent } from "../format";
import { Img } from "../ui/Img";
import { TierDot } from "../ui/States";

export const SHOWCASE_MAX = 4;
export const cardKey = (a: { gameId: string; apiName: string }) => `${a.gameId}/${a.apiName}`;

/** Vitrine başarım seçimi: açtıkların arasında arama (300 ms gecikmeli), en fazla 4. */
export function ShowcasePicker(props: { selected: AchCard[]; onToggle: (a: AchCard) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<AchCard[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const full = props.selected.length >= SHOWCASE_MAX;
  const chosen = new Set(props.selected.map(cardKey));

  useEffect(() => {
    const t = setTimeout(() => {
      setErr(null);
      api.searchUnlocked(q).then(setResults).catch((e) => setErr(errorText(e)));
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [props]);

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Vitrine başarım seç">
      <div className="sheet pick-sheet">
        <div className="pick-head">
          <h2 className="serif">Vitrine başarım seç</h2>
          <span className="t3">{full ? `Vitrin dolu (${SHOWCASE_MAX}/${SHOWCASE_MAX})` : `${props.selected.length}/${SHOWCASE_MAX} seçili`}</span>
        </div>
        <input className="search" type="search" placeholder="Açtığın başarımlarda ara" value={q} autoFocus onChange={(e) => setQ(e.target.value)} aria-label="Başarım ara" />
        <div className="pick-list">
          {err && <p className="err">{err}</p>}
          {!err && results?.length === 0 && <p className="t3 pick-empty">Bu adla açtığın bir başarım yok.</p>}
          {results?.map((a) => {
            const on = chosen.has(cardKey(a));
            return (
              <button key={cardKey(a)} className={`pick ${on ? "on" : ""}`} disabled={!on && full} onClick={() => props.onToggle(a)} aria-pressed={on}>
                <span className="pn">{a.name}</span>
                <span className="pg">{a.gameName}</span>
                <Img src={a.iconUrl} className="pic" />
                <span className="pp mono"><TierDot tier={a.tier} />{fmtPercent(a.percent)}</span>
                <span className="pc">{on ? "Seçili" : ""}</span>
              </button>
            );
          })}
        </div>
        <div className="actions">
          <button className="btn accent" onClick={props.onClose}>Tamam</button>
        </div>
      </div>
    </div>
  );
}
