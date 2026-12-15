// Girişten sonra nereye dönülebileceği: yalnızca uygulamanın yerel geri dönüş adresi ya da izinli site kökenleri.

/** İzinli: http://127.0.0.1:<port>/callback (masaüstü uygulaması) veya allowedOrigins içindeki bir köken. */
export function isAllowedNext(next: string, allowedOrigins: string[]): boolean {
  let url: URL;
  try {
    url = new URL(next);
  } catch {
    return false;
  }
  const isLoopback =
    url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port !== '' && url.pathname === '/callback';
  if (isLoopback) return true;
  return (url.protocol === 'https:' || url.protocol === 'http:') && allowedOrigins.includes(url.origin);
}

/** Oturum bilgilerini URL'nin # kısmına koyar: # kısmı sunuculara ve günlüklere gitmez. */
export function withSessionFragment(
  next: string,
  s: { accessToken: string; refreshToken: string; expiresAt: number },
): string {
  const url = new URL(next);
  url.hash = new URLSearchParams({
    access_token: s.accessToken,
    refresh_token: s.refreshToken,
    expires_at: String(s.expiresAt),
  }).toString();
  return url.toString();
}
