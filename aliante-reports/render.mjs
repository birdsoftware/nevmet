const palette = ['#1957a0', '#b23a33', '#157050'];
const day = 86400000;
const hour = day / 24;
const number = Number.isFinite;
const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
export const idFor = title => title.toLowerCase().replaceAll(' ', '-');
const display = (x, places = 2) => number(x) ? x.toFixed(places) : '—';
const formatDate = new Intl.DateTimeFormat('en-US', { month:'short', day:'numeric', timeZone:'UTC' });

export function chart(section, rows, start, end) {
  const plotted = section.series.filter(series => series.plot);
  const values = plotted.flatMap(series => series.values.filter(number));
  if (!values.length) return '<p>No valid readings for this chart.</p>';
  const x = stamp => 77 + (stamp - start) / (end - start) * 800;
  const low = Math.min(...values, ...(section.style === 'bars' ? [0] : []));
  const high = Math.max(...values);
  const padding = (high - low) * .07 || .1;
  const bottom = section.style === 'bars' ? 0 : low - padding;
  const top = high + padding;
  const y = value => 277 - (value - bottom) / (top - bottom) * 248;
  let grid = '';
  for (let i = 0; i <= 5; i++) {
    const value = bottom + (top - bottom) * i / 5;
    const tick = y(value);
    grid += `<path d="M77 ${tick}H877"/><text x="69" y="${tick + 5}" text-anchor="end">${display(value, high - low < .1 ? 3 : high - low < 5 ? 2 : 1)}</text>`;
  }
  const stride = Math.ceil((end - start) / day / 7);
  for (let stamp = start; stamp < end; stamp += day * stride) {
    const tick = x(stamp);
    grid += `<path d="M${tick} 29V277"/><text x="${tick}" y="301" text-anchor="middle">${formatDate.format(stamp)}</text>`;
  }
  const lines = plotted.map((series, index) => {
    if (section.style === 'bars') return series.values.map((value, i) => value > 0
      ? `<path stroke="${palette[index]}" stroke-width="${section.barWidth ?? 2}" d="M${x(rows[i].stamp)} 277V${y(value)}"/>` : '').join('');
    let previous = -Infinity;
    const points = series.values.map((value, i) => {
      if (!number(value)) return '';
      const time = rows[i].stamp;
      const op = time - previous === (section.dailyChart ? day : hour) ? 'L' : 'M';
      previous = time;
      return `${op}${x(time).toFixed(2)} ${y(value).toFixed(2)}`;
    }).join('');
    const markers = section.groups.map((group, i) => {
      const cell = group.cells[section.series.indexOf(series)];
      if (!section.dailyChart && cell.dailySummary) return '';
      const value = cell.value;
      if (!number(value) || series.op === 'sum') return '';
      return `<circle cx="${x(start + (i + .5) * day)}" cy="${y(value)}" r="3" fill="white" stroke="${palette[index]}"><title>${group.date} daily ${esc(series.label)}: ${display(value)}</title></circle>`;
    }).join('');
    return `<path d="${points}" stroke="${palette[index]}" stroke-width="1.8" fill="none" ${index === 1 ? 'stroke-dasharray="5 3"' : ''}/>${markers}`;
  }).join('');
  const legend = plotted.map((series, i) =>
    `<span><b style="color:${palette[i]}">━</b> ${esc(series.op === 'sum' ? section.axis : series.label)}</span>`).join('');
  return `<figure><svg viewBox="0 0 920 320" role="img" aria-label="${esc(section.title)} ${section.dailyChart ? 'daily' : 'hourly'} chart">
    <text x="77" y="19">${esc(section.axis)}</text><g class="grid">${grid}</g>${lines}</svg>
    <figcaption class="legend">${legend}${plotted.some(s => s.op !== 'sum') ? '<span>○ Daily statistic</span>' : ''}</figcaption></figure>`;
}

function weatherChart(section, rows, start, end) {
  if (!section.dailyChart) return chart(section, rows, start, end);
  const hourly = section.series.some(item => item.plot && item.values.some(number))
    ? '<h3>Hourly observations</h3>' + chart({ ...section, dailyChart: false }, rows, start, end)
    : '';
  const dates = section.groups.map(group => ({ stamp: Date.parse(group.date) + day / 2 }));
  const series = section.series.map((item, index) => ({
    ...item,
    values: section.groups.map(group => group.cells[index].value),
  }));
  const dailyAxis = { 'Solar Radiation': 'Solar radiation (MJ/m²/day)', Rainfall: 'Rainfall (in/day)' }[section.title];
  return hourly + '<h3>Daily summaries</h3>' + chart({
    ...section, series,
    ...(dailyAxis ? { axis: dailyAxis, style: 'bars', barWidth: Math.min(36, 440 / dates.length) } : {}),
  }, dates, start, end);
}

