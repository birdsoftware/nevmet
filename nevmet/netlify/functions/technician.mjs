import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { getStore } from '@netlify/blobs';

const sessionName = '__Host-nevmet-technician';
const sessionSeconds = 8 * 60 * 60;
const requiredStations = ['Aliante', 'Dragon', 'Red_Rock', 'Sunrise'];
const reply = (status, body, headers = {}) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
});
const digest = text => createHash('sha256').update(text).digest();
const matches = (input, secret) => typeof input === 'string' && timingSafeEqual(digest(input), digest(secret));
const signature = (expiry, key) => createHmac('sha256', key).update(expiry).digest('hex');

async function readJson(request, limit) {
  if (!request.headers.get('content-type')?.startsWith('application/json') || !request.body) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
}

export const config = {
  path: ['/api/technician', '/api/technician/session', '/api/technician/sync'],
  rateLimit: { windowLimit: 12, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

export default async function handler(request) {
  const path = new URL(request.url).pathname.replace(/\/$/, '');
  const passcode = process.env.NEVMET_TECHNICIAN_PASSCODE;
  const key = process.env.NEVMET_TECHNICIAN_SIGNING_KEY;
  const syncKey = process.env.NEVMET_TECHNICIAN_SYNC_KEY;
  if (!passcode || !key || key.length < 32 || !syncKey || syncKey.length < 32) {
    return reply(503, { message: 'Hosted technician access is awaiting configuration.' });
  }
  const now = Math.floor(Date.now() / 1000);

  if (path === '/api/technician/session' && request.method === 'POST') {
    const input = await readJson(request, 1024);
    if (!matches(input?.passcode, passcode)) return reply(401, { message: 'Incorrect passcode.' });
    const expiry = String(now + sessionSeconds);
    return reply(200, { message: 'Signed in.' }, {
      'Set-Cookie': sessionName + '=' + expiry + '.' + signature(expiry, key)
        + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + sessionSeconds,
    });
  }
  if (path === '/api/technician/sync' && request.method === 'POST') {
    if (!matches(request.headers.get('authorization'), 'Bearer ' + syncKey)) {
      return reply(401, { message: 'Sync authorization required.' });
    }
    const snapshot = await readJson(request, 262_144);
    const stationIds = snapshot?.stations?.map?.(station => station?.id);
    const uniqueIds = new Set(stationIds);
    if (!Array.isArray(stationIds) || stationIds.length !== uniqueIds.size
        || requiredStations.some(id => !uniqueIds.has(id))
        || stationIds.some(id => id !== 'Center' && !requiredStations.includes(id))
        || !Number.isFinite(Date.parse(snapshot.checkedAt))) {
      return reply(400, { message: 'Invalid station snapshot.' });
    }
    try {
      await getStore('technician-diagnostics', { consistency: 'strong' }).setJSON('latest', snapshot);
      return reply(200, { message: 'Snapshot received.' });
    } catch {
      return reply(503, { message: 'Station snapshot storage is unavailable.' });
    }
  }
  if (path !== '/api/technician' || request.method !== 'GET') {
    return reply(405, { message: 'Method not allowed.' });
  }
  const [, expiry, proof] = /(?:^|;\s*)__Host-nevmet-technician=(\d{10})\.([0-9a-f]{64})(?:;|$)/.exec(request.headers.get('cookie') ?? '') ?? [];
  if (!expiry || Number(expiry) <= now || !matches(proof, signature(expiry, key))) {
    return reply(401, { message: 'Enter the technician passcode.' });
  }
  try {
    const snapshot = await getStore('technician-diagnostics', { consistency: 'strong' }).get('latest', { type: 'json' });
    return snapshot ? reply(200, snapshot) : reply(503, { message: 'Waiting for the first VisualWeather sync.' });
  } catch {
    return reply(503, { message: 'Station snapshot storage is unavailable.' });
  }
}
