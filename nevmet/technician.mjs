import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { csvFields, readLogger } from '../aliante-reports/generate.mjs';

const hour = 3_600_000;
const day = 24 * hour;
export const stations = [['Aliante', 'Aliante'], ['Center', 'Center for Urban Water Conservation'],
  ['Dragon', 'DragonRidge'], ['Red_Rock', 'Red Rock'], ['Sunrise', 'Sunrise']];
const sensors = [
  ['Air temperature', 'AirTempC_Avg', 'AirTempC', '°C', -45, 65, 3, 'Inspect the radiation shield, airflow and probe calibration.'],
  ['Relative humidity', 'RelHum_Avg', 'RelHum', '%', 0, 100, 15, 'Inspect the humidity probe filter and compare with a calibrated reference.'],
  ['Solar radiation', 'SlrRad_W_Avg', 'SlrRad_W', 'W/m²', 0, 1500, 25, 'Clean and level the pyranometer. Check shading and wiring.'],
  ['Rainfall', 'Rain_mm_Tot', 'Rain_mm', 'mm', 0, 300, null, 'Clear the funnel and verify tipping bucket operation with a measured volume.'],
  ['Wind speed', 'WindSpd_ms_Avg', 'WindSpd_ms', 'm/s', 0, 75, null, 'Check the wind sensor and connector. Review logger wind diagnostics.'],
  ['Wind direction', 'WindDir_Avg', 'WindDir', '°', 0, 360, null, 'Check the wind sensor, north alignment and connector. Inspect for calm periods before interpreting gaps.'],
];
const counters = [['WatchdogErrors', 'Watchdog errors'], ['SkippedScan', 'Skipped scans'], ['SkippedSystemScan', 'Skipped system scans'], ['Low12VCount', 'Low 12 V events'], ['Low5VCount', 'Low 5 V events'], ['ProgErrors', 'Program errors']];
const cache = new Map();
const number = value => {
  const parsed = value == null || value === '' ? NaN : Number(value);
  return Number.isFinite(parsed) && ![-6999, -9999, -99999, 9999, 99999].includes(parsed) ? parsed : null;
};
const iso = stamp => Number.isFinite(stamp) ? new Date(stamp).toISOString().slice(0, 19).replace('T', ' ') : null;
const stationStamp = value => Date.parse(value.replace(' ', 'T') + 'Z');
const median = values => {
  if (!values.length) return null;
  const sorted = values.toSorted((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.ceil((sorted.length - 1) / 2)]) / 2;
};

function readTable(file) {
  const [meta, header, , , ...lines] = readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
  const fields = csvFields(header ?? '');
  if (csvFields(meta)[0] !== 'TOA5' || !fields.includes('TIMESTAMP')) throw new Error('Invalid TOA5 file');
  const rows = new Map();
  for (const line of lines) {
    const values = csvFields(line);
    if (values.length !== fields.length) continue;
    const row = Object.fromEntries(fields.map((key, index) => [key, values[index]]));
    const stamp = stationStamp(row.TIMESTAMP);
    if (Number.isFinite(stamp)) rows.set(stamp, { ...row, stamp });
  }
  return [...rows.values()].sort((a, b) => a.stamp - b.stamp);
}

function load(root, station, table) {
  const file = join(root, station, station + '_ET107_' + table + '.dat');
  try {
    const { size, mtimeMs } = statSync(file);
    const version = size + ':' + mtimeMs;
    if (cache.get(file)?.version === version) return cache.get(file).data;
    const data = table === 'VW_Hourly' ? readLogger(file) : { rows: readTable(file) };
    cache.set(file, { version, data });
    return data;
  } catch {
    return { rows: [], unavailable: true };
  }
}

