import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { feeds, news } from './news.mjs';
import { technicianSnapshot } from './technician.mjs';
import { handleTechnician } from './technician-access.mjs';

const root = fileURLToPath(new URL('./dist', import.meta.url));
const host = process.env.NEVMET_HOST ?? '127.0.0.1';
const port = Number(process.env.NEVMET_PORT ?? 4173);
const exportRoot = process.env.NEVMET_EXPORT_ROOT ?? 'C:/Campbellsci/VisualWeather';
const stationOffset = Number(process.env.NEVMET_STATION_UTC_OFFSET ?? -8);
const batteryLimits = JSON.parse(process.env.NEVMET_BATTERY_LIMITS ?? '{}');
if (!batteryLimits || Array.isArray(batteryLimits) || typeof batteryLimits !== 'object'
    || Object.entries(batteryLimits).some(([id, value]) => !['Aliante', 'Dragon', 'Red_Rock', 'Sunrise'].includes(id)
      || !Number.isFinite(value) || value <= 0 || value > 20)) throw new Error('Invalid NEVMET_BATTERY_LIMITS.');
if (!Number.isFinite(stationOffset) || stationOffset < -12 || stationOffset > 14) throw new Error('Invalid station UTC offset.');
const routes = new Set(['/', '/home-view', '/stations', '/history', '/guide', '/about', '/contact', '/technician']);
const mime = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

const server = createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  let path;
  try {
    path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(/\/$/, '') || '/';
  } catch {
    response.writeHead(400).end('Invalid URL');
    return;
  }
  if (path === '/api/technician' || path === '/api/technician/session') {
    try {
      await handleTechnician(request, response, path, () => technicianSnapshot(exportRoot, Date.now(), stationOffset, batteryLimits));
    } catch {
      if (!response.headersSent) response.writeHead(500).end(JSON.stringify({ message: 'Diagnostics are temporarily unavailable.' }));
      else response.end();
    }
    return;
  }
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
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
