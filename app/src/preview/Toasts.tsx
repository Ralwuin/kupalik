import { useState } from "react";
import { Toast, type ToastPayload } from "../toast/Toast";

const icon = (app: number, hash: string) => `https://shared.fastly.steamstatic.com/community_assets/images/apps/${app}/${hash}.jpg`;
const mk = (o: Partial<ToastPayload>): ToastPayload => ({
  kind: "unlock", appId: 1, tier: null, title: "", description: "", iconUrl: null, gameName: "", percent: null, points: null, levelUp: null, extraCount: null, ...o,
});
const ALL = [
  mk({ tier: "bronze", title: "Deli Kurt", percent: 20.5, iconUrl: icon(2694490, "f4869303d8dadc2425844b54ed9609da35df18cf") }),
  mk({ tier: "silver", title: "Hazine Avcısı", percent: 10.9, iconUrl: icon(2694490, "3262dc7b924e408c631d5da2613cf0f1279902fd") }),
  mk({ tier: "gold", title: "Saksı Değilim Ben", percent: 0.5, levelUp: 144, iconUrl: icon(2073850, "2a061aee264f7e12833b27c47284ec8c5ec33c0b") }),
  mk({ kind: "platinum", appId: 1245620, tier: "platinum", title: "ELDEN RING", description: "Platin · 42/42 başarım" }),
  mk({ kind: "summary", title: "+8 başarım daha", tiers: ["platinum", "gold", "silver", "silver", "bronze", "bronze", "bronze", "bronze"] }),
  mk({ kind: "summary", title: "Sen yokken 5 başarım açtın" }),
  mk({ title: "Oranı bilinmeyen, adı da kutuya sığmayacak kadar uzun bir başarım" }),
  mk({ tier: "gold", title: "Görseli olmayan, adı uzun bir başarım daha", percent: 1.2, levelUp: 145 }),
];

/** Bütün bildirimler, gerçek pencere ölçüsünde (400×156) yan yana. */
export function Toasts() {
  const [run, setRun] = useState(0);
  return (
    <div style={{ padding: 16, background: "#4a5a48", minHeight: "100vh" }}>
      <button onClick={() => setRun(run + 1)}>Yeniden oynat</button>
      <div key={run} style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
        {ALL.map((p, i) => <div key={i} style={{ position: "relative", width: 400, height: 156, overflow: "hidden" }}><Toast p={p} leaving={false} /></div>)}
      </div>
    </div>
  );
}
