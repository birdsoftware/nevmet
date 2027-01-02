import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('./dist/', import.meta.url);
const archive = JSON.parse(readFileSync(new URL('history-data/index.json', root), 'utf8'));
const coverage = {};
for (const station of archive) {
  const months = coverage[station.id] = {};
  for (const month of station.months ?? []) {
    const html = readFileSync(new URL(month.report.slice(1), root), 'utf8');
    const received = title => {
      const [, section] = html.split(`<h2>${title}</h2>`, 2);
      const rows = section?.split('</tbody>', 1)[0];
      if (!rows) return month.hours === 0 ? 0 : null;
      const cells = [...rows.matchAll(/<th scope="row">\d{4}-\d{2}-\d{2}<\/th><td>(\d+)\/24<\/td><td>(.*?)<\/td>/g)];
      if (!cells.length || cells.some(([, hours, cell]) => Number(hours) > 0 && cell.includes('(daily summary)'))) return null;
      return cells.reduce((sum, [, , cell]) => {
        if (cell === '—' || cell.includes('(daily summary)')) return sum;
        const partial = cell.match(/\((\d+) h\)/);
        return sum + (partial ? Number(partial[1]) : 24);
      }, 0);
    };
    months[month.from.slice(0, 7)] = { temperature: received('Air Temperature'), solar: received('Solar Radiation') };
  }
}
writeFileSync(new URL('history-data/coverage.json', root), JSON.stringify(coverage) + '\n');
