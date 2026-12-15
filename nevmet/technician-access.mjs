import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';

const sessions = new Map();
const cookie = 'nevmet_technician';
const lifetime = 8 * 60 * 60 * 1000;
let attempted = [];

function configuredPasscode() {
  if (process.env.NEVMET_TECHNICIAN_PASSCODE) return process.env.NEVMET_TECHNICIAN_PASSCODE;
  try {
    return readFileSync(new URL('./.technician-passcode', import.meta.url), 'utf8').trim();
  } catch {
    return '';
  }
}

const hash = value => createHash('sha256').update(value).digest();
const loopback = request => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress)
  && /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(request.headers.host ?? '');

export async function handleTechnician(request, response, path, getSnapshot) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  const send = (status, payload) => response.writeHead(status).end(request.method === 'HEAD' ? undefined : JSON.stringify(payload));
  if (!loopback(request)) return send(404, { message: 'Not found.' });
  const passcode = configuredPasscode();
  if (!passcode) return send(503, { message: 'Technician access has not been configured.' });
  const now = Date.now();
  for (const [token, expires] of sessions) if (expires <= now) sessions.delete(token);

  if (path === '/api/technician/session' && request.method === 'POST') {
    if (!(request.headers['content-type'] ?? '').startsWith('application/json')) {
      return send(415, { message: 'Expected a JSON request.' });
    }
    attempted = attempted.filter(stamp => stamp > now - 60_000);
    if (attempted.length >= 8) {
      response.setHeader('Retry-After', '60');
      return send(429, { message: 'Too many attempts. Wait one minute and try again.' });
    }
    attempted.push(now);
    let body = '';
    for await (const chunk of request) {
      body += chunk;
      if (body.length > 1024) return send(413, { message: 'Passcode request is too large.' });
    }
    let supplied;
    try { supplied = JSON.parse(body)?.passcode; } catch { return send(400, { message: 'Invalid request.' }); }
    if (typeof supplied !== 'string' || !timingSafeEqual(hash(supplied), hash(passcode))) {
      return send(401, { message: 'Incorrect passcode.' });
    }
    attempted = [];
    const token = randomBytes(32).toString('hex');
    sessions.set(token, now + lifetime);
    response.setHeader('Set-Cookie', cookie + '=' + token + '; Path=/api/technician; HttpOnly; SameSite=Strict; Max-Age=28800');
    return send(200, { message: 'Signed in.' });
  }

  if (path !== '/api/technician' || !['GET', 'HEAD'].includes(request.method)) {
    response.setHeader('Allow', path.endsWith('/session') ? 'POST' : 'GET, HEAD');
    return send(405, { message: 'Method not allowed.' });
  }
  const token = /(?:^|;\s*)nevmet_technician=([0-9a-f]{64})(?:;|$)/.exec(request.headers.cookie ?? '')?.[1];
  if (!sessions.has(token)) return send(401, { message: 'Enter the technician passcode.' });
  return send(200, request.method === 'HEAD' ? null : getSnapshot());
}
