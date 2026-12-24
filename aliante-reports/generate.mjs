import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createReport } from './render.mjs';

const hour = 3600000;
const day = 24 * hour;
const here = dirname(fileURLToPath(import.meta.url));
const defaults = 'C:/Campbellsci/VisualWeather/Aliante/Aliante_ET107_VW_Hourly.dat';
const definitions = [
  ['Battery Voltage', 'Voltage (V)', [['BattVolt_Min', 'Minimum (V)', 'min'], ['BattVolt_Max', 'Maximum (V)', 'max']]],
  ['Enclosure RH', 'Relative humidity (%)', [['Encl_RH_Max', 'Maximum (%)', 'max']]],
  ['Air Temperature', 'Temperature (°F)', [['AirTempC_Min', 'Minimum (°F)', 'min'], ['AirTempC_Max', 'Maximum (°F)', 'max'], ['AirTempC_Avg', 'Average (°F)', 'avg']]],
  ['Solar Radiation', 'Solar radiation (W/m²)', [['SlrRad_W_Avg', 'Total (MJ/m²)', 'sum', .0036]]],
  ['Relative Humidity', 'Relative humidity (%)', [['RelHum_Min', 'Minimum (%)', 'min'], ['RelHum_Max', 'Maximum (%)', 'max'], ['RelHum_Avg', 'Average (%)', 'avg']]],
  ['Rainfall', 'Rainfall (in/hour)', [['Rain_mm_Tot', 'Total (in)', 'sum']], 'bars'],
  ['Wind Speed', 'Wind speed (mph)', [['WindSpd_ms_Max', 'Maximum (mph)', 'max'], ['WindSpd_ms_Avg', 'Average (mph)', 'avg']]],
  ['Wind Rose', 'Share of observed hours', []],
  ['Evapotranspiration', 'Reference ET₀ (in/hour)', [['eto', 'ET₀ (in/day)', 'sum'], ['Rain_mm_Tot', 'Rainfall (in)', 'sum', 1, false]]],
  ['Dew Point', 'Temperature (°F)', [['DewPntC_Min', 'Minimum (°F)', 'min'], ['DewPntC_Max', 'Maximum (°F)', 'max']]],
  ['Wind Chill', 'Temperature (°F)', [['WindChilC_Min', 'Minimum (°F)', 'min'], ['WindChilC_Max', 'Maximum (°F)', 'max']]],
  ['Heat Index', 'Temperature (°F)', [['HeatIndxC_Min', 'Minimum (°F)', 'min'], ['HeatIndxC_Max', 'Maximum (°F)', 'max']]],
];
const dataKeys = [...new Set(definitions.flatMap(([, , fields]) => fields.map(([key]) => key))
  .filter(key => key !== 'eto').concat('WindDir_Avg'))];
const iso = timestamp => new Date(timestamp).toISOString();
const date = timestamp => iso(timestamp).slice(0, 10);
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const isNumber = Number.isFinite;
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

export function csvFields(line) {
  return Array.from(line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g), match =>
    match[1]?.replaceAll('""', '"') ?? match[2]);
}

export function readLogger(file) {
  const contents = file.endsWith('.gz') ? gunzipSync(readFileSync(file)).toString('utf8') : readFileSync(file, 'utf8');
  const [metadata, header, , , ...lines] = contents.replace(/^\uFEFF/, '').split(/\r?\n/);
  const station = csvFields(metadata);
  const fields = csvFields(header ?? '');
  if (station[0] !== 'TOA5' || !fields.includes('TIMESTAMP')) throw new Error('Expected a Campbell Scientific TOA5 file.');
  const missing = dataKeys.filter(key => !fields.includes(key));
  if (missing.length) throw new Error('Missing logger columns: ' + missing.join(', '));
  const byTime = new Map();
  let duplicate = 0;
  let malformed = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    const parts = csvFields(line);
    const rawTime = parts[fields.indexOf('TIMESTAMP')];
    const stamp = Date.parse(rawTime?.replace(' ', 'T') + 'Z');
    if (parts.length !== fields.length || !/^\d{4}-\d\d-\d\d \d\d:00:00$/.test(rawTime) || !isNumber(stamp)
        || iso(stamp).slice(0, 19).replace('T', ' ') !== rawTime) {
      malformed++;
      continue;
    }
    const row = { stamp };
    for (const key of dataKeys) {
      const value = parts[fields.indexOf(key)].trim();
      const number = value === '' ? NaN : Number(value);
      row[key] = isNumber(number) && ![-9999, -99999, 9999, 99999].includes(number) ? number : null;
    }
    if (byTime.has(stamp)) duplicate++;
    byTime.set(stamp, row);
  }
  return { rows: [...byTime.values()].sort((a, b) => a.stamp - b.stamp), duplicate, malformed, logger: station[1] };
}

