import { reports } from './reports.js';

const defaultStation = 'Aliante';

const stations = [
  { id: 'Center', name: 'Cooperative Extension', area: 'North Las Vegas', lat: 36.3144897, lon: -115.2033396 },
  { id: 'Aliante', name: 'Aliante', area: 'North Las Vegas', lat: 36.2953419, lon: -115.1826146 },
  { id: 'Red_Rock', name: 'Red Rock', area: 'West Las Vegas Valley', lat: 36.1484290, lon: -115.3476993 },
  { id: 'Sunset', name: 'Sunrise', area: 'East Las Vegas Valley', lat: 36.1425838, lon: -115.0548509 },
  { id: 'Dragon_Ridge', name: 'DragonRidge', area: 'Henderson', lat: 36.0079534, lon: -115.0448021 },
];

const newsSources = [
  ['bbc', 'BBC Science & Environment', 'https://www.bbc.com/news/science_and_environment'],
  ['phys', 'Phys.org Earth & Climate', 'https://phys.org/earth-news/'],
  ['scitech', 'SciTechDaily Earth', 'https://scitechdaily.com/news/earth/'],
  ['sciencedaily', 'ScienceDaily Environment', 'https://www.sciencedaily.com/news/earth_climate/'],
];
const mapId = '1j4umU__ajTXQf6Pn9HXUu2lsQ27g69g';
const main = document.querySelector('main');
const query = new URLSearchParams(location.search);
const coords = (lat, lon) => `${lat.toFixed(4)}°, ${lon.toFixed(4)}°`;
const asset = (path) => '/assets/' + path.split('/').map(encodeURIComponent).join('/');
const stationUrl = (id) => '/stations?station=' + encodeURIComponent(id);
const reportDateFormat = new Intl.DateTimeFormat('en-US', { month:'short', day:'numeric', year:'numeric', timeZone:'UTC' });
const reportDate = date => reportDateFormat.format(new Date(date + 'T00:00:00Z'));
const alphabetical = (first, second) => first.name.localeCompare(second.name, 'en');

function reportLinks(entries) {
  return entries.map(report =>
    `<li><a href="${report.href ?? asset(report.page)}" target="_blank" rel="noopener">${report.title}<span class="report-date">${report.date}</span></a></li>`).join('');
}

function page(title, subtitle, content) {
  document.title = `${title} | NevMet`;
  main.innerHTML = `<section class="subhero"><div class="shell"><p class="eyebrow">NevMet</p>
    <h1>${title}</h1><p>${subtitle}</p></div></section>${content}`;
}

function setUpLocations(choose) {
  const button = document.querySelector('[data-locate]');
  const status = document.querySelector('[data-location]');
  button.addEventListener('click', () => {
    if (!navigator.geolocation) {
      status.textContent = 'Location is unavailable in this browser. You can select any station manually.';
      return;
    }
    button.disabled = true;
    status.textContent = 'Looking up your location…';
    navigator.geolocation.getCurrentPosition(({coords: position}) => {
      const radians = (value) => value * Math.PI / 180;
      function distance(station) {
        const lat = radians(station.lat - position.latitude);
        const lon = radians(station.lon - position.longitude);
        const h = Math.sin(lat / 2) ** 2
          + Math.cos(radians(position.latitude)) * Math.cos(radians(station.lat)) * Math.sin(lon / 2) ** 2;
        return 3958.8 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
      }
      const closest = stations.map(station => ({ station, miles: distance(station) })).sort((a, b) => a.miles - b.miles)[0];
      status.textContent = `Your location: ${coords(position.latitude, position.longitude)}. Nearest station: ${closest.station.name} (${closest.miles.toFixed(1)} mi).`;
      button.disabled = false;
      choose(closest.station.id);
    }, () => {
      status.textContent = 'Could not get your location. Check browser permissions or select a station manually.';
      button.disabled = false;
    }, { timeout: 10000, maximumAge: 300000 });
  });
}

