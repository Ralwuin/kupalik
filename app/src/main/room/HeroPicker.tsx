import { useMemo, useState } from "react";
import { t } from "../../i18n";
import "../edit/edit.css";
import { fold } from "../games/games";
import { GameCover } from "../ui/GameCover";
import { Modal } from "../ui/Modal";
import type { Exhibit } from "./layout";

/** Şöminenin üstünde duracak oyunun seçimi; `null`: hep en yeni platin. */
export function HeroPicker(props: { list: Exhibit[]; hero: string | null; busy: boolean; onPick: (gameId: string | null) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const n = fold(q.trim());
    return props.list.filter((e) => !n || fold(e.game.name).includes(n));
  }, [props.list, q]);
  return (
    <Modal label={t("Baş köşeye oyun seç")} className="pick-sheet" onClose={props.onClose}>
      <div className="pick-head"><h2 className="wide">{t("Baş köşeye oyun seç")}</h2></div>
      <input className="search" type="search" placeholder={t("Platinlerinde ara")} value={q} autoFocus onChange={(e) => setQ(e.target.value)} aria-label={t("Ara")} />
      <div className="pick-list">
        {!q.trim() && (
          <button className={`pick ${props.hero === null ? "on" : ""}`} aria-pressed={props.hero === null} disabled={props.busy} onClick={() => props.onPick(null)}>
            <span className="pn">{t("En yeni platin")}</span>
            <span className="pg">{t("Her yeni platin kendiliğinden buraya geçer")}</span>
          </button>
        )}
        {shown.length === 0 && <p className="t3 pick-empty">{t("Eşleşen oyun yok.")}</p>}
        {shown.map(({ game: g }) => (
          <button key={g.gameId} className={`pick game one ${g.gameId === props.hero ? "on" : ""}`} aria-pressed={g.gameId === props.hero} disabled={props.busy} onClick={() => props.onPick(g.gameId)}>
            <span className="pn">{g.name}</span>
            <GameCover appId={g.appId} name={g.name} kind="header" headerUrl={g.headerUrl} className="pic wide" />
          </button>
        ))}
      </div>
      <div className="actions"><button className="btn" onClick={props.onClose}>{t("Kapat")}</button></div>
    </Modal>
  );
}
