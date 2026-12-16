import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Status } from "./Setup";

/** Motor durumu (giriş, Steam, aktarım, şu an oyunda); değiştikçe güncellenir. */
export function useStatus(): Status | null {
  const [st, setSt] = useState<Status | null>(null);
  useEffect(() => {
    invoke<Status>("get_status").then(setSt);
    const off = listen<Status>("status:changed", (e) => setSt(e.payload));
    return () => {
      off.then((f) => f());
    };
  }, []);
  return st;
}
