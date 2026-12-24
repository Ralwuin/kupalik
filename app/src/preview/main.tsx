// Yalnızca geliştirme: ana pencereyi tarayıcıda örnek (anonim) verilerle açar. Kurulum dosyasına girmez.
// Adres: http://localhost:1420/preview.html  (?empty=1 → hiç başarımı olmayan yeni kullanıcı)
import React from "react";
import ReactDOM from "react-dom/client";
import "../theme.css";
import { installMock } from "./mock";
import { MainRoot } from "../main/MainRoot";

installMock(new URLSearchParams(location.search).has("empty"));
ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <MainRoot />
  </React.StrictMode>,
);