function calculateEto(rows, settings) {
  const { latitude, longitude, elevation, height, utcOffset } = settings;
  const phi = latitude * Math.PI / 180;
  const gamma = .000665 * 101.3 * ((293 - .0065 * elevation) / 293) ** 5.26;
  const windFactor = 4.87 / Math.log(67.8 * height - 5.42);
  let cloudRatio = .7;
  for (const row of rows) {
    const midpoint = new Date(row.stamp - hour / 2);
    const j = Math.floor((midpoint - Date.UTC(midpoint.getUTCFullYear(), 0, 1)) / day) + 1;
    const b = 2 * Math.PI * (j - 81) / 364;
    const correction = .1645 * Math.sin(2 * b) - .1255 * Math.cos(b) - .025 * Math.sin(b);
    const solarClock = midpoint.getUTCHours() + midpoint.getUTCMinutes() / 60
      + (longitude - utcOffset * 15) / 15 + correction;
    const angle = Math.PI / 12 * (solarClock - 12);
    const declination = .409 * Math.sin(2 * Math.PI * j / 365 - 1.39);
    const sunset = Math.acos(clamp(-Math.tan(phi) * Math.tan(declination), -1, 1));
    const begin = clamp(angle - Math.PI / 24, -sunset, sunset);
    const end = clamp(angle + Math.PI / 24, -sunset, sunset);
    const extraterrestrial = 720 / Math.PI * .082 * (1 + .033 * Math.cos(2 * Math.PI * j / 365))
      * ((end - begin) * Math.sin(phi) * Math.sin(declination)
      + Math.cos(phi) * Math.cos(declination) * (Math.sin(end) - Math.sin(begin)));
    const temp = row.AirTempC_Avg;
    const rh = row.RelHum_Avg;
    const wind = row.WindSpd_ms_Avg;
    const solar = row.SlrRad_W_Avg;
    row.eto = null;
    const clearSky = (.75 + .00002 * elevation) * extraterrestrial;
    const observed = isNumber(solar) && solar >= 0 ? solar * .0036 : null;
    const ratio = clearSky > 0 && observed !== null ? clamp(observed / clearSky, .3, 1) : null;
    if (ratio !== null && angle >= sunset - .79 && angle <= sunset - .52) cloudRatio = ratio;
    if (![temp, rh, wind, observed].every(isNumber) || temp < -80 || temp > 65 || rh < 0 || rh > 100 || wind < 0) continue;
    const es = .6108 * Math.exp(17.27 * temp / (temp + 237.3));
    const ea = es * rh / 100;
    const slope = 4098 * es / (temp + 237.3) ** 2;
    const u2 = wind * windFactor;
    const cloud = angle > -sunset && angle < sunset && ratio !== null ? ratio : cloudRatio;
    const longwave = 2.043e-10 * (temp + 273.16) ** 4 * (.34 - .14 * Math.sqrt(ea)) * (1.35 * cloud - .35);
    const net = .77 * observed - longwave;
    const daytime = net >= 0;
    const soil = net * (daytime ? .1 : .5);
    const cd = daytime ? .24 : .96;
    row.eto = (.408 * slope * (net - soil) + gamma * 37 / (temp + 273) * u2 * (es - ea))
      / (slope + gamma * (1 + cd * u2)) / 25.4;
  }
}