function windRose(rows, calmLimit) {
  const directions = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
  const limits = [1.6, 3.4, 5.5, 8, 10.8, 13.9, 17.2, Infinity];
  const labels = ['1–4', '4–8', '8–13', '13–18', '18–25', '25–31', '31–39', '39+'];
  const colors = ['#52a67b','#1957a0','#bd5337','#8749a6','#96830f','#197685','#666e77','#826543'];
  const bins = directions.map(() => Array(8).fill(0));
  let calm = 0;
  let count = 0;
  for (const row of rows) {
    const speed = row.WindSpd_ms_Avg;
    const direction = row.WindDir_Avg;
    if (!number(speed) || speed < 0) continue;
    if (speed < calmLimit) { calm++; count++; continue; }
    if (!number(direction) || direction < 0 || direction > 360) continue;
    bins[Math.round(direction / 22.5) % 16][limits.findIndex(limit => speed < limit)]++;
    count++;
  }
  if (!count) return '<p>No valid wind observations.</p>';
  const max = Math.max(10, Math.ceil(Math.max(...bins.map(bin => bin.reduce((a, b) => a + b, 0))) / count * 10) * 10);
  const ring = 158;
  const marks = [0.25,.5,.75,1].map(ratio => `<circle cx="200" cy="200" r="${ring * ratio}"/>`).join('');
  const lines = bins.map((bin, direction) => {
    const angle = direction * Math.PI / 8;
    const point = r => [200 + Math.sin(angle) * r, 200 - Math.cos(angle) * r];
    let from = 0;
    const stack = bin.map((value, i) => {
      const to = from + value / count * 100 / max * ring;
      const segment = value ? `<path d="M${point(from).join(' ')}L${point(to).join(' ')}" stroke="${colors[i]}" stroke-width="8"><title>${directions[direction]} ${labels[i]} mph: ${display(value / count * 100, 1)}%</title></path>` : '';
      from = to;
      return segment;
    }).join('');
    const [x, y] = point(178);
    return `<path d="M200 200L${point(ring).join(' ')}" stroke="#d9e4df"/>${stack}<text x="${x}" y="${y + 4}" text-anchor="middle">${directions[direction]}</text>`;
  }).join('');
  return `<figure class="rose"><svg viewBox="0 0 400 400" role="img" aria-label="Wind rose with 16 compass directions">
    <g class="grid">${marks}</g>${lines}
    <circle cx="200" cy="200" r="19" fill="white" stroke="#aabeb3"/>
    <text x="200" y="204" text-anchor="middle">${display(calm / count * 100, 0)}%</text>
    </svg><figcaption>Center shows calm hours. Outer ring represents ${max}% of valid observations. ${count} of ${rows.length} recorded hours used.</figcaption>
    <div class="legend">${labels.map((label,i) => `<span><b style="color:${colors[i]}">■</b> ${label} mph</span>`).join('')}</div></figure>
    <div class="table-wrap"><table><thead><tr><th>Direction</th><th>Hours</th><th>Percent</th></tr></thead><tbody>
    ${bins.map((bin,i) => { const n=bin.reduce((a,b)=>a+b,0); return `<tr><th scope="row">${directions[i]}</th><td>${n}</td><td>${display(n / count * 100, 1)}%</td></tr>`; }).join('')}
    <tr><th scope="row">Calm</th><td>${calm}</td><td>${display(calm / count * 100, 1)}%</td></tr></tbody></table></div>`;
}

function table(section) {
  return `<div class="table-wrap"><table><thead><tr><th scope="col">Date</th><th scope="col">Received</th>${section.series.map(f => `<th scope="col">${esc(f.label)}</th>`).join('')}</tr></thead>
  <tbody>${section.groups.map(group => `<tr><th scope="row">${group.date}</th><td>${group.hours}/24</td>${group.cells.map(cell =>
    `<td>${display(cell.value)}${cell.dailySummary ? ' <small>(daily summary)</small>' : cell.count < 24 && number(cell.value) ? ` <small>(${cell.count} h)</small>` : ''}</td>`).join('')}</tr>`).join('')}</tbody>
  <tfoot>${['Low','High','Average','Std Dev','Total'].map((label,i) => i === 4 && !section.series.some(f => f.op === 'sum') ? ''
    : `<tr><th scope="row">${label}</th><td>—</td>${section.stats.map(values => `<td>${display(values[i], i === 4 ? 3 : 2)}</td>`).join('')}</tr>`).join('')}</tfoot></table></div>`;
}

