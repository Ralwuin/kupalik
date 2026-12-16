import { useEffect, useState } from "react";
import { useNav, type Screen } from "./nav";
import type { Status } from "./Setup";
import { loadGames, loadProfile, invalidate } from "./store";
import { fmtInt, timeAgoTr } from "./format";
import { TitleBar } from "./ui/TitleBar";
import { ProfileScreen } from "./profile/ProfileScreen";
import { GamesScreen } from "./games/GamesScreen";
import { GameScreen } from "./games/GameScreen";
import { EditScreen } from "./edit/EditScreen";
import { SettingsScreen } from "./settings/SettingsScreen";
import "./shell.css";

const ICONS = {
  profile: <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 5-6 8-6s6.5 2 8 6" /></svg>,
  games: <svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="3" /><path d="M8 12h3M9.5 10.5v3M15 11h.01M17 13h.01" /></svg>,
  settings: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></svg>,
};

const MENU: { key: "profile" | "games" | "settings"; label: string }[] = [
  { key: "profile", label: "Profilim" },
  { key: "games", label: "Oyunlar" },
  { key: "settings", label: "Ayarlar" },
];

const section = (s: Screen) => (s.name === "game" ? "games" : s.name === "edit" ? "profile" : s.name);

export function Shell(props: { status: Status }) {
  const nav = useNav();
  const st = props.status;
  const [counts, setCounts] = useState<{ achievements: number; games: number } | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);

  // Eşitleme bitince önbelleği tazele; alt bilgideki sayıları güncelle.
  useEffect(() => {
    if (st.lastSync) invalidate();
    Promise.all([loadProfile(), loadGames()])
      .then(([p, g]) => setCounts({ achievements: p.achievementCount, games: g.length }))
      .catch(() => {});
  }, [st.lastSync]);

  useEffect(() => {
    if (!st.nowPlaying) return setPlaying(null);
    loadGames()
      .then((g) => setPlaying(g.find((x) => x.appId === st.nowPlaying)?.name ?? null))
      .catch(() => setPlaying(null));
  }, [st.nowPlaying]);

  const s = nav.screen;
  return (
    <div className="app">
      <TitleBar status={st} playing={playing} />
      <div className="body">
        <nav className="side">
          {MENU.map((m) => (
            <button key={m.key} className={`nv ${section(s) === m.key ? "on" : ""}`} onClick={() => nav.go({ name: m.key })}>
              {ICONS[m.key]}
              {m.label}
            </button>
          ))}
          <div className="sync">
            Son eşitleme: {st.lastSync ? timeAgoTr(new Date(st.lastSync * 1000).toISOString()) : "—"}
            {counts && (
              <>
                <br />
                {fmtInt(counts.achievements)} başarım · {fmtInt(counts.games)} oyun
              </>
            )}
          </div>
        </nav>
        <main className="main" key={JSON.stringify(s)}>
          {s.name === "profile" && <ProfileScreen nav={nav} />}
          {s.name === "games" && <GamesScreen nav={nav} />}
          {s.name === "game" && <GameScreen nav={nav} gameId={s.gameId} />}
          {s.name === "edit" && <EditScreen nav={nav} />}
          {s.name === "settings" && <SettingsScreen nav={nav} />}
        </main>
      </div>
    </div>
  );
}