function displayValue(key, value) {
  if (!isNumber(value)) return null;
  if (/^(?:AirTempC|DewPntC|WindChilC|HeatIndxC)_/.test(key)) return value * 1.8 + 32;
  if (key.startsWith('WindSpd_')) return value >= 0 ? value * 2.236936292 : null;
  if (key === 'Rain_mm_Tot') return value >= 0 ? value / 25.4 : null;
  if (/^(?:RelHum|Encl_RH)_/.test(key) && (value < 0 || value > 100)) return null;
  if (key === 'SlrRad_W_Avg') return value >= 0 ? value : null;
  return value;
}

export function sectionStats({ series, groups }) {
  return series.map(({ op }, i) => {
    const xs = groups.map(group => group.cells[i].value).filter(isNumber);
    if (!xs.length) return [];
    const avg = mean(xs);
    return [Math.min(...xs), Math.max(...xs), avg,
      xs.length > 1 ? Math.sqrt(xs.reduce((sum, x) => sum + (x - avg) ** 2, 0) / (xs.length - 1)) : null,
      op === 'sum' ? xs.reduce((sum, value) => sum + value, 0) : null];
  });
}

export function sectionsFor(rows, start, end, weatherOnly) {
  if (weatherOnly) for (const row of rows) {
    const temp = row.AirTempC_Avg;
    row.gdd = isNumber(temp) ? Math.max(0, Math.min(30, temp) - 10) * 1.8 / 24 : null;
    row.chill = isNumber(temp) ? Number(temp <= 0) : null;
  }
  const dailyIndices = Array.from({ length: (end - start) / day }, () => []);
  rows.forEach((row, index) => dailyIndices[Math.floor((row.stamp - start - 1) / day)].push(index));
  const selected = weatherOnly ? definitions.filter(([title]) => title !== 'Evapotranspiration') : definitions;
  if (weatherOnly) {
    selected.splice(8, 0,
      ['Growing Degree Days (GDD)', '', [['gdd', 'GDD (°F·day)', 'sum']], 'table'],
      ['Growing Degree Days (GDD) 2', '', [['gdd', 'GDD (°F·day)', 'sum']], 'table']);
    selected.splice(11, 0, ['Chill Hours', '', [['chill', 'Hours at or below 32 °F', 'sum']], 'table']);
  }
  return selected.map(([title, axis, fields, style]) => {
    const series = fields.map(([key, label, op, factor = 1, plot = true]) => ({
      key, label, op, factor, plot, values: rows.map(row => displayValue(key, row[key])),
    }));
    const groups = dailyIndices.map((indices, i) => ({
      date: date(start + i * day), hours: indices.length, cells: series.map(({ values, op, factor }) => {
        const numbers = indices.map(index => values[index]).filter(isNumber);
        if (!numbers.length) return { value: null, count: 0 };
        const value = op === 'min' ? Math.min(...numbers) : op === 'max' ? Math.max(...numbers)
          : op === 'avg' ? mean(numbers) : numbers.reduce((sum, number) => sum + number, 0);
        return { value: value * factor, count: numbers.length };
      }),
    }));
    const stats = sectionStats({ series, groups });
    return { title, axis, series, style, groups, stats };
  });
}