function historicPlots(periods, title) {
  const plots = periods.filter(period => period.charts[title]);
  if (!plots.length) return '';
  return `<div class="historical-plots"><h3>${title === 'Wind Rose' ? 'Wind direction by period' : 'Historical hourly plots'}</h3>
    ${plots.map(period => `<details><summary>${esc(period.from)} to ${esc(period.to)}</summary>
    <img loading="lazy" decoding="async" src="/history-data/center-charts/${esc(period.to)}/${esc(period.charts[title])}" alt="${esc(title)} from ${esc(period.from)} to ${esc(period.to)}"></details>`).join('')}</div>`;
}

function growingDegreePeriods(periods) {
  const entries = periods.filter(period => period.gdd.length);
  if (!entries.length) return '';
  return `<section id="growing-degree-periods"><h2>Growing degree days by date range</h2>
    <div class="table-wrap"><table><thead><tr><th>Date range</th><th>Method</th><th>Lower cutoff (°F)</th><th>Upper cutoff (°F)</th><th>Degree days (°F)</th></tr></thead>
    <tbody>${entries.map(period => period.gdd.map(([low, high, value], index) => `<tr><th scope="row">${esc(period.from)} to ${esc(period.to)}</th><td>GDD${index === 1 ? '2' : ''}</td><td>${low}</td><td>${high}</td><td>${display(value, 1)}</td></tr>`).join('')).join('')}</tbody></table></div></section>`;
}

