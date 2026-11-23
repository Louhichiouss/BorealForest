export function normalizeDevelopmentHost(): boolean {
  if (window.location.hostname.toLowerCase() !== 'localhost' || window.location.port !== '4201') return false;
  const officialUrl = new URL(window.location.href);
  officialUrl.hostname = '127.0.0.1';
  window.location.replace(officialUrl.toString());
  return true;
}
