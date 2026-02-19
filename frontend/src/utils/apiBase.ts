const RAW_BASE =
  (typeof __API_BASE__ !== 'undefined' && __API_BASE__) ||
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
  '/api';

function trimTrailingSlash(value: string): string {
  return value.endsWith('/') ? value.slice(0, -1) : value;
}

export const API_BASE = trimTrailingSlash(RAW_BASE);

export function withApiBase(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${normalized}`;
}
