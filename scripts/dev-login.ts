// Uçtan uca deneme: Steam ile giriş → kütüphane aktarımı → seviye/puan özeti.
// Masaüstü uygulaması aynı "loopback" giriş akışını kullanacak. Çalıştır: npm run dev:login

import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { createClient } from '@supabase/supabase-js';
import { levelFor } from '../supabase/functions/_shared/scoring.ts';

const env = Object.fromEntries(readFileSync('.env', 'utf8').split(/\r?\n/)
  .filter((l) => l && !l.startsWith('#') && l.includes('='))
  .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
const SUPABASE_URL: string = env.SUPABASE_URL;
const ANON: string = env.SUPABASE_ANON_KEY;
const FN = `${SUPABASE_URL}/functions/v1`;

interface Tokens { access_token?: string; refresh_token?: string; error?: string }

const CALLBACK_PAGE = `<!doctype html><meta charset="utf-8"><title>Kupalık</title>
<body style="font-family:system-ui;background:#0b0d10;color:#eceef1;display:grid;place-items:center;height:100vh;margin:0">
<p id="m">Giriş tamamlanıyor…</p>
<script>
  const p = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
  history.replaceState(null, '', location.pathname);
  fetch('/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) })
    .then(() => { document.getElementById('m').textContent = p.error ? 'Giriş başarısız: ' + p.error : 'Giriş tamam, bu sekmeyi kapatabilirsin.'; });
</script></body>`;

function waitForLogin(): Promise<{ tokens: Tokens; port: number }> {
  return new Promise((resolve, reject) => {
    let port = 0;
    const server = createServer((req, res) => {
      if (req.method === 'GET' && req.url?.startsWith('/callback')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(CALLBACK_PAGE);
      } else if (req.method === 'POST' && req.url === '/token') {
        let body = '';
        req.on('data', (c) => (body += c)).on('end', () => {
          res.writeHead(204).end();
          server.close();
          clearTimeout(timer);
          resolve({ tokens: JSON.parse(body || '{}'), port });
        });
      } else {
        res.writeHead(404).end();
      }
    });
    const timer = setTimeout(() => { server.close(); reject(new Error('5 dakika içinde giriş yapılmadı.')); }, 5 * 60_000);
    server.listen(0, '127.0.0.1', () => {
      port = (server.address() as AddressInfo).port;
      const loginUrl = `${FN}/steam-login?next=${encodeURIComponent(`http://127.0.0.1:${port}/callback`)}`;
      console.log('Tarayıcıda Steam giriş sayfası açılıyor. Açılmazsa bu adresi kopyala:\n' + loginUrl + '\n');
      if (process.platform === 'win32') spawn('rundll32', ['url.dll,FileProtocolHandler', loginUrl], { detached: true, stdio: 'ignore' }).unref();
    });
  });
}

async function call(path: string, token: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${FN}/${path}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, apikey: ANON } });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const { tokens } = await waitForLogin();
  if (tokens.error || !tokens.access_token) throw new Error(`Giriş başarısız: ${tokens.error ?? 'oturum gelmedi'}`);
  const token = tokens.access_token;
  const userId = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub as string;
  console.log('Giriş başarılı. Steam kütüphanen okunuyor…');

  const lib = await call('sync-library', token);
  if (lib.status === 409) {
    throw new Error('Steam profilinde "Oyun ayrıntıları" herkese açık olmalı: Profil → Profili düzenle → Gizlilik ayarları.');
  }
  if (lib.status !== 200) throw new Error(`Kütüphane okunamadı (${lib.status}): ${JSON.stringify(lib.body)}`);
  console.log(`Aktarılacak oyun: ${lib.body.pending}`);

  for (;;) {
    const r = await call('sync-games', token);
    if (r.status === 429 || r.body.rateLimited) {
      console.log('Steam yavaşlamamızı istedi, 60 sn bekleniyor…');
      await sleep(60_000);
      continue;
    }
    if (r.status !== 200) throw new Error(`Aktarım hatası (${r.status}): ${JSON.stringify(r.body)}`);
    console.log(`İşlenen oyun: ${r.body.processed} / kalan: ${r.body.remaining}`);
    if (r.body.remaining === 0) break;
  }

  const db = createClient(SUPABASE_URL, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const p = await db.from('profiles').select('persona_name, total_points, achievement_count, platinum_count').eq('id', userId).single();
  if (p.error) throw new Error(`Profil okunamadı: ${p.error.message}`);
  const lv = levelFor(p.data.total_points);
  console.log(`\n${p.data.persona_name}`);
  console.log(`Seviye ${lv.level}  (${lv.intoLevel} / ${lv.neededForNext} puan)`);
  console.log(`Toplam puan: ${p.data.total_points}  ·  Başarım: ${p.data.achievement_count}  ·  Platin: ${p.data.platinum_count}`);
}

main().catch((e) => { console.error('\n' + (e instanceof Error ? e.message : e)); process.exit(1); });
