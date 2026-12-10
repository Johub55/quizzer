export const GITHUB_PAGES_URL = 'https://johub55.github.io/quizzer/';
export const GITHUB_PAGES_DISPLAY = 'johub55.github.io/quizzer/';
const SERVER_STORAGE_KEY = 'paaltjesquiz_server_origin';

function parseHttpOrigin(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
  } catch {
    return null;
  }
  return null;
}

export function isGithubPagesOrigin(origin: string): boolean {
  try {
    return new URL(origin).hostname.endsWith('github.io');
  } catch {
    return origin.includes('github.io');
  }
}

export function isLocalOrigin(origin: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

export function resolveBackendOrigin(
  search = '',
  currentOrigin = '',
  storedOrigin = ''
): string | null {
  const params = new URLSearchParams(search);
  const paramOrigin = parseHttpOrigin(params.get('server'));
  if (paramOrigin) {
    return paramOrigin;
  }

  const savedOrigin = parseHttpOrigin(storedOrigin);
  if (savedOrigin && currentOrigin && isGithubPagesOrigin(currentOrigin)) {
    return savedOrigin;
  }

  const currentValid = parseHttpOrigin(currentOrigin);
  if (currentValid && !isGithubPagesOrigin(currentValid)) {
    return currentValid;
  }

  return null;
}

export function getActiveBackendOrigin(): string | null {
  if (typeof window === 'undefined') return null;
  let stored = '';
  try {
    const params = new URLSearchParams(window.location.search);
    const fromParam = parseHttpOrigin(params.get('server'));
    if (fromParam) {
      window.sessionStorage.setItem(SERVER_STORAGE_KEY, fromParam);
      return fromParam;
    }
    stored = window.sessionStorage.getItem(SERVER_STORAGE_KEY) || '';
  } catch {
    // Ignore storage access failures
  }
  return resolveBackendOrigin(window.location.search, window.location.origin, stored);
}

export function buildGithubJoinUrl(
  roomCode?: string,
  _currentOrigin = '',
  _search = '',
  _storedOrigin = ''
): string {
  const url = new URL(GITHUB_PAGES_URL);
  const cleanCode = (roomCode || '').trim().toUpperCase();
  if (cleanCode) {
    url.searchParams.set('room', cleanCode);
  }
  return url.toString();
}

export function buildGithubBeamerUrl(
  roomCode: string,
  _currentOrigin = '',
  _search = '',
  _storedOrigin = ''
): string {
  const url = new URL(GITHUB_PAGES_URL);
  url.searchParams.set('mode', 'beamer');
  url.searchParams.set('room', roomCode.trim().toUpperCase());
  return url.toString();
}

export function buildBeamerWindowHref(
  roomCode: string,
  currentOrigin = '',
  pathname = '/',
  search = ''
): string {
  const basePath = pathname && pathname !== '/' ? pathname : '/';
  const url = new URL(
    currentOrigin ? `${currentOrigin}${basePath}` : GITHUB_PAGES_URL
  );
  url.searchParams.set('mode', 'beamer');
  url.searchParams.set('room', roomCode.trim().toUpperCase());
  const params = new URLSearchParams(search);
  const serverParam = parseHttpOrigin(params.get('server'));
  if (serverParam) {
    url.searchParams.set('server', serverParam);
  }
  return url.toString();
}

export function buildBackendApiUrl(path: string, backendOrigin: string | null): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (backendOrigin) {
    return `${backendOrigin}${cleanPath}`;
  }
  return `.${cleanPath}`;
}

export function buildBackendWsUrl(backendOrigin: string | null): string | null {
  if (!backendOrigin) return null;
  try {
    const parsed = new URL(backendOrigin);
    const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProtocol}//${parsed.host}/ws`;
  } catch {
    return null;
  }
}
