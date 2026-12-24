import { readFileSync, writeFileSync } from 'node:fs';
import { irrigationSection } from '../aliante-reports/render.mjs';

const root = new URL('./dist/history-data/', import.meta.url);
const readJson = url => JSON.parse(readFileSync(url, 'utf8'));
const data = readJson(new URL('./aliante-irrigation.json', import.meta.url));
const index = new URL('index.json', root);
const archive = readJson(index);
const aliante = archive.find(station => station.id === 'Aliante');
const day = 86_400_000;
const link = '<a href="#irrigation">ETo and crop water need</a>';

for (const [period, entries] of [['weekly', aliante.weeks], ['monthly', aliante.months]]) {
  for (const entry of entries) {
    const start = Date.parse(entry.from);
    const days = (Date.parse(entry.to) - start) / day + 1;
    const daily = Array.from({ length: days }, (_, offset) => {
      const date = new Date(start + offset * day).toISOString().slice(0, 10);
      return [date, ...(data.daily[date] ?? [null, null])];
    });
    const totals = [1, 2].map((column, metric) => {
      const values = daily.map(row => row[column]).filter(Number.isFinite);
      const published = period === 'weekly' ? data.weekly[entry.from]?.[metric] : null;
      return {
        days: values.length,
        inches: values.length
          ? (published ?? values.reduce((sum, value) => sum + value, 0)) / 100 : null,
        published: values.length > 0 && Number.isFinite(published),
      };
    });
    const hasData = totals.some(total => total.days);
    const partialDates = (data.partialDates ?? []).filter(date => date >= entry.from && date <= entry.to);
    if (hasData) entry.irrigation = totals;
    else delete entry.irrigation;
    if (hasData && partialDates.length) entry.irrigationPartialDates = partialDates;
    else delete entry.irrigationPartialDates;
    const section = hasData ? irrigationSection({ daily, totals, partialDates })
      : '<section id="irrigation"><h2>Evapotranspiration and crop water need</h2><p>Published ETo and crop water need values are unavailable for this period.</p></section>';
    const report = new URL(entry.report.slice('/history-data/'.length), root);
    const html = readFileSync(report, 'utf8')
      .replace(link, '')
      .replace(/<section id="irrigation">[\s\S]*?<\/section>\s*/, '')
      .replace('<nav aria-label="Reports">', '<nav aria-label="Reports">' + link)
      .replace(/(?=<section id="(?!irrigation")\w)/, section + '\n  ');
    writeFileSync(report, html);
  }
}
writeFileSync(index, JSON.stringify(archive));
