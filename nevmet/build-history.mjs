import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readLogger, sectionsFor, sectionStats } from '../aliante-reports/generate.mjs';
import { chart, createReport, idFor } from '../aliante-reports/render.mjs';

const args = process.argv.slice(2);
const centerOnly = args.includes('--center-only');
const source = args.find(arg => !arg.startsWith('--')) ?? 'C:/Campbellsci/VisualWeather';
const root = fileURLToPath(new URL('./dist/history-data/', import.meta.url));
const day = 86400000;
const week = 7 * day;
const calendarDate = stamp => new Date(stamp).toISOString().slice(0, 10);
const irrigationByStation = Object.fromEntries(['Aliante', 'Center'].flatMap(id => {
  const file = new URL('./' + id.toLowerCase() + '-irrigation.json', import.meta.url);
  return existsSync(file) ? [[id, JSON.parse(readFileSync(file, 'utf8'))]] : [];
}));
const stationFiles = [
  ['Aliante', 'Aliante', 'Aliante/Aliante_ET107_VW_Hourly.dat'],
  ['Dragon_Ridge', 'Dragon Ridge', 'Dragon/Dragon_ET107_VW_Hourly.dat'],
  ['Red_Rock', 'Red Rock', 'Red_Rock/Red_Rock_ET107_VW_Hourly.dat'],
  ['Sunset', 'Sunrise', 'Sunrise/Sunrise_ET107_VW_Hourly.dat'],
  ['Center', 'Center for Urban Water Conservation', 'Center/Center_ET107_VW_Hourly.dat'],
];
const bundledCenter = fileURLToPath(new URL('./center-weather.dat.gz', import.meta.url));
const centerSummaryFile = new URL('./center-daily-weather.json', import.meta.url);
const centerSummary = existsSync(centerSummaryFile) ? JSON.parse(readFileSync(centerSummaryFile, 'utf8')) : {};
const chartsPath = resolve(root, 'center-charts', 'index.json');
const centerCharts = existsSync(chartsPath) ? JSON.parse(readFileSync(chartsPath, 'utf8')) : { periods: [], chill: {} };
const centerMetrics = {
  'Air Temperature': [0, 1, 2], 'Solar Radiation': [3], Rainfall: [4], 'Wind Speed': [5, 6],
  'Battery Voltage': [7, 8], 'Enclosure RH': [9], 'Relative Humidity': [10, 11, 12],
  'Dew Point': [13, 14], 'Wind Chill': [15, 16], 'Heat Index': [17, 18],
};
const stationDirectory = id => id === 'Center' ? 'center' : id;

function write(path, contents) {
  const temp = path + '.' + process.pid + '.tmp';
  writeFileSync(temp, contents);
  renameSync(temp, path);
}

