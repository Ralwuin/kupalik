import { useState } from "react";
import { MedalIcon } from "../../medal/Medal";
import type { AchRow } from "../api";
import { fmtDate, fmtPercent } from "../format";
import { hasRealDate } from "../profile/timeline";
import { Img } from "./Img";
import { steamAlternates } from "./steamImg";
import { tierName } from "./States";
import "./achline.css";

/** Bir başarım satırı. `game` verilirse (birden çok oyunun karıştığı listeler) oyunun adı da yazar ve oyuna götürür. */
export function AchLine({ a, game }: { a: AchRow; game?: { name: string; onOpen: () => void } }) {
  const [reveal, setReveal] = useState(false);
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
        <div className="aname">{secret ? "Gizli başarım" : a.name}</div>
        {secret ? (
          <div className="adesc">Hikâyeyi ele verebilir.<button className="secret" aria-label="Gizli başarımı göster" onClick={() => setReveal(true)}>Göster</button></div>
        ) : (
          <div className="adesc">{noText ? (a.hidden ? "Steam bu gizli başarımın açıklamasını paylaşmıyor." : "") : a.description}</div>
        )}
        {game && <button className="agame" onClick={game.onOpen}>{game.name}</button>}
      </div>
      <span className="apct"><MedalIcon kind={a.tier} size={18} empty={locked} label={`${tierName[a.tier]}${locked ? ", açılmadı" : ""}`} />{fmtPercent(a.percent)}</span>
      {/* Karışık listede açılmamışlar zaten ayrı durur; her satıra yeniden yazılmaz. */}
      <span className="when">{a.unlockedAt ? (hasRealDate(a.unlockedAt) ? fmtDate(a.unlockedAt) : "Tarihi bilinmiyor") : game ? "" : "Açılmadı"}</span>
    </div>
  );
}
