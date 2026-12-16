import { isAllowedNext, withSessionFragment } from './redirects.ts';

const SITE = ['https://kupalik.vercel.app'];

test('loopback callback on any port is allowed', () => {
  expect(isAllowedNext('http://127.0.0.1:53111/callback', [])).toBe(true);
});

test('loopback without a port is rejected', () => {
  expect(isAllowedNext('http://127.0.0.1/callback', [])).toBe(false);
});

test('look-alike hosts and other loopback names are rejected', () => {
  expect(isAllowedNext('http://127.0.0.1.evil.com:80/callback', [])).toBe(false);
  expect(isAllowedNext('http://localhost:5000/callback', [])).toBe(false);
  expect(isAllowedNext('https://127.0.0.1:5000/callback', [])).toBe(false);
  expect(isAllowedNext('http://127.0.0.1:5000/other', [])).toBe(false);
});

test('foreign and script urls are rejected', () => {
  expect(isAllowedNext('https://evil.com', SITE)).toBe(false);
  expect(isAllowedNext('javascript:alert(1)', SITE)).toBe(false);
  expect(isAllowedNext('not a url', SITE)).toBe(false);
});

test('listed site origins are allowed', () => {
  expect(isAllowedNext('https://kupalik.vercel.app/auth', SITE)).toBe(true);
  expect(isAllowedNext('https://kupalik.vercel.app.evil.com/auth', SITE)).toBe(false);
});

test('withSessionFragment puts tokens after # not ?', () => {
  const out = withSessionFragment('http://127.0.0.1:5555/callback', { accessToken: 'AT', refreshToken: 'RT', expiresAt: 1800000000 });
  expect(out).not.toContain('?access_token');
  const url = new URL(out);
  expect(url.search).toBe('');
  const frag = new URLSearchParams(url.hash.slice(1));
  expect(frag.get('access_token')).toBe('AT');
  expect(frag.get('refresh_token')).toBe('RT');
  expect(frag.get('expires_at')).toBe('1800000000');
});

test('the desktop return address may carry the per-login state, and the session fragment keeps it', () => {
  const next = 'http://127.0.0.1:5555/callback?s=abc123';
  expect(isAllowedNext(next, [])).toBe(true);
  const out = new URL(withSessionFragment(next, { accessToken: 'a', refreshToken: 'r', expiresAt: 1 }));
  expect(out.searchParams.get('s')).toBe('abc123');
  expect(out.hash).toContain('refresh_token=r');
});
