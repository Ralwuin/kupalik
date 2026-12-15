import { buildSteamLoginUrl, verifySteamAssertion, OpenIdError, STEAM_OPENID_ENDPOINT } from './openid.ts';

const RETURN_TO = 'https://ref.supabase.co/functions/v1/steam-callback';

function assertion(overrides: Record<string, string> = {}) {
  return new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'id_res',
    'openid.op_endpoint': STEAM_OPENID_ENDPOINT,
    'openid.claimed_id': 'https://steamcommunity.com/openid/id/76561198000000000',
    'openid.identity': 'https://steamcommunity.com/openid/id/76561198000000000',
    'openid.return_to': `${RETURN_TO}?next=http%3A%2F%2F127.0.0.1%3A5555%2Fcallback`,
    'openid.response_nonce': '2026-12-15T10:00:00Zabc',
    'openid.assoc_handle': '1234567890',
    'openid.signed': 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
    'openid.sig': 'c2ln',
    ...overrides,
  });
}

function steamSays(body: string) {
  const requests: { method: string; body: string }[] = [];
  const fn = (async (_url: string | URL | Request, init?: RequestInit) => {
    requests.push({ method: init?.method ?? 'GET', body: String(init?.body ?? '') });
    return new Response(body, { status: 200 });
  }) as typeof fetch;
  return { fn, requests };
}

async function codeOf(p: Promise<unknown>): Promise<string> {
  try { await p; } catch (e) { expect(e).toBeInstanceOf(OpenIdError); return (e as OpenIdError).code; }
  throw new Error('expected OpenIdError');
}

test('buildSteamLoginUrl includes identifier_select and return_to', () => {
  const url = new URL(buildSteamLoginUrl(`${RETURN_TO}?next=x`, 'https://ref.supabase.co'));
  expect(url.origin + url.pathname).toBe(STEAM_OPENID_ENDPOINT);
  const p = url.searchParams;
  expect(p.get('openid.mode')).toBe('checkid_setup');
  expect(p.get('openid.ns')).toBe('http://specs.openid.net/auth/2.0');
  expect(p.get('openid.identity')).toBe('http://specs.openid.net/auth/2.0/identifier_select');
  expect(p.get('openid.claimed_id')).toBe('http://specs.openid.net/auth/2.0/identifier_select');
  expect(p.get('openid.return_to')).toBe(`${RETURN_TO}?next=x`);
  expect(p.get('openid.realm')).toBe('https://ref.supabase.co');
});

test('verify returns steamId when Steam says is_valid:true', async () => {
  const steam = steamSays('ns:http://specs.openid.net/auth/2.0\nis_valid:true\n');
  expect(await verifySteamAssertion(assertion(), RETURN_TO, steam.fn)).toBe('76561198000000000');
  expect(steam.requests).toHaveLength(1);
  expect(steam.requests[0].method).toBe('POST');
  expect(steam.requests[0].body).toContain('openid.mode=check_authentication');
  expect(steam.requests[0].body).toContain('openid.sig=c2ln');
});

test('verify rejects is_valid:false', async () => {
  const steam = steamSays('ns:http://specs.openid.net/auth/2.0\nis_valid:false\n');
  expect(await codeOf(verifySteamAssertion(assertion(), RETURN_TO, steam.fn))).toBe('INVALID');
});

test('verify rejects foreign op_endpoint without calling Steam', async () => {
  const steam = steamSays('is_valid:true\n');
  const p = assertion({ 'openid.op_endpoint': 'https://evil.example/openid/login' });
  expect(await codeOf(verifySteamAssertion(p, RETURN_TO, steam.fn))).toBe('NOT_STEAM');
  expect(steam.requests).toHaveLength(0);
});

test('verify rejects return_to of another site', async () => {
  const steam = steamSays('is_valid:true\n');
  const p = assertion({ 'openid.return_to': 'https://evil.example/steam-callback' });
  expect(await codeOf(verifySteamAssertion(p, RETURN_TO, steam.fn))).toBe('BAD_RETURN_TO');
});

test('verify rejects malformed claimed_id', async () => {
  const steam = steamSays('is_valid:true\n');
  const p = assertion({ 'openid.claimed_id': 'https://steamcommunity.com/openid/id/123' });
  expect(await codeOf(verifySteamAssertion(p, RETURN_TO, steam.fn))).toBe('BAD_CLAIMED_ID');
});