function peerDrift(rows, peers, key, floor, ceiling, limit, end) {
  if (limit === null) return null;
  const solar = key === 'SlrRad_W_Avg';
  const recent = [];
  const baseline = Array.from({ length: 24 }, () => []);
  const valid = reading => Number.isFinite(reading) && reading >= floor && reading <= ceiling;
  for (const row of rows) {
    if (row.stamp <= end - 35 * day || row.stamp > end) continue;
    const value = row[key];
    if (!valid(value)) continue;
    const nearby = peers.map(peer => peer.get(row.stamp)?.[key]).filter(valid);
    if (nearby.length < 2) continue;
    const reference = median(nearby);
    if (solar && reference < 50) continue;
    const residual = solar ? (value - reference) / reference * 100 : value - reference;
    const clockHour = new Date(row.stamp).getUTCHours();
    if (row.stamp > end - 7 * day) recent.push({ stamp: row.stamp, clockHour, residual });
    else baseline[clockHour].push(residual);
  }
  const matched = recent.filter(row => baseline[row.clockHour].length >= 8);
  const baselineCount = [...new Set(matched.map(row => row.clockHour))]
    .reduce((sum, clockHour) => sum + baseline[clockHour].length, 0);
  const changes = matched.map(row => row.residual - median(baseline[row.clockHour]));
  const change = matched.length >= (solar ? 24 : 72) && baselineCount >= (solar ? 96 : 288) ? median(changes) : null;
  const byDay = new Map();
  matched.forEach(({ stamp }, index) => {
    const date = iso(stamp).slice(0, 10);
    if (!byDay.has(date)) byDay.set(date, []);
    byDay.get(date).push(changes[index]);
  });
  const flaggedDays = [...byDay.values()].filter(values =>
    values.length >= (solar ? 4 : 8) && Math.sign(median(values)) === Math.sign(change)
    && Math.abs(median(values)) >= limit).length;
  return { change, limit, recent: matched.length, baseline: baselineCount, flaggedDays, flag: change !== null && Math.abs(change) >= limit && flaggedDays >= 3 };
}

function counterChange(rows, field) {
  let previous = null;
  let increase = 0;
  let samples = 0;
  let resets = 0;
  let first;
  let last;
  for (const row of rows) {
    const value = number(row[field]);
    if (value === null || value < 0) continue;
    if (previous !== null) {
      if (value >= previous) increase += value - previous;
      else resets++;
    }
    previous = value;
    first ??= row.stamp;
    last = row.stamp;
    samples++;
  }
  return { increase: samples >= 2 ? increase : null, resets, samples, from: iso(first), to: iso(last) };
}

function batteryTrends(battery) {
  const days = new Map();
  for (const [stamp, low, high] of battery) {
    const date = stamp.slice(0, 10);
    const clockHour = Number(stamp.slice(11, 13));
    if (!days.has(date)) days.set(date, { date, overnight: null, daytime: null, overnightHours: 0, daytimeHours: 0 });
    const values = days.get(date);
    if (clockHour <= 5 && Number.isFinite(low)) {
      values.overnight = Math.min(values.overnight ?? low, low);
      values.overnightHours++;
    }
    if (clockHour >= 10 && clockHour <= 15 && Number.isFinite(high)) {
      values.daytime = Math.max(values.daytime ?? high, high);
      values.daytimeHours++;
    }
  }
  return [...days.values()];
}

function sharedDelays(results) {
  const groups = [];
  const delayed = results.filter(station => station.delayFrom).toSorted((a, b) => a.delayFrom.localeCompare(b.delayFrom));
  for (const station of delayed) {
    const group = groups.at(-1);
    if (group && stationStamp(station.delayFrom) - stationStamp(group.from) <= 2 * hour) {
      group.names.push(station.name);
      group.to = station.delayFrom;
    } else groups.push({ from: station.delayFrom, to: station.delayFrom, names: [station.name] });
  }
  return groups.filter(group => group.names.length >= 2);
}

