// Yalnızca geliştirme: ana pencereyi tarayıcıda örnek (anonim) verilerle açar. Kurulum dosyasına girmez.
// Adres: http://localhost:1420/preview.html  (?empty=1 → hiç başarımı olmayan yeni kullanıcı, ?kurulum=giris|gizli|aktarim → kurulum aşaması, ?bildirim=1 → bütün bildirimler)
import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/mona-sans/wdth.css";
import "../theme.css";
import { installMock } from "./mock";
import { MainRoot } from "../main/MainRoot";
import { Toasts } from "./Toasts";

const q = new URLSearchParams(location.search);
installMock(q.has("empty"), q.get("kurulum"));
ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {q.has("bildirim") ? <Toasts /> : <MainRoot />}
  </React.StrictMode>,
);
