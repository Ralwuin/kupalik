import { rich, t } from "../i18n";
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useStatus } from "./status";
import { MedalIcon } from "../medal/Medal";
import { errorText } from "./api";
import { timeAgo } from "./format";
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

// Giriş, ilk kurulum ve durum; kurulum bitince pencere profil, oyunlar ve ayarlar ekranlarına geçer.
export function Setup() {
  const st = useStatus();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const login = async () => {
    setBusy(true);
    setErr(null);
    try {
      await invoke("start_login");
    } catch (e) {
      setErr(errorText(e));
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
      <div className="spot" aria-hidden><i /><i /><MedalIcon kind="gold" size={132} /></div>
      <div className="setup-text">
        {!st.steamFound && (
          <p className="warn">{t("Bu bilgisayarda Steam bulunamadı. Başarımları anında yakalamak için Steam kurulu ve açık olmalı.")}</p>
        )}

        {!st.signedIn && (
          <>
            <h1 className="wide">{t("Steam ile giriş yap")}</h1>
            <p className="t2">
              {rich("Tarayıcında Steam'in kendi giriş sayfası açılacak. Şifren bize hiç gelmez; adres çubuğunda **steamcommunity.com** yazdığından emin ol.")}
            </p>
            <button className="btn accent big" onClick={login} disabled={busy}>
              {busy ? t("Tarayıcıda giriş bekleniyor…") : t("Steam ile giriş yap")}
            </button>
            {err && <p className="error">{err}</p>}
          </>
        )}

        {st.signedIn && st.privacyOk === false && (
          <>
            <h1 className="wide">{t("Steam profilin gizli")}</h1>
            <p className="t2">
              {rich("Başarımlarını okuyabilmemiz için Steam profilinde **Oyun ayrıntıları** herkese açık olmalı: Steam → Profil → Profili düzenle → Gizlilik ayarları → Oyun ayrıntıları: **Herkese açık**.")}
            </p>
            <button className="btn accent big" onClick={retry} disabled={busy}>{t("Değiştirdim, tekrar dene")}</button>
          </>
        )}

        {st.signedIn && st.privacyOk !== false && st.importing != null && (
          <>
            <h1 className="wide">{t("Başarımların aktarılıyor")}</h1>
            <p className="t2">{t("İlk kurulumda bütün Steam geçmişin aktarılır. Büyük kütüphanelerde birkaç dakika sürebilir.")}</p>
            <div className="sweep"><i /></div>
            <p className="t2">{st.importing > 0 ? t("Kalan oyun: {n}", { n: st.importing }) : t("Kütüphanen okunuyor…")}</p>
          </>
        )}

        {st.signedIn && st.privacyOk !== false && st.importing == null && (
          <>
            <h1 className="wide">{t("Kupalık çalışıyor")}</h1>
            <p className="t2">
              {t("Pencereyi kapatabilirsin; Kupalık saatin yanındaki simgede çalışmaya devam eder ve bir başarım açtığın an sana haber verir.")}
            </p>
            <ul className="facts">
              <li><span>{t("Son eşitleme")}</span><b>{st.lastSync ? timeAgo(new Date(st.lastSync * 1000).toISOString()) : "—"}</b></li>
              <li><span>{t("Şu an oyunda")}</span><b>{st.nowPlaying ? t("Evet") : t("Hayır")}</b></li>
            </ul>
          </>
        )}

        {st.error && <p className="error">{t(st.error)}</p>}
      </div>
    </div>
  );
}
