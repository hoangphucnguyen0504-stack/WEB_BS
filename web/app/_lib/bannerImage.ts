const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';
const API_ORIGIN = API.replace(/\/api\/?$/, '');

export function resolveBannerImageSrc(url: string) {
  if (!url) return '';
  if (url.startsWith('/api/')) return `${API_ORIGIN}${url}`;
  return url;
}
