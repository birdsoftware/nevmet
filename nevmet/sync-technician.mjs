import { technicianSnapshot } from './technician.mjs';

const key = process.env.NEVMET_TECHNICIAN_SYNC_KEY;
if (!key || key.length < 32) throw new Error('Set NEVMET_TECHNICIAN_SYNC_KEY before syncing.');
const destination = new URL(process.env.NEVMET_TECHNICIAN_SITE ?? 'https://nevmet.netlify.app');
if (destination.protocol !== 'https:') throw new Error('The sync destination must use HTTPS.');
const offset = Number(process.env.NEVMET_STATION_UTC_OFFSET ?? -8);
const root = process.env.NEVMET_EXPORT_ROOT ?? 'C:/Campbellsci/VisualWeather';
const limits = JSON.parse(process.env.NEVMET_BATTERY_LIMITS ?? '{}');
const snapshot = technicianSnapshot(root, Date.now(), offset, limits);
if (snapshot.stations.every(station => station.latest === null)) throw new Error('No station exports were available to sync.');
const response = await fetch(new URL('/api/technician/sync', destination), {
  method: 'POST', headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
  body: JSON.stringify(snapshot), redirect: 'error', signal: AbortSignal.timeout(15_000),
});
if (!response.ok) throw new Error('Technician sync failed with HTTP ' + response.status + '.');
console.log('Technician snapshot uploaded at ' + snapshot.checkedAt);