function main() {
  const { values } = parseArgs({ options: {
    input: {type:'string', default:defaults}, out: {type:'string', default:resolve(here, 'latest')},
    start: {type:'string'}, end: {type:'string'}, days:{type:'string', default:'7'},
    latitude:{type:'string', default:'36.2944444444444'}, longitude:{type:'string', default:'-115.181944444444'},
    elevation:{type:'string', default:'692.5'}, height:{type:'string', default:'3'}, 'utc-offset':{type:'string', default:'-8'},
    'weather-only':{type:'boolean'}, help:{type:'boolean', short:'h'}
  } });
  if (values.help) {
    console.log('node generate.mjs [--weather-only] [--input FILE.dat] [--out FOLDER] [--days 7|30] [--start YYYY-MM-DD --end YYYY-MM-DD]\n'
      + 'Station settings: --latitude DEG --longitude DEG (west negative) --elevation METERS --height METERS --utc-offset HOURS');
    return;
  }
  const days = Number(values.days);
  const settings = Object.fromEntries(['latitude', 'longitude', 'elevation', 'height'].map(key => [key, Number(values[key])]));
  settings.utcOffset = Number(values['utc-offset']);
  if (!Object.values(settings).every(isNumber) || Math.abs(settings.latitude) > 90 || Math.abs(settings.longitude) > 180
      || settings.elevation < -500 || settings.elevation > 9000 || settings.height < .1 || settings.height > 100
      || Math.abs(settings.utcOffset) > 14 || !Number.isInteger(days) || days < 1 || days > 366) throw new Error('Invalid station settings or number of days.');
  const file = readLogger(resolve(values.input));
  if (!file.rows.length) throw new Error('No valid hourly observations.');
  function parseDate(value) {
    const parsed = Date.parse(value + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !isNumber(parsed) || date(parsed) !== value) throw new Error('Use a valid YYYY-MM-DD date: ' + value);
    return parsed;
  }
  const latestDay = date(file.rows.at(-1).stamp - 1);
  const end = parseDate(values.end ?? latestDay) + day;
  const start = values.start ? parseDate(values.start) : end - days * day;
  if (start >= end || end - start > 366 * day) throw new Error('Select a valid range of up to 366 days.');
  // Calculate prior hours too, so the first night can inherit the prior afternoon's cloud estimate.
  const weatherOnly = values['weather-only'];
  if (!weatherOnly) calculateEto(file.rows.filter(row => row.stamp <= end), settings);
  const rows = file.rows.filter(row => row.stamp > start && row.stamp <= end);
  if (!rows.length) throw new Error('No observations in the selected date range.');
  const sections = sectionsFor(rows, start, end, weatherOnly);
  const output = resolve(values.out);
  mkdirSync(output, { recursive: true });
  const period = `${date(start)} through ${date(end - day)}`;
  const html = createReport({ sections, rows, start, end, period, settings, file, weatherOnly });
  const headings = ['Date', 'Hours received', ...sections.flatMap(s => s.series.flatMap(f => [s.title + ' ' + f.label, s.title + ' ' + f.label + ' valid hours']))];
  const daily = sections[0].groups.map((group, i) => [group.date, group.hours,
    ...sections.flatMap(s => s.groups[i].cells.flatMap(cell => [cell.value?.toFixed(6) ?? '', cell.count]))]);
  const hourly = [['Hour ending (station time)', 'ET0 (in)', 'Rain (in)'],
    ...rows.map(row => [iso(row.stamp).slice(0, 19), row.eto?.toFixed(8) ?? '', displayValue('Rain_mm_Tot', row.Rain_mm_Tot)?.toFixed(6) ?? ''])];
  for (const [name, contents] of [
    ['index.html', html], ['daily.csv', [headings, ...daily].map(row => row.join(',')).join('\r\n') + '\r\n'],
    ...(weatherOnly ? [] : [['hourly-et-rain.csv', hourly.map(row => row.join(',')).join('\r\n') + '\r\n']]),
  ]) {
    const path = resolve(output, name);
    const temp = path + '.' + process.pid + '.tmp';
    writeFileSync(temp, contents);
    renameSync(temp, path);
  }
  const et = sections.find(section => section.title === 'Evapotranspiration');
  console.log(`Aliante: ${period}, ${rows.length}/${(end - start) / hour} hours.`);
  if (et) console.log(`ET₀: ${et.stats[0][4]?.toFixed(3) ?? 'unavailable'} in. Rainfall: ${et.stats[1][4]?.toFixed(3) ?? 'unavailable'} in.`);
  console.log('Report: ' + resolve(output, 'index.html'));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