function home() {
  const picker = document.querySelector('#station-picker');
  const stationSelect = document.querySelector('#monitor-station');
  const period = document.querySelector('#period');
  const graph = document.querySelector('#report-graph');
  const graphLink = document.querySelector('#graph-link');
  const graphError = document.querySelector('#graph-error');
  let overview;
  let chosen = stations.find(station => station.id === query.get('station'))
    ?? stations.find(station => station.id === defaultStation);
  stationSelect.replaceChildren(...stations.toSorted(alphabetical).map(station => new Option(station.name, station.id)));
  picker.innerHTML = stations.map(station => `<button type="button" data-id="${station.id}">
    <strong>${station.name}</strong><small>${station.area}</small></button>`).join('');
  function render() {
    stationSelect.value = chosen.id;
    const preview = overview?.[chosen.id]?.[period.value.toLowerCase()];
    const report = preview?.graph ? preview : null;
    document.querySelector('#station-name').textContent = chosen.name;
    document.querySelector('#station-coords').textContent = coords(chosen.lat, chosen.lon);
    document.querySelector('#station-reports').href = stationUrl(chosen.id);
    document.querySelector('#graph-title').textContent = report?.title ?? 'Station observations';
    document.querySelector('#report-date').textContent = report ? `${reportDate(report.from)} – ${reportDate(report.to)}` : '';
    graphLink.hidden = !report;
    graphError.hidden = Boolean(report);
    if (report) {
      graphLink.href = report.report;
      graph.alt = `${report.title} chart for ${chosen.name}. Open the complete report for details.`;
      graph.src = report.graph;
    } else if (overview) {
      graphError.textContent = 'Recent observations are unavailable for this station.';
    }
    picker.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', button.dataset.id === chosen.id));
  }
  function select(id) {
    chosen = stations.find(station => station.id === id);
    render();
  }
  graph.addEventListener('error', () => {
    graphLink.hidden = true;
    graphError.hidden = false;
  });
  picker.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button) select(button.dataset.id);
  });
  period.addEventListener('change', render);
  stationSelect.addEventListener('change', () => select(stationSelect.value));
  setUpLocations(select);
  render();
  fetch('/history-data/overview.json').then(response => {
    if (!response.ok) throw new Error('Station observations unavailable');
    return response.json();
  }).then(data => {
    overview = data;
    render();
  }).catch(() => {
    graphError.textContent = 'Station observations could not be loaded.';
  });
  const news = document.querySelector('#news');
  news.innerHTML = newsSources.map(([id, title, url]) => `<article class="news-source" data-source="${id}">
    <h3>${title}</h3><div class="headlines"></div><a class="quiet-link" href="${url}">Visit publisher</a></article>`).join('');
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      observer.disconnect();
      newsSources.forEach(([id]) => loadHeadlines(id));
    }
  }, { rootMargin: '250px' });
  observer.observe(news);
}