mkdirSync(root, { recursive: true });
const indexPath = resolve(root, 'index.json');
const overviewPath = resolve(root, 'overview.json');
const index = centerOnly ? JSON.parse(readFileSync(indexPath, 'utf8')).filter(station => station.id !== 'Center') : [];
const overview = centerOnly ? JSON.parse(readFileSync(overviewPath, 'utf8')) : {};
for (const [id, name, path] of stationFiles.filter(([id]) => !centerOnly || id === 'Center')) {
  const weeks = [];
  const months = [];
  index.push({ id, name, weeks, months });
  const local = resolve(source, path);
  const exportFile = !existsSync(local) && id === 'Center' ? bundledCenter : local;
  if (!existsSync(exportFile)) {
    if (centerOnly) throw new Error('Center weather export is unavailable.');
    continue;
  }
  const file = readLogger(exportFile);
  if (id === 'Center' && exportFile === local && existsSync(bundledCenter)) {
    const archived = readLogger(bundledCenter);
    const byTime = new Map(archived.rows.map(row => [row.stamp, row]));
    for (const row of file.rows) byTime.set(row.stamp, row);
    file.rows = [...byTime.values()].sort((a, b) => a.stamp - b.stamp);
  }
  const weeklyBuckets = new Map();
  const monthlyBuckets = new Map();
  function addDate(date, row) {
    // A midnight reading measures the hour ending on the previous calendar day.
    const observed = new Date(date);
    const weekStart = date - observed.getUTCDay() * day;
    const monthStart = Date.UTC(observed.getUTCFullYear(), observed.getUTCMonth(), 1);
    for (const [buckets, start] of [[weeklyBuckets, weekStart], [monthlyBuckets, monthStart]]) {
      if (!buckets.has(start)) buckets.set(start, []);
      if (row) buckets.get(start).push(row);
    }
  }
  for (const row of file.rows) addDate(Math.floor((row.stamp - 1) / day) * day, row);
  if (id === 'Center') {
    for (const date of Object.keys(irrigationByStation[id]?.daily ?? {})) addDate(Date.parse(date));
    for (const date of Object.keys(centerSummary)) addDate(Date.parse(date));
  }
  mkdirSync(resolve(root, stationDirectory(id)), { recursive: true });
  const lastWeeks = [...weeklyBuckets.keys()].sort((a, b) => a - b);
  const lastWeek = lastWeeks.at(-1);
  // A new station week may contain only its first hour. Use the prior week
  // until the current week has enough observations for a daily view.
  const weeklyPreview = weeklyBuckets.get(lastWeek)?.length < 24
    ? lastWeeks.at(-2) ?? lastWeek : lastWeek;
  const monthlyPreview = Math.max(...monthlyBuckets.keys());
  for (const [start, rows] of weeklyBuckets) {
    weeks.push(buildPeriod(id, name, file, rows, start, start + week, 'weekly', start === weeklyPreview));
  }
  for (const [start, rows] of monthlyBuckets) {
    const month = new Date(start);
    const end = Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1);
    months.push(buildPeriod(id, name, file, rows, start, end, 'monthly', start === monthlyPreview));
  }
  weeks.sort((a, b) => b.from.localeCompare(a.from));
  months.sort((a, b) => b.from.localeCompare(a.from));
  console.log(name + ': ' + weeks.length + ' weekly reports, ' + months.length + ' monthly reports, ' + file.rows.length + ' hourly observations');
}
write(indexPath, JSON.stringify(index));
write(overviewPath, JSON.stringify(overview));

