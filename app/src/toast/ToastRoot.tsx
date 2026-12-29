import { setLang } from "../i18n";
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Toast, type ToastPayload } from "./Toast";

// Bildirim penceresinin kökü: çekirdekten gelen "toast:show" / "toast:hide" olaylarını çizer.
export function ToastRoot() {
  const [p, setP] = useState<ToastPayload | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [key, setKey] = useState(0);

  useEffect(() => {
    const offShow = listen<ToastPayload>("toast:show", (e) => {
      setLeaving(false);
      setLang(e.payload.lang);
      setP(e.payload);
      setKey((k) => k + 1); // aynı tür üst üste gelse de animasyon baştan oynar
    });
    const offHide = listen("toast:hide", () => setLeaving(true));
    return () => {
      offShow.then((f) => f());
      offHide.then((f) => f());
    };
  }, []);

  if (!p) return null;
  return (
    <div className="stage">
      <Toast key={key} p={p} leaving={leaving} />
    </div>
  );
}
