import { feeds, news } from '../../news.mjs';

export default async function handler(request) {
  const headers = { 'X-Content-Type-Options': 'nosniff' };
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response('Method not allowed', { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } });
  }
  const source = new URL(request.url).pathname.split('/').filter(Boolean).at(-1);
  if (!feeds.has(source)) {
    return new Response('Unknown feed', { status: 404, headers });
  }
  try {
    const body = await news(source);
    return new Response(request.method === 'HEAD' ? null : body, {
      headers: { ...headers, 'Content-Type': 'application/rss+xml', 'Cache-Control': 'public, max-age=300' },
    });
  } catch {
    return new Response('Feed temporarily unavailable', { status: 503, headers });
  }
}