export function technicianSnapshot(root, now = Date.now(), offset = -8, batteryLimits = {}) {
  const clock = now + offset * hour;
  const end = Math.floor(clock / hour) * hour;
  const start = end - 7 * day;
  const data = stations.map(([id, name]) => {
    const tables = Object.fromEntries(['VW_Hourly', 'Status', 'Public', 'STATS', 'DataTableInfo'].map(table => [table, load(root, id, table)]));
    const rows = tables.VW_Hourly.rows.filter(row => row.stamp <= end && row.stamp > end - 35 * day);
    return { id, name, tables, rows, byTime: new Map(rows.map(row => [row.stamp, row])) };
  });
  const results = data.map(({ id, name, tables, rows, byTime }) => {
      const latest = tables.VW_Hourly.rows.findLast(row => row.stamp <= clock);
      const hourly = rows.filter(row => row.stamp > start);
      const status = tables.Status.rows.findLast(row => row.stamp <= clock);
      const publicRow = tables.Public.rows.findLast(row => row.stamp <= clock);
      const tableInfo = tables.DataTableInfo.rows.findLast(row => row.stamp <= clock);
      const stats = tables.STATS.rows.findLast(row => row.stamp <= clock);
      const ageHours = latest ? (clock - latest.stamp) / hour : null;
      const overdueHours = latest ? Math.max(0, (end - latest.stamp) / hour) : null;
      const statusRows = tables.Status.rows.filter(row => row.stamp > start && row.stamp <= clock);
      const peers = data.filter(station => station.id !== id).map(station => station.byTime);
      const gaps = [];
      for (let stamp = start + hour; stamp <= end; stamp += hour) {
        if (byTime.has(stamp)) continue;
        const last = gaps.at(-1);
        if (last?.end === stamp - hour) {
          last.end = stamp;
          last.hours++;
        } else gaps.push({ start: stamp, end: stamp, hours: 1 });
      }
      const health = sensors.map(([label, key, field, unit, floor, ceiling, limit, check]) => {
        const missing = hourly.filter(row => row[key] === null || row[key] === -6999).length;
        const invalid = hourly.filter(row => Number.isFinite(row[key]) && row[key] !== -6999
          && (row[key] < floor || row[key] > ceiling)).length;
        const solar = key === 'SlrRad_W_Avg';
        const last = hourly.at(-1)?.[key];
        let flatHours = 0;
        if (solar) {
          let run = 0;
          let previous;
          for (const row of hourly) {
            const daylight = peers.filter(peer => peer.get(row.stamp)?.[key] >= 50).length >= 2;
            const eligible = daylight && row[key] !== null && row[key] >= floor && row[key] <= ceiling;
            run = eligible ? (previous?.stamp === row.stamp - hour && row[key] === previous[key] ? run + 1 : 1) : 0;
            flatHours = Math.max(run, flatHours);
            previous = row;
          }
        } else if (Number.isFinite(last) && last >= floor && last <= ceiling && !['Rainfall', 'Wind speed', 'Wind direction'].includes(label)) {
          for (let stamp = hourly.at(-1).stamp; stamp > start && byTime.get(stamp)?.[key] === last; stamp -= hour) flatHours++;
        }
        return { label, unit, value: number(publicRow?.[field]), missing, invalid, flatHours,
          drift: peerDrift(rows, peers, key, floor, ceiling, limit, end), check };
      });
      const battery = hourly.map(row => [iso(row.stamp), row.BattVolt_Min, row.BattVolt_Max]);
      const minimums = battery.map(row => row[1]).filter(Number.isFinite);
      const maximums = battery.map(row => row[2]).filter(Number.isFinite);
      const faults = counters.map(([field, label]) => ({ label, total: number(status?.[field]), ...counterChange(statusRows, field) }));
      const batteryReading = [
        { stamp: status?.stamp, value: number(status?.Battery) },
        { stamp: publicRow?.stamp, value: number(publicRow?.BattVolt) },
      ].filter(reading => reading.value !== null).sort((a, b) => b.stamp - a.stamp)[0];
      return {
        id, name, ageHours, latest: iso(latest?.stamp), received: hourly.length, overdueHours,
        delayFrom: overdueHours ? iso(latest.stamp + hour) : null,
        gaps: gaps.filter(gap => gap.end < (latest?.stamp ?? -Infinity))
          .map(gap => ({ from: iso(gap.start), to: iso(gap.end), hours: gap.hours })),
        sources: Object.entries(tables).map(([label, table]) => ({ label, timestamp: iso(table.rows.findLast(row => row.stamp <= clock)?.stamp), unavailable: Boolean(table.unavailable) })),
        sensors: health, faults, battery,
        batteryNow: batteryReading?.value ?? null, batteryAt: iso(batteryReading?.stamp),
        batteryAge: batteryReading ? (clock - batteryReading.stamp) / hour : null,
        batteryLimit: batteryLimits[id] ?? 11.8, batteryTrends: batteryTrends(battery),
        batteryLow: minimums.length ? Math.min(...minimums) : null,
        batteryHigh: maximums.length ? Math.max(...maximums) : null,
        enclosure: number(publicRow?.Encl_RH), panelTemp: number(status?.PanelTemp), loggerStart: status?.StartTime ?? null,
        startupCode: number(status?.StartUpCode),
        windDiagnostics: number(publicRow?.diag), windNoData: number(stats?.no_data_TOT),
        skippedRecords: [1, 2].map(i => ({ name: tableInfo?.['DataTableName(' + i + ')'],
          count: number(tableInfo?.['SkippedRecord(' + i + ')']) })).filter(table => table.name),
      };
    });
  return {
    checkedAt: new Date(now).toISOString(), offset, from: iso(start + hour), through: iso(end),
    stations: results, sharedDelays: sharedDelays(results),
  };
}