export function irrigationSection({ daily, totals, partialDates = [], historicalCharts = [] }) {
  const start = Date.parse(daily[0][0]);
  const end = start + daily.length * day;
  const dates = daily.map(([date]) => ({ stamp: Date.parse(date) + day / 2 }));
  const charts = ['Reference ETo', 'Crop water need'].map((title, metric) => {
    const values = daily.map(row => row[metric + 1] == null ? null : row[metric + 1] / 100);
    if (!values.some(number)) return '';
    return `<h3>${title}</h3>` + chart({
      title: title + ' daily totals', axis: title + ' (in/day)', style: 'bars', dailyChart: true,
      barWidth: Math.min(36, 440 / daily.length),
      series: [{ plot: true, op: 'sum', values }],
    }, dates, start, end);
  }).join('');
  return `<section id="irrigation"><h2>Evapotranspiration and crop water need</h2>
    <p>Totals use the stored weekly value when dates match exactly, or sum the rounded daily values for this period. A dash indicates a missing value.</p>
    ${partialDates.length ? '<p><strong>Partial-day values:</strong> ' + partialDates.map(esc).join(', ') + '. Totals include these provisional readings.</p>' : ''}
    ${charts}
    ${historicPlots(historicalCharts, 'Evapotranspiration')}
    ${historicPlots(historicalCharts, 'Crop water need')}
    <div class="table-wrap"><table><thead><tr><th scope="col">Date</th><th scope="col">Reference ETo (in)</th><th scope="col">Crop water need (in)</th></tr></thead>
    <tbody>${daily.map(([date, eto, crop]) => `<tr><th scope="row">${esc(date)}${partialDates.includes(date) ? ' (partial)' : ''}</th><td>${display(eto == null ? null : eto / 100, 2)}</td><td>${display(crop == null ? null : crop / 100, 2)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><th scope="row">Total</th>${totals.map(total => `<td>${display(total.inches, 2)} (${total.days}/${daily.length} days)</td>`).join('')}</tr></tfoot>
    </table></div></section>`;
}

export function createReport({ sections, rows, start, end, period, settings, file, weatherOnly, station = 'Aliante', archiveLink, irrigation, weatherSummaryDays = 0, historicalCharts = [] }) {
  const expected = (end - start) / hour;
  const etCoverage = rows.filter(row => number(row.eto)).length;
  const offsets = `UTC${settings.utcOffset >= 0 ? '+' : ''}${settings.utcOffset}`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${esc(station)} station reports | NevMet</title><style>
  *{box-sizing:border-box}body{margin:0;background:#f4f7f3;color:#16312a;font:1rem/1.55 system-ui,sans-serif}
  header{background:#102b27;color:white;padding:2rem max(1rem,calc((100vw - 1020px)/2))}
  h1,h2{line-height:1.2;margin:.4rem 0}h1{font-size:clamp(2rem,5vw,3.45rem)}h2{font-size:1.65rem}
  p{margin:.45rem 0}main,nav{width:min(1020px,100% - 2rem);margin:1rem auto}nav{display:flex;flex-wrap:wrap;gap:.4rem}
  a{color:#235d42;text-underline-offset:.22em}nav a{background:#e0ece3;border-radius:.5rem;padding:.45rem .7rem;font-weight:650}
  .metadata,section{background:white;border:1px solid #dbe5df;border-radius:1rem;padding:clamp(1rem,4vw,2rem);margin-bottom:1rem}
  .metadata{border-left:5px solid #397052}.metadata small{color:#475d52}figure{margin:1rem 0}
  svg{display:block;width:100%;height:auto}svg text{fill:#36574b;font:14px system-ui,sans-serif}.grid path,.grid circle{stroke:#d8e3dd;fill:none}.rose svg{max-width:450px;margin:auto}.rose figcaption{text-align:center}
  .legend{display:flex;flex-wrap:wrap;gap:.35rem 1rem;justify-content:center;font-size:.875rem}.table-wrap{overflow:auto}
  .historical-plots{margin:1rem 0}.historical-plots details{border:1px solid #dbe5df;border-radius:.5rem;margin:.35rem 0;padding:.5rem .75rem}.historical-plots summary{cursor:pointer;color:#235d42;font-weight:650}.historical-plots img{display:block;max-width:100%;height:auto;margin:.75rem auto 0}
  table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{text-align:right;padding:.4rem .55rem;border-bottom:1px solid #e0e8e2;white-space:nowrap}
  th:first-child{text-align:left}thead,tfoot{background:#eaf1eb}small{color:#52665d}
  @media print{body{background:white;font-size:11pt}nav,.download{display:none}section{break-before:page;border:0;padding:0;break-inside:avoid}section:first-of-type{break-before:auto}.metadata{padding:.5rem;margin-bottom:.6rem}header{background:white;color:black;padding:0}header h1{font-size:24pt}main{width:100%}th,td{padding:.2rem .35rem}.rose svg{max-width:260px}.rose+div table{font-size:9pt}.rose+div th,.rose+div td{padding:.1rem .3rem}}
  </style><header><strong>NevMet · ${esc(station)}</strong><h1>Weather station reports</h1><p>${period} · Station clock${settings.utcOffset == null ? '' : ` (${offsets})`}</p></header>
  <nav aria-label="Reports">${irrigation ? '<a href="#irrigation">ETo and crop water need</a>' : ''}${sections.map(s => `<a href="#${idFor(s.title)}">${esc(s.title)}</a>`).join('')}</nav>
  <main><div class="metadata"><p><strong>${rows.length} of ${expected} hourly records received.</strong> ${weatherOnly ? '' : `${etCoverage} hours have valid ET₀ inputs. `}Partial days are labeled. Totals sum available observations.</p>
  <p><small>${rows.length ? `Logger ${esc(file.logger)} · Last observation in report: ${new Date(rows.at(-1).stamp).toISOString().slice(0,16).replace('T',' ')} · Repeated timestamps replaced: ${file.duplicate} · Invalid export lines skipped: ${file.malformed}` : 'Hourly weather observations are unavailable for this period.'}</small></p>
  ${weatherSummaryDays ? '<p>Daily summaries are available for ' + weatherSummaryDays + (weatherSummaryDays === 1 ? ' day.' : ' days.') + ' Hour counts reflect hourly observations.</p>' : ''}
  <p class="download">${archiveLink ? `<a href="${esc(archiveLink)}">Back to historical data</a>` : '<a href="daily.csv">Daily CSV</a>'}${weatherOnly ? '' : ' · <a href="hourly-et-rain.csv">Hourly ET₀ and rainfall CSV</a>'}</p></div>
  ${irrigation ? irrigationSection({ ...irrigation, historicalCharts }) : ''}
  ${sections.map(s => `<section id="${idFor(s.title)}"><h2>${esc(s.title)}</h2>
    ${s.title === 'Evapotranspiration' ? `<p>Hourly standardized short-crop (grass) reference ET₀. Wind adjusted from ${settings.height} m to 2 m. Calculation uses ${settings.latitude.toFixed(5)}°, ${settings.longitude.toFixed(5)}° and ${settings.elevation} m elevation.</p>` : ''}
    ${s.title.startsWith('Growing Degree') ? '<p>Hourly mean temperature with a 50 °F base and an 86 °F upper cutoff.</p>' : ''}
    ${s.title === 'Wind Rose' ? (rows.length ? windRose(rows, weatherOnly ? 1 / 2.236936292 : .3) : '') : (s.style === 'table' ? '' : weatherChart(s, rows, start, end)) + table(s)}
    ${historicPlots(historicalCharts, s.title)}</section>`).join('')}
  ${growingDegreePeriods(historicalCharts)}
  </main></html>`;
}
