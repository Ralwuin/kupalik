import { t } from "../../i18n";
import { useEffect, useState, type CSSProperties } from "react";
import type { GameRow } from "../api";
import { GameCover } from "../ui/GameCover";
import { Modal } from "../ui/Modal";
import { reel } from "./reel";

const ROLL_MS = 3000;
const calm = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Kararsızlar için: hiç oynanmamış oyunların kapakları akar, yavaşlar ve birinde durur. */
export function Dice({ pool, onOpen, onClose }: { pool: GameRow[]; onOpen: (gameId: string) => void; onClose: () => void }) {
  const [strip, setStrip] = useState(() => reel(pool, null));
  const [run, setRun] = useState(0);
  const [done, setDone] = useState(calm);
  const won = strip[strip.length - 1];
  useEffect(() => {
    if (done) return;
    const timer = window.setTimeout(() => setDone(true), ROLL_MS);
    return () => window.clearTimeout(timer);
  }, [run, done]);
  const again = () => {
    setStrip(reel(pool, won.gameId));
    setRun((r) => r + 1);
    setDone(calm());
  };
  return (
    <Modal label={t("Zar at")} className="dice" onClose={onClose}>
      <div className={`dreel ${done ? "done" : ""}`}>
        <div className="dstrip" key={run} style={{ "--n": strip.length - 1, "--ms": `${ROLL_MS}ms` } as CSSProperties} aria-hidden>
          {strip.map((g, i) => <div key={i}><GameCover kind="header" appId={g.appId} name={g.name} headerUrl={g.headerUrl} /></div>)}
        </div>
      </div>
      <h2 className="wide" role="status">{done ? won.name : "\u00a0"}</h2>
      <div className="actions">
        <button className="btn" onClick={onClose}>{t("Kapat")}</button>
        <button className="btn" disabled={!done || pool.length < 2} onClick={again}>{t("Yeniden at")}</button>
        <button className="btn accent" disabled={!done} onClick={() => onOpen(won.gameId)}>{t("Oyuna git")}</button>
      </div>
    </Modal>
  );
}
