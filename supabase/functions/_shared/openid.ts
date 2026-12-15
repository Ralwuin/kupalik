// Steam OpenID 2.0: giriş adresi üretme ve Steam'in geri dönüşünü Steam'e sorarak doğrulama.
// Kullanıcının şifresi hiçbir zaman bize gelmez; Steam yalnızca SteamID64 döner.

export const STEAM_OPENID_ENDPOINT = 'https://steamcommunity.com/openid/login';

const OPENID_NS = 'http://specs.openid.net/auth/2.0';
const IDENTIFIER_SELECT = 'http://specs.openid.net/auth/2.0/identifier_select';
const CLAIMED_ID = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/;

export type OpenIdErrorCode = 'INVALID' | 'NOT_STEAM' | 'BAD_RETURN_TO' | 'BAD_CLAIMED_ID' | 'STALE' | 'UNSIGNED' | 'REPLAY';

/** Steam'in yanıtı en fazla bu kadar eski olabilir (eski bir giriş bağlantısının yeniden kullanılmasına karşı). */
export const MAX_NONCE_AGE_MS = 5 * 60_000;
const MAX_CLOCK_SKEW_MS = 60_000;
const MUST_BE_SIGNED = ['op_endpoint', 'claimed_id', 'identity', 'return_to', 'response_nonce', 'assoc_handle'];

export class OpenIdError extends Error {
  code: OpenIdErrorCode;
  constructor(code: OpenIdErrorCode, message: string) {
    super(message);
    this.name = 'OpenIdError';
    this.code = code;
  }
}

export function buildSteamLoginUrl(returnTo: string, realm: string): string {
  const url = new URL(STEAM_OPENID_ENDPOINT);
  url.searchParams.set('openid.ns', OPENID_NS);
  url.searchParams.set('openid.mode', 'checkid_setup');
  url.searchParams.set('openid.return_to', returnTo);
  url.searchParams.set('openid.realm', realm);
  url.searchParams.set('openid.identity', IDENTIFIER_SELECT);
  url.searchParams.set('openid.claimed_id', IDENTIFIER_SELECT);
  return url.toString();
}

/** Callback'e gelen openid.* parametrelerini doğrular; geçerliyse 17 haneli SteamID64 döner. */
export async function verifySteamAssertion(
  params: URLSearchParams,
  expectedReturnToPrefix: string,
  fetchFn: typeof fetch,
  now: Date = new Date(),
): Promise<string> {
  // Tekrarlanan bir openid.* anahtarı reddedilir: yoksa burada kontrol edilen değer (ilk) ile
  // Steam'e gönderilen değer (son) farklı olabilir ve başkasının SteamID'siyle giriş yapılabilir.
  const single = new Map<string, string>();
  for (const [k, v] of params) {
    if (!k.startsWith('openid.')) continue;
    if (single.has(k)) throw new OpenIdError('INVALID', `Repeated parameter ${k}`);
    single.set(k, v);
  }
  params = new URLSearchParams([...single]);

  if (params.get('openid.op_endpoint') !== STEAM_OPENID_ENDPOINT) {
    throw new OpenIdError('NOT_STEAM', 'Assertion is not from Steam');
  }

  const signed = new Set((params.get('openid.signed') ?? '').split(','));
  if (!MUST_BE_SIGNED.every((f) => signed.has(f))) {
    throw new OpenIdError('UNSIGNED', 'Required fields are not covered by the signature');
  }

  // response_nonce "2026-12-15T10:00:00Z<rastgele>" biçiminde: zamanı çok eskiyse reddet.
  const issued = Date.parse((params.get('openid.response_nonce') ?? '').slice(0, 20));
  if (!Number.isFinite(issued) || now.getTime() - issued > MAX_NONCE_AGE_MS || issued - now.getTime() > MAX_CLOCK_SKEW_MS) {
    throw new OpenIdError('STALE', 'Assertion is too old or has no valid nonce');
  }

  // return_to bizim callback adresimiz olmalı: köken ve yol birebir aynı (önek benzerliği yetmez).
  let returnTo: URL;
  let expected: URL;
  try {
    returnTo = new URL(params.get('openid.return_to') ?? '');
    expected = new URL(expectedReturnToPrefix);
  } catch {
    throw new OpenIdError('BAD_RETURN_TO', 'Unparseable return_to');
  }
  if (returnTo.origin !== expected.origin || returnTo.pathname !== expected.pathname) {
    throw new OpenIdError('BAD_RETURN_TO', 'return_to is not our callback');
  }

  const match = CLAIMED_ID.exec(params.get('openid.claimed_id') ?? '');
  if (!match) throw new OpenIdError('BAD_CLAIMED_ID', 'Malformed claimed_id');
  if (params.get('openid.identity') !== params.get('openid.claimed_id')) {
    throw new OpenIdError('BAD_CLAIMED_ID', 'identity differs from claimed_id');
  }

  // Steam'e "bu imza senin mi?" diye sor: tam olarak burada kontrol edilen değerlerle.
  const body = new URLSearchParams(params);
  body.set('openid.mode', 'check_authentication');

  const res = await fetchFn(STEAM_OPENID_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const text = await res.text();
  if (!res.ok || !/^is_valid:true$/m.test(text)) {
    throw new OpenIdError('INVALID', 'Steam did not confirm the assertion');
  }
  return match[1];
}
