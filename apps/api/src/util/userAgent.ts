/** Best-effort parsing of a User-Agent string into browser / OS / device. */
export function parseUserAgent(ua: string): { browser: string; os: string; device: string } {
  const u = ua || '';

  let browser = 'Unknown';
  if (/Edg\//.test(u)) browser = 'Edge';
  else if (/OPR\/|Opera/.test(u)) browser = 'Opera';
  else if (/Brave\//.test(u)) browser = 'Brave';
  else if (/Chrome\//.test(u)) browser = 'Chrome';
  else if (/Firefox\//.test(u)) browser = 'Firefox';
  else if (/Version\/.*Safari/.test(u)) browser = 'Safari';
  else if (/curl\//i.test(u)) browser = 'curl';
  else if (/PowerShell/i.test(u)) browser = 'PowerShell';
  else if (/node|axios|got|fetch|python|java/i.test(u)) browser = 'Script';

  let os = 'Unknown';
  if (/Windows NT/.test(u)) os = 'Windows';
  else if (/Mac OS X|Macintosh/.test(u)) os = 'macOS';
  else if (/Android/.test(u)) os = 'Android';
  else if (/iPhone|iPad|iPod/.test(u)) os = 'iOS';
  else if (/Linux/.test(u)) os = 'Linux';

  const device = /Mobile|Android|iPhone|iPod/.test(u)
    ? 'Mobile'
    : /iPad|Tablet/.test(u)
      ? 'Tablet'
      : 'Desktop';

  return { browser, os, device };
}

/**
 * Coarse region label. Full geo-IP needs an external database; for a
 * self-hosted app we only distinguish local/private networks from the rest.
 */
export function regionForIp(ip: string): string {
  if (!ip) return 'Unknown';
  const x = ip.replace(/^::ffff:/, '');
  if (x === '127.0.0.1' || x === '::1' || x === 'localhost') return 'Local';
  if (/^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\.|^fc|^fd/i.test(x)) {
    return 'Local network';
  }
  return 'Unknown';
}