async function loadHeadlines(id) {
  const container = document.querySelector(`[data-source="${id}"] .headlines`);
  container.textContent = 'Loading headlines…';
  try {
    const response = await fetch('/api/news/' + id, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('Feed unavailable');
    const xml = new DOMParser().parseFromString(await response.text(), 'application/xml');
    const list = document.createElement('ul');
    for (const item of xml.querySelectorAll('item')) {
      const title = item.querySelector('title')?.textContent.trim();
      const url = item.querySelector('link')?.textContent.trim();
      if (!title || !/^https?:\/\//i.test(url ?? '')) continue;
      const line = list.appendChild(document.createElement('li'));
      const link = line.appendChild(document.createElement('a'));
      link.textContent = title;
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      if (list.childElementCount === 3) break;
    }
    if (!list.childElementCount) throw new Error('No headlines');
    container.replaceChildren(list);
  } catch {
    container.textContent = 'Headlines are temporarily unavailable.';
  }
}

function directory() {
  page('Station reports', 'Find the latest published weather and water reports from the five monitoring stations.', `
    <div class="shell page-body report-layout">
      <section class="directory" aria-labelledby="directory-title">
        <h2 id="directory-title">Report directory</h2>
        <div class="filters">
          <label>Station<select id="filter-station">${stations.toSorted(alphabetical).map(s => `<option value="${s.id}">${s.name}</option>`).join('')}</select></label>
          <label>Period<select id="filter-period"><option value="">All periods</option><option>Weekly</option><option>Monthly</option></select></label>
          <label>Search reports<input id="filter-text" type="search" placeholder="e.g. rainfall"></label>
        </div>
        <p><a id="station-history" class="quiet-link" href="/history">Browse historical reports</a></p>
        <p id="report-count" class="muted" role="status"></p><ul id="report-list" class="report-list"></ul>
      </section>
      <aside id="station-map" class="map-panel">
        <h2>Station map</h2>
        <p class="muted">Find the stations across the Las Vegas Valley.</p>
        <iframe title="NevMet ET station locations" loading="lazy" src="https://www.google.com/maps/d/embed?mid=${mapId}&amp;ehbc=2E312F&amp;noprof=1"></iframe>
        <a href="https://www.google.com/maps/d/viewer?mid=${mapId}" class="quiet-link" target="_blank" rel="noopener">Open map in Google Maps</a>
        <p><button type="button" class="button primary" data-locate>Find my nearest station</button></p>
        <p class="location-status" data-location role="status"></p>
      </aside>
    </div>`);
  const station = document.querySelector('#filter-station');
  const period = document.querySelector('#filter-period');
  const search = document.querySelector('#filter-text');
  const list = document.querySelector('#report-list');
  const count = document.querySelector('#report-count');
  const normalize = value => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  let latest;
  let loadFailed = false;
  function render() {
    const stationReports = latest?.[station.value];
    const current = ['Weekly', 'Monthly'].flatMap(label =>
      (stationReports?.[label.toLowerCase()]?.directory ?? []).map(report => ({
        ...report, title: label + ' ' + report.title,
        date: `${reportDate(report.from)} – ${reportDate(report.to)}`,
      })));
    const matches = current.filter(({title}) => title.startsWith(period.value)
      && normalize(title).includes(normalize(search.value)));
    document.querySelector('#station-history').href = '/history?station=' + encodeURIComponent(station.value);
    list.innerHTML = reportLinks(matches);
    count.textContent = matches.length
      ? `${matches.length} report${matches.length === 1 ? '' : 's'}`
      : current.length ? 'No matching reports. Try a different term or period.'
        : loadFailed ? 'Recent station reports could not be loaded.'
          : latest ? 'Recent reports are unavailable for this station. Browse Historical Data for published reports.'
            : 'Loading recent station reports…';
  }
  function select(id) {
    station.value = id;
    history.replaceState(null, '', stationUrl(id) + location.hash);
    render();
  }
  station.value = Object.hasOwn(reports, query.get('station')) ? query.get('station') : defaultStation;
  station.addEventListener('change', () => select(station.value));
  period.addEventListener('change', render);
  search.addEventListener('input', render);
  setUpLocations(select);
  render();
  fetch('/history-data/overview.json').then(response => {
    if (!response.ok) throw new Error('Recent reports unavailable');
    return response.json();
  }).then(data => {
    latest = data;
    render();
  }).catch(() => {
    loadFailed = true;
    render();
  });
}

async function historyView() {
  page('Historical data', 'Browse weekly and monthly weather and water reports from NevMet stations.', `
    <div class="shell page-body"><details class="directory coverage" aria-labelledby="coverage-title">
      <summary><h2 id="coverage-title">Station data coverage</h2></summary>
      <div class="filters">
        <label>Measurement<select id="coverage-metric"></select></label>
        <label>Year<select id="coverage-year"></select></label>
      </div>
      <p class="muted">Compare the share of each calendar month with data. Select a month for counts, notes and the report.</p>
      <div class="coverage-grid" tabindex="0" role="region" aria-label="Scrollable station coverage table">
        <table aria-label="Monthly coverage by station"><thead></thead><tbody></tbody></table>
      </div>
      <p class="coverage-legend"><span class="coverage-full">95–100%</span><span class="coverage-most">75–94%</span><span class="coverage-some">1–74%</span><span class="coverage-zero">0%</span><span class="coverage-none">— No count</span><span>⚑ Review note</span></p>
      <div class="coverage-details" aria-live="polite">Select a month to see its details.</div>
    </details><section class="directory" aria-labelledby="archive-title">
      <h2 id="archive-title">Report archive</h2>
      <div class="filters" id="archive-filters" hidden>
        <label>Station<select id="archive-station"></select></label>
        <label>Year<select id="archive-year"></select></label>
        <label>Period<select id="archive-period"><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label>
      </div>
      <p id="archive-status" class="muted" role="status">Loading historical reports…</p>
      <div class="archive-table" id="archive-table" hidden>
        <table><thead><tr><th scope="col">Period</th><th scope="col">Hours recorded</th><th scope="col">Wind hours</th>
          <th scope="col">Rainfall (in)</th><th scope="col">Low / high (°F)</th><th scope="col">Solar (MJ/m²)</th>
          <th scope="col">ETo (in)</th><th scope="col">Crop water need (in)</th>
        </tr></thead><tbody></tbody></table>
      </div>
      <div id="published-archive" hidden>
        <h3>Published station reports</h3>
        <ul class="report-list"></ul>
      </div>
    </section></div>`);
  const status = document.querySelector('#archive-status');
  try {
    const response = await fetch('/history-data/index.json');
    if (!response.ok) throw new Error('Archive unavailable');
    const archive = await response.json();
    renderStationCoverage(archive);
    const picker = document.querySelector('#archive-station');
    const year = document.querySelector('#archive-year');
    const period = document.querySelector('#archive-period');
    period.value = query.get('period') === 'monthly' ? 'monthly' : 'weekly';
    const table = document.querySelector('#archive-table');
    const body = table.querySelector('tbody');
    const published = document.querySelector('#published-archive');
    const format = new Intl.DateTimeFormat('en-US', { month:'short', day:'numeric', timeZone:'UTC' });
    const labelDate = value => format.format(new Date(value + 'T00:00:00Z'));
    const monthFormat = new Intl.DateTimeFormat('en-US', { month:'long', year:'numeric', timeZone:'UTC' });
    const value = (num, digits) => Number.isFinite(num) ? num.toFixed(digits) : '—';
    const irrigationCell = (metric, days) => value(metric?.inches, 2)
      + (metric?.days > 0 && metric.days < days ? ` <small>${metric.days}/${days} days</small>` : '');
    const entries = () => period.value === 'monthly' ? selected.months ?? [] : selected.weeks;
    let selected = archive.find(item => item.id === query.get('station'))
      ?? archive.find(item => item.id === defaultStation) ?? archive[0];
    picker.replaceChildren(...archive.toSorted(alphabetical).map(item => new Option(item.name, item.id)));
    picker.value = selected.id;

    function setYears(preferred) {
      const years = new Set(entries().map(item => item.from.slice(0, 4)));
      if (reports[selected.id]?.some(report => report.date.endsWith('2025'))) years.add('2025');
      year.replaceChildren(...[...years].sort().reverse().map(label => new Option(label, label)));
      year.disabled = years.size === 0;
      if (years.has(preferred)) year.value = preferred;
    }
    function render() {
      const monthly = period.value === 'monthly';
      const results = entries().filter(item => item.from.startsWith(year.value));
      const savedReports = selected.id !== 'Center' && year.value === '2025'
        ? (reports[selected.id] ?? []).filter(report => report.date.endsWith('2025')
          && report.title.startsWith(monthly ? 'Monthly ' : 'Weekly '))
        : [];
      published.hidden = savedReports.length === 0;
      published.querySelector('ul').innerHTML = reportLinks(savedReports);
      table.hidden = results.length === 0;
      status.textContent = results.length
        ? `${results.length} ${monthly ? 'calendar-month' : 'Sunday–Saturday weekly'} reports. Partial periods have missing hours. Dashes indicate unavailable data.`
        : savedReports.length ? `${savedReports.length} published reports for ${year.value}.`
          : 'A raw hourly export is needed to generate historical reports for this station.';
      body.innerHTML = results.map(item => {
        const expected = item.expectedHours ?? 168;
        const label = monthly ? monthFormat.format(new Date(item.from + 'T00:00:00Z'))
          : `${labelDate(item.from)} – ${labelDate(item.to)}`;
        return `<tr>
        <th scope="row"><a href="${item.report}">${label}</a>${item.weatherSummaryDays ? ` <small>${item.weatherSummaryDays} ${item.weatherSummaryDays === 1 ? 'day' : 'days'} with daily summaries</small>` : ''}</th>
        <td>${item.hours} / ${expected}${item.hours < expected ? ' <small>Partial</small>' : ''}</td>
        <td>${item.windHours} / ${expected}</td><td>${value(item.rain, 2)}${item.rainHours < item.hours ? ' <small>Partial</small>' : ''}</td>
        <td>${value(item.min, 1)} / ${value(item.max, 1)}</td><td>${value(item.solar, 2)}</td>
        <td>${irrigationCell(item.irrigation?.[0], expected / 24)}${item.irrigationPartialDates?.length ? ' <small>Partial day included</small>' : ''}</td><td>${irrigationCell(item.irrigation?.[1], expected / 24)}${item.irrigationPartialDates?.length ? ' <small>Partial day included</small>' : ''}</td>
      </tr>`; }).join('');
      const params = new URLSearchParams({ station: selected.id });
      if (year.value) params.set('year', year.value);
      if (monthly) params.set('period', 'monthly');
      history.replaceState(null, '', '/history?' + params);
    }
    picker.addEventListener('change', () => {
      selected = archive.find(item => item.id === picker.value);
      setYears(year.value);
      render();
    });
    year.addEventListener('change', render);
    period.addEventListener('change', () => {
      setYears(year.value);
      render();
    });
    setYears(query.get('year'));
    document.querySelector('#archive-filters').hidden = false;
    render();
  } catch {
    status.textContent = 'Historical reports could not be loaded. Reload the page to try again.';
  }
}

function renderStationCoverage(archive) {
  const panel = document.querySelector('.coverage');
  const measurement = panel.querySelector('#coverage-metric');
  const year = panel.querySelector('#coverage-year');
  const details = panel.querySelector('.coverage-details');
  const metrics = {
    hours: 'Hourly records', temperature: 'Air temperature', rainHours: 'Rainfall', windHours: 'Wind speed',
    solar: 'Solar radiation', eto: 'Reference ETo', crop: 'Crop water need',
  };
  let counts = {};
  measurement.replaceChildren(...Object.entries(metrics).map(([key, label]) => new Option(label, key)));
  const years = [...new Set(archive.flatMap(station => (station.months ?? []).map(month => month.from.slice(0, 4))))].sort().reverse();
  year.replaceChildren(...years.map(value => new Option(value, value)));
  if (years.includes(query.get('year'))) year.value = query.get('year');
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
  const dates = Array.from({ length: 12 }, (_, index) => new Date(Date.UTC(2000, index, 1)));
  panel.querySelector('thead').innerHTML = '<tr><th scope="col">Station</th>' +
    dates.map(date => `<th scope="col">${monthLabel.format(date)}</th>`).join('') + '</tr>';

  function render() {
    const key = measurement.value;
    const daily = key === 'eto' || key === 'crop';
    const units = daily ? 'days' : 'hours';
    details.textContent = 'Select a month to see its details.';
    const rows = archive.toSorted(alphabetical).map(station => {
      const row = document.createElement('tr');
      const name = document.createElement('th');
      name.scope = 'row';
      name.textContent = station.name;
      row.append(name);
      for (const [index, date] of dates.entries()) {
        const monthKey = `${year.value}-${String(index + 1).padStart(2, '0')}`;
        const month = station.months?.find(item => item.from.startsWith(monthKey));
        const cell = document.createElement('td');
        if (!month) {
          cell.className = 'coverage-none';
          cell.textContent = '—';
          row.append(cell);
          continue;
        }
        const expected = month.expectedHours / (daily ? 24 : 1);
        const available = daily ? month.irrigation?.[key === 'eto' ? 0 : 1]?.days ?? 0
          : key === 'temperature' || key === 'solar' ? counts[station.id]?.[monthKey]?.[key] : month[key];
        const percent = Number.isFinite(available) && expected > 0
          ? available === 0 ? 0 : available === expected ? 100 : Math.max(1, Math.min(99, Math.round(100 * available / expected))) : null;
        const notes = [];
        if (key === 'temperature' && month.min <= -39 && month.min != null) notes.push(`Monthly low of ${month.min.toFixed(1)} °F merits review.`);
        if (daily && available && month.irrigationPartialDates?.length) notes.push('The archive includes one or more partial irrigation days.');
        if (month.weatherSummaryDays && ['hours', 'temperature', 'solar'].includes(key)) {
          notes.push(`Daily weather summaries are available for ${month.weatherSummaryDays} days with incomplete hourly data in this month.`);
        }
        const button = document.createElement('button');
        button.type = 'button';
        button.className = percent == null ? 'coverage-none' : percent === 0 ? 'coverage-zero'
          : percent >= 95 ? 'coverage-full' : percent >= 75 ? 'coverage-most' : 'coverage-some';
        button.textContent = `${percent == null ? '—' : percent + '%'}${notes.length ? ' ⚑' : ''}`;
        const title = `${station.name} · ${monthLabel.format(date)} ${year.value} · ${metrics[key]}`;
        button.setAttribute('aria-label', `${title}, ${percent == null ? 'count unavailable' : percent + '% coverage'}${notes.length ? ', review note' : ''}`);
        button.addEventListener('click', () => {
          const heading = document.createElement('strong');
          heading.textContent = title;
          const summary = document.createElement('p');
          summary.textContent = percent == null ? 'The archive does not have a count for this measurement.'
            : `${available} of ${expected} ${units} available (${percent}%).`;
          const note = document.createElement('p');
          note.textContent = notes.join(' ') || 'No review note from the coverage checks.';
          const link = document.createElement('a');
          link.href = month.report;
          link.textContent = 'Open monthly report';
          details.replaceChildren(heading, summary, note, link);
          if (innerWidth < 700) details.scrollIntoView({ block: 'nearest' });
        });
        cell.append(button);
        row.append(cell);
      }
      return row;
    });
    panel.querySelector('tbody').replaceChildren(...rows);
  }
  measurement.addEventListener('change', render);
  year.addEventListener('change', render);
  render();
  fetch('/history-data/coverage.json').then(response => {
    if (!response.ok) throw new Error('Coverage counts unavailable');
    return response.json();
  }).then(data => {
    counts = data;
    if (['temperature', 'solar'].includes(measurement.value)) render();
  }).catch(() => {});
}
function guide() {
  const pdf = '/assets/documents/NevMet21826.pdf';
  page('NevMet guide', 'Learn how the Southern Nevada weather station network measures weather and water use.', `
    <article class="shell page-body prose">
      <h2>Read the NevMet guide</h2>
      <p>The guide introduces the monitoring stations and explains evapotranspiration and its role in understanding landscape water use.</p>
      <p class="muted">PDF · 30 pages · 34 MB</p>
      <div class="actions">
        <a class="button primary" href="${pdf}" download="NevMet-Guide.pdf">Download PDF guide</a>
        <a class="quiet-link" href="${pdf}">Open PDF in browser</a>
        <a class="quiet-link" href="#et107">View the ET107 station diagram</a>
      </div>
    </article>
    <section class="shell et107" id="et107" aria-labelledby="et107-heading">
      <h2 id="et107-heading">ET107 weather station</h2>
      <p class="et107-intro">The ET107 mounts its weather sensors and enclosure on a 3 m pole. This schematic follows the measurements from the sensors to the reports.</p>
      <div class="et107-visuals">
      <figure class="et107-diagram" aria-label="ET107 data flow">
        <div class="et107-lane">
          <h3>Weather measurements</h3>
          <ul class="et107-sensors">
            <li>Air temperature and relative humidity</li>
            <li>Solar radiation</li><li>Rainfall</li><li>Wind speed and direction</li>
          </ul>
          <span class="et107-arrow" aria-hidden="true">↓</span>
          <div class="et107-node"><strong>CR1000 data logger</strong><span>Weatherproof enclosure · stores hourly observations</span></div>
          <span class="et107-arrow" aria-hidden="true">↓</span>
          <div class="et107-node"><strong>Cellular modem and antenna</strong><span>Weather station data sent over the cellular network</span></div>
          <span class="et107-arrow" aria-hidden="true">↓</span>
          <div class="et107-node"><strong>VisualWeather → NevMet</strong><span>Collected observations, ETo and crop water reports</span></div>
        </div>
        <figcaption><a href="https://s.campbellsci.com/documents/us/product-brochures/b_et107.pdf#page=2">Campbell Scientific mounting illustration</a></figcaption>
      </figure>
      <div class="et107-equipment">
        <figure class="et107-photo">
          <img src="/assets/et107-station.png" alt="ET107 weather station with sensors mounted above the logger enclosure" width="412" height="506" loading="lazy" decoding="async">
        </figure>
      </div>
      </div>
      <h3>Sensor measurement accuracy</h3>
      <div class="archive-table et107-table">
        <table><thead><tr><th scope="col">Measurement</th><th scope="col">ET107 sensor option</th><th scope="col">Manufacturer specification</th></tr></thead>
        <tbody>
          <tr><th scope="row">Air temperature</th><td>Vaisala HMP60, in a radiation shield</td><td>±0.6 °C (±1.1 °F)</td></tr>
          <tr><th scope="row">Relative humidity</th><td>Vaisala HMP60</td><td>At 0–40 °C, ±3 percentage points up to 90% RH and ±5 above 90% RH. Outside that temperature band, the respective values are ±5 and ±7 points within the sensor’s rated temperature range.</td></tr>
          <tr><th scope="row">Solar radiation</th><td>CS305-ET pyranometer</td><td>±5% for daily total radiation</td></tr>
          <tr><th scope="row">Rainfall</th><td>TE525-ET tipping bucket</td><td>±1% at rates up to 2 in/hr (50.8 mm/hr), with 0.01 in (0.254 mm) per tip</td></tr>
        </tbody></table>
      </div>
      <p class="et107-sources"><a href="https://s.campbellsci.com/documents/sp/brochures/component/b_et107.pdf#page=2">ET107 component specifications</a> · <a href="https://s.campbellsci.com/documents/us/manuals/hmp60.pdf#page=7">HMP60 manual</a> · <a href="https://www.campbellsci.com.au/cs305-et">CS305-ET specifications</a></p>
    </section>`);
  if (location.hash === '#et107') document.querySelector('#et107')?.scrollIntoView();
}

function about() {
  page('About NevMet', 'The Nevada Evapotranspiration Monitoring and Education Tool makes local water-use data easier to explore.', `
    <article class="shell page-body prose">
      <h2>What is evapotranspiration?</h2>
      <p>Evapotranspiration, or ET, combines water evaporating from surfaces with water released by plants. Station reports also include rainfall, temperature, and other local weather readings.</p>
      <h2>Research and education</h2>
      <p>NevMet draws on work at the Center for Urban Water Conservation in North Las Vegas. The center brings together UNLV, UNR, and the City of North Las Vegas through applied research, demonstration projects, and public education.</p>
      <h2>Our mission</h2>
      <p>Make environmental data accessible to residents, researchers, and educators, support informed irrigation decisions, and promote water conservation across Southern Nevada.</p>
      <p><a class="quiet-link" href="/stations">Explore station reports</a></p>
    </article>`);
}

function contact() {
  const team = [
    {name:'Dale Devitt', role:'Soil and Water Professor', bio:'Studies soil–plant–water relationships in arid environments, with an emphasis on irrigated systems and water quality.', address:'Department of Life Sciences, 4505 S Maryland Pkwy, Las Vegas, NV 89154', email:'dale.devitt@unlv.edu', phone:'+17028954699', profile:'https://www.unlv.edu/people/dale-devitt', image:'https://i.ibb.co/HTHpXcZx/Devitt-214x300.jpg'},
    {name:'Brian Bird', role:'Senior Software Engineer and Hydrologist', bio:'Works in hydraulic analysis and modeling, evapotranspiration data collection, and application development.', email:'birdsoftware@gmail.com', profile:'https://linkedin.com/in/brianmbird', research:'https://oasis.library.unlv.edu/thesesdissertations/832/', image:'https://media.licdn.com/dms/image/v2/C5603AQHTMK1dNSbn8g/profile-displayphoto-shrink_200_200/profile-displayphoto-shrink_200_200/0/1542953798638?e=2147483647&v=beta&t=oWu3FSDrqyvPyAXTP7SqrjZN7hlx-VQEHphKNDMVjKA'},
    {name:'Marilin Lopez-Bermudez', role:'Greenhouse & Field Operations Manager', bio:'Leads greenhouse and field operations.', address:'4734 Horse Dr., North Las Vegas, NV 89084', email:'marilin.lopez-bermudez@unlv.edu', phone:'+17027741444', profile:'https://www.instagram.com/center4urbanwaterconservation/', image:'https://i.ibb.co/zc40tPd/Marilin-Lopez-Bermudez.jpg'},
    {name:'Logan Love', role:'Staff Research Associate III', bio:'Works on water conservation in the Mojave Desert.', address:'8050 Paradise Road, Suite 100, Las Vegas, NV 89123', email:'llove@unr.edu', profile:'https://extension.unr.edu/profile.aspx?ID=1945', image:'https://i.ibb.co/rKbj31zz/9279571b577db216e56bc2dc4a30fb47.jpg'},
  ];
  page('Contact the team', 'Meet the people behind NevMet and its station network.', `
    <div class="shell page-body people">${team.map(person => `<article class="person">
      <img loading="lazy" src="${person.image}" alt="" width="72" height="72"><h2>${person.name}</h2><p class="muted">${person.role}</p><p>${person.bio}</p>
      <ul>${person.address ? `<li>${person.address}</li>` : ''}
        <li><a href="mailto:${person.email}">${person.email}</a></li>
        ${person.phone ? `<li><a href="tel:${person.phone}">${person.phone}</a></li>` : ''}
        <li><a href="${person.profile}">Profile</a></li>
        ${person.research ? `<li><a href="${person.research}">Research thesis</a></li>` : ''}
      </ul></article>`).join('')}</div>`);
  document.querySelectorAll('.person img').forEach(image => image.addEventListener('error', () => { image.hidden = true; }));
}

const route = location.pathname.replace(/\/$/, '') || '/home-view';
document.querySelectorAll('nav a').forEach(link => {
  if (link.getAttribute('href') === route) link.setAttribute('aria-current', 'page');
  else link.removeAttribute('aria-current');
});
switch (route) {
  case '/technician':
    page('Station health', 'Monitor collection, power, and sensor readings across the NevMet network.', '<div class="shell page-body" id="technician">Loading station diagnostics…</div>');
    import('./technician.js').then(({ showTechnician }) => showTechnician(document.querySelector('#technician')))
      .catch(() => { document.querySelector('#technician').textContent = 'Station diagnostics could not be loaded.'; });
    break;
  case '/home-view': home(); break;
  case '/stations': directory(); break;
  case '/history': historyView(); break;
  case '/guide': guide(); break;
  case '/about': about(); break;
  case '/contact': contact(); break;
  default: page('Page not found', 'The page you requested is unavailable.', '<p class="shell page-body"><a href="/home-view">Return to the overview</a></p>');
}
if (location.hash === '#station-map') document.querySelector('#station-map')?.scrollIntoView();
