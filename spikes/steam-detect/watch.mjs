// DENEME (atılabilir kod): Steam başarım açılınca yerel dosyayı ne kadar hızlı güncelliyor, hangi başarım olduğu okunabiliyor mu?
// Çalıştır: node spikes/steam-detect/watch.mjs   (Ctrl+C ile durdur)

import { execSync } from 'node:child_process';
import { readFileSync, readdirSync, watch, existsSync } from 'node:fs';
import { join } from 'node:path';

const reg = (name) => {
  try {
    const out = execSync(`reg query "HKCU\\Software\\Valve\\Steam" /v ${name}`, { encoding: 'utf8' });
    return out.match(new RegExp(`${name}\\s+REG_\\w+\\s+(.+)`))?.[1].trim();
  } catch { return undefined; }
};

const steamPath = reg('SteamPath');
const dir = join(steamPath, 'appcache', 'stats');
const ts = () => new Date().toISOString().slice(11, 23);

// Valve ikili KeyValues çözücü.
function parseKV(buf) {
  let i = 0;
  const cstr = () => { const s = i; while (buf[i] !== 0) i++; const v = buf.toString('utf8', s, i); i++; return v; };
  function obj() {
    const o = {};
    for (;;) {
      const t = buf[i++];
      if (t === 0x08 || t === 0x0b || t === undefined) return o;
      const k = cstr();
      switch (t) {
        case 0x00: o[k] = obj(); break;
        case 0x01: o[k] = cstr(); break;
        case 0x02: case 0x04: case 0x06: o[k] = buf.readInt32LE(i); i += 4; break;
        case 0x03: o[k] = buf.readFloatLE(i); i += 4; break;
        case 0x07: o[k] = buf.readBigUInt64LE(i); i += 8; break;
        case 0x0a: o[k] = buf.readBigInt64LE(i); i += 8; break;
        default: throw new Error(`unknown KV type 0x${t.toString(16)} at ${i - 1}`);
      }
    }
  }
  return obj();
}

const read = (f) => parseKV(readFileSync(join(dir, f)));

/** UserGameStats içindeki her stat'ın 'data' bit alanı: statId → int32 */
function bitfields(stats) {
  const cache = stats.cache ?? stats;
  const out = {};
  for (const [k, v] of Object.entries(cache)) if (v && typeof v === 'object' && 'data' in v) out[k] = v.data >>> 0;
  return out;
}

/** Şemadan bit → başarım adı: `${statId}:${bit}` → { api, name } */
function achievementNames(appId) {
  const f = `UserGameStatsSchema_${appId}.bin`;
  if (!existsSync(join(dir, f))) return {};
  const root = read(f);
  const app = root[appId] ?? Object.values(root)[0];
  const out = {};
  for (const [statId, stat] of Object.entries(app?.stats ?? {})) {
    for (const [bit, b] of Object.entries(stat?.bits ?? {})) {
      const display = b.display?.name;
      out[`${statId}:${bit}`] = { api: b.name, name: display?.turkish ?? display?.english ?? (typeof display === 'string' ? display : b.name) };
    }
  }
  return out;
}

const snapshot = new Map();
let parsed = 0, failed = 0;
for (const f of readdirSync(dir).filter((f) => f.startsWith('UserGameStats_'))) {
  try { snapshot.set(f, bitfields(read(f))); parsed++; } catch { failed++; }
}
console.log(`[${ts()}] Steam: ${steamPath}`);
console.log(`[${ts()}] İzleniyor: ${dir}  (çözülen dosya: ${parsed}, çözülemeyen: ${failed})`);
console.log(`[${ts()}] Şu an çalışan oyun (RunningAppID): ${Number(reg('RunningAppID'))}`);
if (process.argv.includes('--check')) {
  // Kendi kendini doğrulama: bir dosyadaki açık bitleri şemadaki adlarla eşle.
  const [f, bf] = [...snapshot].find(([, b]) => Object.values(b).some((v) => v)) ?? [];
  if (f) {
    const appId = f.match(/_(\d+)\.bin$/)[1];
    const names = achievementNames(appId);
    const open = Object.entries(bf).flatMap(([s, v]) => [...Array(32).keys()].filter((b) => v & (1 << b)).map((b) => names[`${s}:${b}`]?.name ?? `?${s}:${b}`));
    console.log(`Örnek: ${f} → ${open.length} açık başarım, ilk üçü: ${open.slice(0, 3).join(', ')}`);
  }
  process.exit(0);
}

watch(dir, (event, f) => {
  if (!f || !f.startsWith('UserGameStats_') || !f.endsWith('.bin')) return;
  const at = ts();
  setTimeout(() => { // dosya yazımı bitsin
    let now;
    try { now = bitfields(read(f)); } catch (e) { console.log(`[${at}] ${f} değişti ama çözülemedi: ${e.message}`); return; }
    const before = snapshot.get(f) ?? {};
    snapshot.set(f, now);
    const appId = f.match(/_(\d+)\.bin$/)?.[1];
    const names = achievementNames(appId);
    const newly = [];
    for (const [stat, v] of Object.entries(now)) {
      const added = v & ~(before[stat] ?? 0);
      // Yalnızca şemada başarım biti olarak tanımlı bitler; diğer istatistikler (sayaçlar) başarım değildir.
      for (let b = 0; b < 32; b++) if (added & (1 << b) && names[`${stat}:${b}`]) newly.push(names[`${stat}:${b}`]);
    }
    console.log(`[${at}] ${event} ${f}  app=${appId}  RunningAppID=${Number(reg('RunningAppID'))}`);
    for (const a of newly) console.log(`         ★ YENİ BAŞARIM: ${a.name}  (${a.api})`);
    if (!newly.length) console.log('         (yeni açılan başarım yok — başka bir istatistik değişmiş olabilir)');
  }, 150);
});