function buildPeriod(id, name, file, rows, start, end, period, preview) {
  const from = calendarDate(start);
  const to = calendarDate(end - day);
  const days = (end - start) / day;
  const sections = sectionsFor(rows, start, end, true);
  const find = title => sections.find(section => section.title === title);
  const count = title => find(title).series[0].values.filter(Number.isFinite).length;
  const total = title => find(title).stats[0][4] ?? null;
  const filename = (period === 'monthly' ? 'month-' + from.slice(0, 7) : from) + '.html';
  const irrigation = irrigationByStation[id];
  const daily = irrigation
    ? Array.from({ length: days }, (_, offset) => {
      const date = calendarDate(start + offset * day);
      return [date, ...(irrigation.daily[date] ?? [null, null])];
    })
    : [];
  const totals = [1, 2].map((column, metric) => {
    const values = daily.map(row => row[column]).filter(Number.isFinite);
    const published = period === 'weekly' ? irrigation?.weekly[from]?.[metric] : null;
    return {
      days: values.length,
      inches: values.length === 0 ? null
        : (published ?? values.reduce((sum, value) => sum + value, 0)) / 100,
      published: values.length > 0 && Number.isFinite(published),
    };
  });
  const partialDates = (irrigation?.partialDates ?? []).filter(date => date >= from && date <= to);
  const weatherSummaryDays = new Set();
  const historicalCharts = id === 'Center'
    ? centerCharts.periods.filter(item => item.to >= from && item.from <= to)
    : [];
  if (id === 'Center') {
    for (const section of sections) {
      const indices = centerMetrics[section.title];
      const chillHours = section.title === 'Chill Hours';
      if (!indices && !chillHours) continue;
      for (const group of section.groups) {
        const summary = centerSummary[group.date];
        group.cells.forEach((cell, index) => {
          const value = chillHours ? centerCharts.chill[group.date] : summary?.[indices[index]];
          if (cell.count < 24 && Number.isFinite(value)) {
            group.cells[index] = { value, count: cell.count, dailySummary: true };
            weatherSummaryDays.add(group.date);
            section.dailyChart = true;
          }
        });
      }
      if (section.dailyChart) section.stats = sectionStats(section);
    }
  }
  const entry = {
    from, to, expectedHours: days * 24, hours: rows.length, windHours: count('Wind Speed'),
    rain: total('Rainfall'), rainHours: count('Rainfall'), solar: total('Solar Radiation'),
    gdd: total('Growing Degree Days (GDD)'), chill: total('Chill Hours'),
    min: find('Air Temperature').stats[0][0] ?? null,
    max: find('Air Temperature').stats[1][1] ?? null,
    ...(weatherSummaryDays.size ? { weatherSummaryDays: weatherSummaryDays.size } : {}),
    report: '/history-data/' + stationDirectory(id) + '/' + filename,
    ...(totals.some(total => total.days) ? { irrigation: totals, ...(partialDates.length ? { irrigationPartialDates: partialDates } : {}) } : {}),
  };
  const html = createReport({
    sections: rows.length ? sections : sections.filter(section => section.dailyChart || historicalCharts.some(item => item.charts[section.title])), rows, start, end, period: from + ' through ' + to,
    settings: { utcOffset: null }, file, weatherOnly: true, station: name,
    archiveLink: '/history?station=' + id + '&year=' + from.slice(0, 4) + '&period=' + period,
    irrigation: totals.some(total => total.days) ? { daily, totals, partialDates, station: name } : null,
    weatherSummaryDays: weatherSummaryDays.size,
    historicalCharts,
  });
  write(resolve(root, stationDirectory(id), filename), html);
  if (preview) {
    const eto = daily.filter(([, value]) => Number.isFinite(value));
    const firstReading = rows.length ? calendarDate(rows[0].stamp - 1) : from;
    const lastReading = rows.length ? calendarDate(rows.at(-1).stamp - 1) : to;
    const directory = (rows.length ? sections : []).map(({ title }) => ({
      title, from: firstReading, to: lastReading, href: entry.report + '#' + idFor(title),
    }));
    for (const [metric, title] of [[1, 'Evapotranspiration (ETo)'], [2, 'Crop Water Need']]) {
      const dates = daily.filter(row => Number.isFinite(row[metric]));
      if (dates.length) directory.push({
        title, from: dates[0][0], to: dates.at(-1)[0], href: entry.report + '#irrigation',
      });
    }
    const previews = overview[id] ??= {};
    previews[period] = { directory };
    const section = eto.length ? {
      title: 'Daily reference evapotranspiration',
      axis: 'ETo (in/day)',
      style: 'bars',
      barWidth: Math.min(30, 480 / days),
      series: [{ plot: true, op: 'sum', values: eto.map(([, value]) => value / 100) }],
    } : find('Air Temperature');
    const samples = eto.length ? eto.map(([date]) => ({ stamp: Date.parse(date) + day / 2 })) : rows;
    const graphic = chart(section, samples, start, end).match(/<svg[\s\S]*?<\/svg>/)?.[0];
    if (graphic) {
      const image = period + '-overview.svg';
      write(resolve(root, stationDirectory(id), image), graphic.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" font-family="system-ui" ')
        .replace('<g class="grid">', '<style>.grid path{stroke:#dbe5df;fill:none}.grid text{fill:#365049;font-size:13px}</style><g class="grid">'));
      Object.assign(previews[period], {
        title: eto.length ? 'Reference evapotranspiration (ET)' : 'Air temperature',
        from: eto[0]?.[0] ?? firstReading,
        to: eto.at(-1)?.[0] ?? lastReading,
        graph: '/history-data/' + stationDirectory(id) + '/' + image,
        report: entry.report + (eto.length ? '#irrigation' : '#air-temperature'),
      });
    }
  }
  return entry;
}
