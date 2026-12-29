import { setLang } from "./i18n";
import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/mona-sans/wdth.css";
import "./theme.css";
import { ToastRoot } from "./toast/ToastRoot";
import { MainRoot } from "./main/MainRoot";

// Aynı ön yüz iki pencerede çalışır: #toast bildirim penceresi, #main ana pencere.
// Çekirdek pencereyi açarken yazar (lib.rs); bildirim penceresinin dili her bildirimle gelir.
setLang((window as { __KUPALIK_LANG__?: string }).__KUPALIK_LANG__);

const isToast = window.location.hash === "#toast";
if (isToast) document.body.classList.add("toast-body");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>{isToast ? <ToastRoot /> : <MainRoot />}</React.StrictMode>,
);
