import { buildSteamLoginUrl, verifySteamAssertion, OpenIdError, STEAM_OPENID_ENDPOINT } from './openid.ts';

const NOW = new Date('2026-12-15T10:01:00Z');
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
  expect(await verifySteamAssertion(assertion(), RETURN_TO, steam.fn, NOW)).toBe('76561198000000000');
  expect(steam.requests).toHaveLength(1);
  expect(steam.requests[0].method).toBe('POST');
  expect(steam.requests[0].body).toContain('openid.mode=check_authentication');
  expect(steam.requests[0].body).toContain('openid.sig=c2ln');
});

test('verify rejects is_valid:false', async () => {
  const steam = steamSays('ns:http://specs.openid.net/auth/2.0\nis_valid:false\n');
  expect(await codeOf(verifySteamAssertion(assertion(), RETURN_TO, steam.fn, NOW))).toBe('INVALID');
});

test('verify rejects foreign op_endpoint without calling Steam', async () => {
  const steam = steamSays('is_valid:true\n');
  const p = assertion({ 'openid.op_endpoint': 'https://evil.example/openid/login' });
  expect(await codeOf(verifySteamAssertion(p, RETURN_TO, steam.fn, NOW))).toBe('NOT_STEAM');
  expect(steam.requests).toHaveLength(0);
});

test('verify rejects return_to of another site', async () => {
  const steam = steamSays('is_valid:true\n');
  const p = assertion({ 'openid.return_to': 'https://evil.example/steam-callback' });
  expect(await codeOf(verifySteamAssertion(p, RETURN_TO, steam.fn, NOW))).toBe('BAD_RETURN_TO');
});

test('verify rejects malformed claimed_id', async () => {
  const steam = steamSays('is_valid:true\n');
  const p = assertion({ 'openid.claimed_id': 'https://steamcommunity.com/openid/id/123' });
  expect(await codeOf(verifySteamAssertion(p, RETURN_TO, steam.fn, NOW))).toBe('BAD_CLAIMED_ID');
});

test('verify rejects a response_nonce older than 5 minutes', async () => {
  const steam = steamSays('is_valid:true\n');
  const later = new Date('2026-12-15T10:06:00Z');
  expect(await codeOf(verifySteamAssertion(assertion(), RETURN_TO, steam.fn, later))).toBe('STALE');
  expect(steam.requests).toHaveLength(0);
});

test('verify rejects a malformed response_nonce', async () => {
  const steam = steamSays('is_valid:true\n');
  const p = assertion({ 'openid.response_nonce': 'garbage' });
  expect(await codeOf(verifySteamAssertion(p, RETURN_TO, steam.fn, NOW))).toBe('STALE');
});

test('verify rejects when return_to or nonce are not covered by the signature', async () => {
  const steam = steamSays('is_valid:true\n');
  const p = assertion({ 'openid.signed': 'signed,op_endpoint,claimed_id,identity,assoc_handle' });
  expect(await codeOf(verifySteamAssertion(p, RETURN_TO, steam.fn, NOW))).toBe('UNSIGNED');
  expect(steam.requests).toHaveLength(0);
});

test('verify rejects a repeated claimed_id (parameter pollution) without trusting either value', async () => {
  const steam = steamSays('ns:http://specs.openid.net/auth/2.0\nis_valid:true\n');
  const genuine = assertion();
  const polluted = new URLSearchParams([['openid.claimed_id', 'https://steamcommunity.com/openid/id/76561198999999999'], ...genuine]);
  expect(await codeOf(verifySteamAssertion(polluted, RETURN_TO, steam.fn, NOW))).toBe('INVALID');
  expect(steam.requests).toHaveLength(0);
});

test('verify rejects a repeated response_nonce', async () => {
  const steam = steamSays('is_valid:true\n');
  const polluted = new URLSearchParams([['openid.response_nonce', '2026-12-15T10:00:30Zfresh'], ...assertion()]);
  expect(await codeOf(verifySteamAssertion(polluted, RETURN_TO, steam.fn, NOW))).toBe('INVALID');
  expect(steam.requests).toHaveLength(0);
});

test('verify rejects when identity differs from claimed_id', async () => {
  const steam = steamSays('is_valid:true\n');
  const p = assertion({ 'openid.identity': 'https://steamcommunity.com/openid/id/76561198999999999' });
  expect(await codeOf(verifySteamAssertion(p, RETURN_TO, steam.fn, NOW))).toBe('BAD_CLAIMED_ID');
});

test('the body sent to Steam carries exactly the values that were checked', async () => {
  const steam = steamSays('is_valid:true\n');
  await verifySteamAssertion(assertion(), RETURN_TO, steam.fn, NOW);
  const sent = new URLSearchParams(steam.requests[0].body);
  expect(sent.getAll('openid.claimed_id')).toEqual(['https://steamcommunity.com/openid/id/76561198000000000']);
});
