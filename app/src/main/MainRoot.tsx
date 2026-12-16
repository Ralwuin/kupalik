import { Setup } from "./Setup";
import { Shell } from "./Shell";
import { useStatus } from "./status";
import { TitleBar } from "./ui/TitleBar";
import "./shell.css";

// Ana pencerenin kökü: giriş / ilk kurulum bitene kadar kurulum ekranı, sonra profil, oyunlar, ayarlar.
export function MainRoot() {
  const st = useStatus();
  const ready = !!st && st.signedIn && st.importing == null && st.privacyOk !== false;
  if (st && ready) return <Shell status={st} />;
  return (
    <div className="app">
      <TitleBar status={st} />
      <div className="setup-frame">
        <Setup />
      </div>
    </div>
  );
}
