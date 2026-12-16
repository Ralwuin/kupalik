// Kupa seviyesi seslerini üretir: 44,1 kHz, 16-bit, mono WAV; çan tınısı (temel + 2. ve 3. harmonik, üstel sönüm)
// ve hafif yankı kuyruğu; tepe −6 dBFS. Çalıştır: node app/scripts/make-sounds.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 44100;
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'src-tauri', 'sounds');
mkdirSync(out, { recursive: true });

/** notes: [frekans Hz, başlangıç sn], sürüm: toplam uzunluk sn, sönüm: notanın sönüm süresi sn */
function render(notes, length, decay) {
  const n = Math.round(RATE * length);
  const buf = new Float64Array(n);
  for (const [f, start] of notes) {
    const s0 = Math.round(start * RATE);
    for (let i = s0; i < n; i++) {
      const t = (i - s0) / RATE;
      const attack = Math.min(1, t / 0.006); // tık sesi olmasın diye 6 ms yumuşak giriş
      const env = attack * Math.exp(-t / decay);
      // çan: temel ton baskın, üst harmonikler daha hızlı söner
      const v = Math.sin(2 * Math.PI * f * t) * 1.0
        + Math.sin(2 * Math.PI * f * 2 * t) * 0.32 * Math.exp(-t / (decay * 0.5))
        + Math.sin(2 * Math.PI * f * 3.01 * t) * 0.12 * Math.exp(-t / (decay * 0.3));
      buf[i] += v * env;
    }
  }
  // hafif yankı: iki gecikmeli, kısık kopya
  for (const [delay, gain] of [[0.083, 0.22], [0.147, 0.12]]) {
    const d = Math.round(delay * RATE);
    for (let i = n - 1; i >= d; i--) buf[i] += buf[i - d] * gain;
  }
  // son 40 ms'de sessizliğe in
  const fade = Math.round(0.04 * RATE);
  for (let i = 0; i < fade; i++) buf[n - 1 - i] *= i / fade;
  // tepe −6 dBFS
  const peak = buf.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  const scale = 0.5 / peak;
  const pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, buf[i] * scale)) * 32767), i * 2);
  return pcm;
}

function wav(pcm) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

const sounds = {
  bronze: render([[659.25, 0]], 0.35, 0.12),
  silver: render([[659.25, 0], [880, 0.11]], 0.45, 0.14),
  gold: render([[659.25, 0], [880, 0.1], [1174.66, 0.2]], 0.6, 0.16),
  platinum: render([[523.25, 0], [659.25, 0.06], [783.99, 0.12], [1046.5, 0.2], [1318.51, 0.32]], 1.4, 0.38),
};

for (const [name, pcm] of Object.entries(sounds)) {
  const file = join(out, `${name}.wav`);
  writeFileSync(file, wav(pcm));
  console.log(`${name}.wav ${(pcm.length / 1024).toFixed(0)} KB`);
}
