import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./dist', import.meta.url));
const host = process.env.NEVMET_HOST ?? '127.0.0.1';
const port = Number(process.env.NEVMET_PORT ?? 4173);
const feeds = new Map(Object.entries({
  bbc: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml',
  phys: 'https://phys.org/rss-feed/breaking/earth-news/',
  scitech: 'https://scitechdaily.com/news/earth/feed/',
  sciencedaily: 'https://www.sciencedaily.com/rss/top/environment.xml',
}));
const routes = new Set(['/', '/home-view', '/stations', '/history', '/guide', '/about', '/contact']);
const mime = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};
const cache = new Map();
const pending = new Map();
const ttl = 15 * 60 * 1000;
const maxFeedSize = 2_000_000;

async function fetchFeed(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'NevMet RSS Reader/1.0' },
    signal: AbortSignal.timeout(6500),
  });
  if (!response.ok || !response.body) throw new Error('Publisher request failed');
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > maxFeedSize) throw new Error('Publisher feed exceeded size limit');
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  if (!/<rss[\s>]/i.test(body.toString())) throw new Error('Publisher returned an invalid feed');
  return body;
}

async function news(id) {
  const prior = cache.get(id);
  if (prior && Date.now() < prior.expires) return prior.body;
  if (!pending.has(id)) {
    const request = fetchFeed(feeds.get(id)).then(body => {
      cache.set(id, { body, expires: Date.now() + ttl });
      return body;
    }).catch(error => {
      if (!prior || Date.now() - prior.expires > 24 * 60 * 60 * 1000) throw error;
      return prior.body;
    }).finally(() => pending.delete(id));
    pending.set(id, request);
  }
  return pending.get(id);
}

const server = createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let path;
  try {
    path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(/\/$/, '') || '/';
  } catch {
    response.writeHead(400).end('Invalid URL');
    return;
  }
  if (path.startsWith('/api/news/')) {
    const id = path.slice('/api/news/'.length);
    if (!feeds.has(id)) {
      response.writeHead(404).end('Unknown feed');
      return;
    }
    try {
      const body = await news(id);
      response.writeHead(200, { 'Content-Type': 'application/rss+xml', 'Cache-Control': 'public, max-age=300' });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch {
      response.writeHead(503).end('Feed temporarily unavailable');
    }
    return;
  }
  const file = resolve(root, '.' + path);
  const type = mime[extname(file).toLowerCase()];
  if (!file.startsWith(root + sep) && file !== root) {
    response.writeHead(404).end();
    return;
  }
  try {
    let target = file;
    let status = 200;
    let info = type ? await stat(file).catch(() => null) : null;
    if (!info?.isFile()) {
      if (type || path.startsWith('/assets/')) {
        response.writeHead(404).end('File not found');
        return;
      }
      status = routes.has(path) ? 200 : 404;
      target = resolve(root, 'index.html');
      info = await stat(target);
    }
    const tag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
    const headers = {
      'Content-Type': mime[extname(target).toLowerCase()],
      'Content-Length': info.size,
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=3600' : 'no-cache',
      ETag: tag,
    };
    if (status === 200 && request.headers['if-none-match'] === tag) {
      response.writeHead(304, { ETag: tag, 'Cache-Control': headers['Cache-Control'] }).end();
      return;
    }
    response.writeHead(status, headers);
    if (request.method === 'HEAD') response.end();
    else {
      const stream = createReadStream(target);
      stream.on('error', () => response.destroy());
      response.on('close', () => stream.destroy());
      stream.pipe(response);
    }
  } catch {
    response.writeHead(500).end('Could not load NevMet');
  }
});

server.listen(port, host, () => console.log(`NevMet: http://${host}:${port}/home-view`));
