import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "./setup.css";

export interface Status {
  signedIn: boolean;
  steamFound: boolean;
  privacyOk: boolean | null;
  importing: number | null;
  lastSync: number | null;
  nowPlaying: number | null;
  error: string | null;
}

const timeAgo = (ts: number) => {
  const s = Math.max(0, Math.round(Date.now() / 1000 - ts));
  if (s < 60) return "az önce";
  if (s < 3600) return `${Math.round(s / 60)} dk önce`;
  return `${Math.round(s / 3600)} sa önce`;
};

// Faz 2a: giriş, ilk kurulum ve durum. Profil, oyunlar ve ayarlar ekranları Faz 2b'de gelir.
export function Setup() {
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    invoke<Status>("get_status").then(setSt);
    const off = listen<Status>("status:changed", (e) => setSt(e.payload));
    return () => {
      off.then((f) => f());
    };
  }, []);

  const login = async () => {
    setBusy(true);
    setErr(null);
    try {
      await invoke("start_login");
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };

  const retry = async () => {
    setBusy(true);
    await invoke("retry_setup").finally(() => setBusy(false));
  };

  if (!st) return null;

  return (
    <div className="setup">
      <div className="card">
        <div className="mark"><i />kupalık</div>

        {!st.steamFound && (
          <p className="warn">Bu bilgisayarda Steam bulunamadı. Başarımları anında yakalamak için Steam kurulu ve açık olmalı.</p>
        )}

        {!st.signedIn && (
          <>
            <h1>Steam ile giriş yap</h1>
            <p className="t2">
              Tarayıcında Steam'in kendi giriş sayfası açılacak. Şifren bize hiç gelmez; adres çubuğunda
              <b> steamcommunity.com</b> yazdığından emin ol.
            </p>
            <button className="primary" onClick={login} disabled={busy}>
              {busy ? "Tarayıcıda giriş bekleniyor…" : "Steam ile giriş yap"}
            </button>
            {err && <p className="error">{err}</p>}
          </>
        )}

        {st.signedIn && st.privacyOk === false && (
          <>
            <h1>Steam profilin gizli</h1>
            <p className="t2">
              Başarımlarını okuyabilmemiz için Steam profilinde <b>Oyun ayrıntıları</b> herkese açık olmalı:
              Steam → Profil → Profili düzenle → Gizlilik ayarları → Oyun ayrıntıları: <b>Herkese açık</b>.
            </p>
            <button className="primary" onClick={retry} disabled={busy}>Değiştirdim, tekrar dene</button>
          </>
        )}

        {st.signedIn && st.importing != null && (
          <>
            <h1>Başarımların aktarılıyor</h1>
            <p className="t2">İlk kurulumda bütün Steam geçmişin aktarılır. Büyük kütüphanelerde birkaç dakika sürebilir.</p>
            <div className="progress"><i /></div>
            <p className="mono t2">Kalan oyun: {st.importing}</p>
          </>
        )}

        {st.signedIn && st.privacyOk !== false && st.importing == null && (
          <>
            <h1>Kupalık çalışıyor</h1>
            <p className="t2">
              Pencereyi kapatabilirsin; Kupalık saatin yanındaki simgede çalışmaya devam eder ve bir başarım açtığın an
              seni haber verir.
            </p>
            <ul className="facts">
              <li><span>Son eşitleme</span><b>{st.lastSync ? timeAgo(st.lastSync) : "—"}</b></li>
              <li><span>Şu an oyunda</span><b>{st.nowPlaying ? "Evet" : "Hayır"}</b></li>
            </ul>
            <p className="t3 small">Profil, oyunlar ve ayarlar ekranları bir sonraki sürümde geliyor.</p>
          </>
        )}

        {st.error && <p className="error">{st.error}</p>}
      </div>
    </div>
  );
}
