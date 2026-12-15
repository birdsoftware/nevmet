const escape = value => String(value ?? '—').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const format = (value, unit = '', digits = 1) => Number.isFinite(value)
  ? value.toFixed(digits) + (unit ? ' ' + unit : '') : '—';
const timestamp = value => escape(value?.slice(0, 16));
const driftFlag = sensor => Boolean(sensor.drift?.flag);
const flatFlag = sensor => sensor.flatHours >= (sensor.label === 'Solar radiation' ? 4 : 12);
const sensorFlag = sensor => sensor.missing || sensor.invalid || flatFlag(sensor) || driftFlag(sensor);
const batteryFlag = station => [station.batteryNow, station.batteryLow].some(value => Number.isFinite(value) && value < station.batteryLimit);
const startupReasons = new Map([[0, 'Normal shutdown'], [-1, 'Power-loss restart'], [-2, 'Watchdog restart']]);
const startupReason = code => startupReasons.get(code) ?? (code === null ? 'Unavailable' : 'Logger code ' + code);
const age = hours => Number.isFinite(hours) ? format(hours, 'h ago') : 'age unavailable';

function state(station) {
  if (station.ageHours === null) return ['No hourly data', 'alert'];
  if (station.ageHours >= 6) return ['Collection delayed', 'alert'];
  if (station.ageHours >= 2 || station.received < 168 || batteryFlag(station)
    || station.sensors.some(sensorFlag) || station.faults.some(fault => fault.increase > 0 || fault.resets)
    || station.windNoData > 0 || station.windDiagnostics > 0 || station.enclosure >= 80
    || station.sources.some(source => source.unavailable)) return ['Needs review', 'watch'];
  return ['No flags', 'good'];
}

function checks(station) {
  const items = [];
  if (station.ageHours === null || station.ageHours >= 2) items.push('Check the VisualWeather collection schedule, station communications and export timestamps.');
  if (station.received < 168) items.push('Compare the missing hours with VisualWeather collection logs and recover records from logger memory where available.');
  if (batteryFlag(station)) items.push('Measure battery voltage under load. Inspect the charging source, regulator, terminals and connections.');
  if (station.faults.some(fault => fault.increase > 0 || fault.resets)) items.push('Review logger restart history and changes in fault counters. Check power and scan timing.');
  if (station.enclosure >= 80) items.push('Inspect the enclosure seal, cable entries and desiccant for moisture.');
  if (station.windNoData > 0 || station.windDiagnostics > 0) items.push('Review the latest wind diagnostic counts and inspect the wind sensor communications.');
  for (const sensor of station.sensors.filter(sensorFlag)) items.push(sensor.check);
  return [...new Set(items)];
}

function alertReasons(station) {
  const reasons = [];
  if (station.ageHours === null) reasons.push('Hourly export unavailable');
  else if (station.overdueHours) reasons.push(station.overdueHours + ' consecutive hours overdue');
  const historical = station.gaps.reduce((total, gap) => total + gap.hours, 0);
  if (historical) reasons.push(historical + ' earlier missing hours');
  if (batteryFlag(station)) reasons.push('Battery below ' + format(station.batteryLimit, 'V', 2));
  if (station.faults.some(fault => fault.increase > 0 || fault.resets)) reasons.push('Logger counter changed');
  if (station.sensors.some(sensorFlag) || station.windNoData > 0 || station.windDiagnostics > 0) reasons.push('Sensor readings need review');
  if (station.enclosure >= 80) reasons.push('High enclosure humidity');
  if (station.sources.some(source => source.unavailable)) reasons.push('Source export unavailable');
  return reasons;
}

function drawBattery(canvas, readings, through, batteryLimit, trends) {
  const values = readings.flatMap(([, low, high]) => [low, high]).filter(Number.isFinite);
  if (!values.length) return;
  canvas.hidden = false;
  const context = canvas.getContext('2d');
  const end = Date.parse(through.replace(' ', 'T') + 'Z');
  const firstHour = end - 167 * 3_600_000;
  const lower = Math.floor(Math.min(batteryLimit, ...values) * 2) / 2;
  const upper = Math.max(lower + 1, Math.ceil(Math.max(...values) * 2) / 2);
  const x = stamp => 58 + (stamp - firstHour) / (end - firstHour) * 676;
  const y = value => 184 - ((value - lower) / (upper - lower)) * 156;
  context.font = '14px system-ui';
  for (let i = 0; i <= 4; i++) {
    const value = lower + (upper - lower) * i / 4;
    const height = y(value);
    context.fillStyle = '#445b52';
    context.fillText(value.toFixed(1) + ' V', 4, height + 4);
    context.fillStyle = '#d9e4dd';
    context.fillRect(54, height, 701, 1);
  }
  context.fillStyle = '#a84821';
  context.fillRect(54, y(batteryLimit), 701, 1);
  context.fillText(format(batteryLimit, 'V', 2) + ' review threshold', 55, 244);
  context.fillStyle = '#445b52';
  context.textAlign = 'center';
  for (let stamp = Math.ceil(firstHour / 86_400_000) * 86_400_000; stamp <= end; stamp += 86_400_000) {
    context.fillText(new Date(stamp).toISOString().slice(5, 10), x(stamp), 206);
  }
  context.fillText('Dates begin at 00:00 station time', 380, 225);
  for (const [stamp, low, high] of readings) {
    if (!Number.isFinite(low) || !Number.isFinite(high)) continue;
    context.fillStyle = low < batteryLimit ? '#a84821' : '#34745c';
    context.fillRect(x(Date.parse(stamp.replace(' ', 'T') + 'Z')), y(high), 2.5, Math.max(2, y(low) - y(high)));
  }
  for (const [key, clockHour, color] of [['overnight', 3, '#174d84'], ['daytime', 13, '#773f79']]) {
    let previous;
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = 2;
    for (const trend of trends) {
      const stamp = Date.parse(trend.date + 'T00:00:00Z') + clockHour * 3_600_000;
      if (trend[key + 'Hours'] !== 6 || stamp < firstHour || stamp > end) {
        previous = undefined;
        continue;
      }
      const point = { stamp, x: x(stamp), y: y(trend[key]) };
      if (previous && point.stamp - previous.stamp === 86_400_000) {
        context.beginPath();
        context.moveTo(previous.x, previous.y);
        context.lineTo(point.x, point.y);
        context.stroke();
      }
      context.fillRect(point.x - 3, point.y - 3, 6, 6);
      previous = point;
    }
  }
}

export async function showTechnician(root) {
  let stationId = 'Aliante';
  let snapshot;

  function signIn(message) {
    root.innerHTML = `<form class="directory tech-login"><h2>Technician sign-in</h2>
      <label for="tech-passcode">Passcode</label><input id="tech-passcode" type="password" required maxlength="200">
      <button class="button primary" type="submit">Unlock dashboard</button><p role="status">${escape(message)}</p></form>`;
    const form = root.querySelector('form');
    const button = form.querySelector('button');
    const input = form.querySelector('input');
    const status = form.querySelector('[role="status"]');
    input.focus();
    form.addEventListener('submit', async event => {
      event.preventDefault();
      button.disabled = true;
      status.textContent = '';
      try {
        const response = await fetch('/api/technician/session', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ passcode: input.value }),
        });
        input.value = '';
        if (response.ok) await refresh();
        else status.textContent = (await response.json()).message;
      } catch {
        status.textContent = 'Sign-in is temporarily unavailable.';
      } finally {
        button.disabled = false;
      }
    });
  }

  async function refresh() {
    try {
      const response = await fetch('/api/technician', { cache: 'no-store' });
      if (response.status === 401) return signIn('Access is limited to station technicians.');
      if (!response.ok) throw new Error((await response.json()).message);
      snapshot = await response.json();
      render();
    } catch (error) {
      if (!snapshot) root.textContent = 'Diagnostics are unavailable. ' + error.message;
      else root.querySelector('[data-refresh-status]').textContent = 'Refresh failed. Showing the previous snapshot.';
    }
  }

  function render() {
    const station = snapshot.stations.find(item => item.id === stationId);
    const recommended = checks(station);
    root.innerHTML = `<div class="tech-toolbar"><div><h2>Network status</h2>
      <p>Hourly window ${timestamp(snapshot.from)} to ${timestamp(snapshot.through)} · Station clock UTC${snapshot.offset >= 0 ? '+' : ''}${escape(snapshot.offset)}</p>
      <p data-refresh-status role="status">Snapshot generated ${escape(new Date(snapshot.checkedAt).toLocaleString())}.</p></div>
      <button type="button" class="button primary" data-refresh>Refresh</button></div>
      ${Date.now() - Date.parse(snapshot.checkedAt) > 7_200_000 ? '<aside class="tech-shared"><strong>Snapshot is over two hours old.</strong><p>Reading ages and collection alerts reflect the time of the last sync.</p></aside>' : ''}
      ${snapshot.sharedDelays?.map(group => `<aside class="tech-shared"><strong>Similar collection delays</strong>
        <p>${group.names.map(escape).join(', ')} began missing records ${timestamp(group.from)} to ${timestamp(group.to)}. Check the shared VisualWeather collection path first.</p></aside>`).join('') ?? ''}
      <div class="tech-stations" aria-label="Select station">${snapshot.stations.map(item => {
        const [label, tone] = state(item);
        return `<button type="button" aria-pressed="${item.id === stationId}" data-station="${escape(item.id)}">
          <strong>${escape(item.name)}</strong><span class="tech-status ${tone}">${label}</span>
          <span>Last hourly record ${age(item.ageHours)}</span>
          <span>Battery ${format(item.batteryNow, 'V', 2)} · ${age(item.batteryAge)}</span>
          ${alertReasons(item).map(reason => `<small>${escape(reason)}</small>`).join('')}</button>`;
      }).join('')}</div>
      <h2 class="tech-heading">${escape(station.name)}</h2>
      <div class="tech-grid">
        <section class="directory"><h3>Collection</h3><p><strong>${station.received} of 168 hours received</strong>.</p>
          <p>Latest hourly record ${timestamp(station.latest)} · ${format(station.ageHours, 'hours old')}</p>
          ${station.delayFrom ? `<p>Overdue since ${timestamp(station.delayFrom)} · ${station.overdueHours} consecutive hours</p>` : ''}
          ${station.gaps.length ? `<details><summary>Earlier gaps followed by resumed collection</summary><ul>${station.gaps.map(gap =>
            `<li>${timestamp(gap.from)}${gap.hours > 1 ? ' to ' + timestamp(gap.to) : ''} · ${gap.hours} h</li>`).join('')}</ul></details>` : ''}
        </section>
        <section class="directory"><h3>Recommended checks</h3>
          ${recommended.length ? '<ul>' + recommended.map(item => '<li>' + escape(item) + '</li>').join('') + '</ul>' : '<p>No checks triggered by the current readings.</p>'}
        </section>
        <section class="directory"><h3>Battery voltage</h3>
          <p><strong>${format(station.batteryNow, 'V', 2)}</strong> latest · ${timestamp(station.batteryAt)}</p>
          <p>Seven-day low ${format(station.batteryLow, 'V', 2)} · high ${format(station.batteryHigh, 'V', 2)}</p>
          <canvas width="760" height="258" hidden aria-label="Hourly minimum and maximum battery voltage over seven days on the station clock"></canvas>
          <p class="muted">Each mark spans the hourly minimum and maximum. Gaps indicate unavailable readings.</p>
          <p class="tech-legend"><span>■ Overnight minimum</span> <span>■ Daytime maximum</span></p>
          <details open><summary>Overnight and daytime voltage trend</summary>
          <div class="archive-table"><table><thead><tr><th scope="col">Station date</th><th scope="col">Overnight minimum</th><th scope="col">Daytime maximum</th></tr></thead>
          <tbody>${(station.batteryTrends ?? []).map(reading => `<tr><th scope="row">${escape(reading.date)}</th><td>${format(reading.overnight, 'V', 2)} · ${reading.overnightHours}/6 h</td><td>${format(reading.daytime, 'V', 2)} · ${reading.daytimeHours}/6 h</td></tr>`).join('')}</tbody></table></div>
          <p class="muted">Station-clock windows use hour-ending records from 00:00–05:00 and 10:00–15:00.</p></details>
        </section>
        <section class="directory"><h3>Logger diagnostics</h3>
          <p>Panel ${format(station.panelTemp, '°C')} · Enclosure RH ${format(station.enclosure, '%')}</p>
          <p>Program start ${escape(station.loggerStart)} · ${escape(startupReason(station.startupCode))}</p>
          <p>Latest wind diagnostic code ${format(station.windDiagnostics, '', 0)} · Latest hourly wind no-data count ${format(station.windNoData, '', 0)}</p>
          ${station.skippedRecords.map(table => `<p>${escape(table.name)} skipped-record total ${format(table.count, '', 0)}</p>`).join('')}
          <div class="archive-table"><table><thead><tr><th scope="col">Counter</th><th scope="col">Total</th><th scope="col">Observed increase</th><th scope="col">Sample span</th></tr></thead>
          <tbody>${station.faults.map(fault => `<tr><th scope="row">${escape(fault.label)}</th><td>${format(fault.total, '', 0)}</td>
            <td>${format(fault.increase, '', 0)}${fault.resets ? ' · reset detected' : ''}</td><td>${fault.samples ? timestamp(fault.from) + (fault.samples > 1 ? ' to ' + timestamp(fault.to) : '') : '—'}</td></tr>`).join('')}</tbody></table></div>
        </section>
      </div>
      <section class="directory tech-sensors"><h3>Sensor health</h3>
        <p>Latest spot readings from Public, sampled ${timestamp(station.sources.find(source => source.label === 'Public')?.timestamp)}. Missing sensor readings are counted within received hourly records.</p>
        <div class="archive-table"><table><thead><tr><th scope="col">Sensor</th><th scope="col">Latest</th><th scope="col">Missing</th><th scope="col">Out of range</th><th scope="col">Screening</th></tr></thead>
          <tbody>${station.sensors.map(sensor => `<tr><th scope="row">${escape(sensor.label)}</th>
            <td>${format(sensor.value, sensor.unit)}</td><td>${sensor.missing}</td><td>${sensor.invalid}</td>
            <td>${flatFlag(sensor) ? 'Flat for ' + sensor.flatHours + ' h. ' : ''}${sensor.drift
              ? Number.isFinite(sensor.drift.change)
                ? (driftFlag(sensor) ? 'Possible drift · ' : 'Peer shift · ') + format(sensor.drift.change, sensor.unit === '°C' ? '°C' : 'pp')
                : 'Insufficient peer coverage'
              : '—'}${sensor.drift ? `<small>${sensor.drift.recent} recent / ${sensor.drift.baseline} baseline matched hours · ${sensor.drift.flaggedDays} days beyond threshold</small>` : ''}</td></tr>`).join('')}</tbody></table></div>
        <details><summary>Screening method and source timestamps</summary>
          <p>Peer screening compares the last 7 days with the preceding 28 days at the same station-clock hours. It uses at least two peers and flags a shift only when the threshold is exceeded in the same direction on at least three days.</p>
          <p>Review thresholds are 3 °C for air temperature, 15 percentage points for humidity and 25 points in relative solar difference. Solar screening uses hours when the median peer reading is at least 50 W/m². Four consecutive daylight hours with an identical solar reading trigger a flatline review. Temperature and humidity use 12 hours.</p>
          <p>This station’s battery review threshold is ${format(station.batteryLimit, 'V', 2)}. The collection alert starts at 6 hours. Enclosure humidity at or above 80% triggers a review.</p>
          <ul>${station.sources.map(source => `<li>${escape(source.label)} · ${source.unavailable ? 'Export unavailable' : timestamp(source.timestamp)}</li>`).join('')}</ul>
        </details>
      </section>`;
    drawBattery(root.querySelector('canvas'), station.battery, snapshot.through, station.batteryLimit, station.batteryTrends ?? []);
    root.querySelector('[data-refresh]').addEventListener('click', async event => {
      event.currentTarget.disabled = true;
      const button = event.currentTarget;
      await refresh();
      button.disabled = false;
    });
    for (const button of root.querySelectorAll('[data-station]')) {
      button.addEventListener('click', () => {
        stationId = button.dataset.station;
        render();
        root.querySelector('[aria-pressed="true"]')?.focus();
      });
    }
  }

  await refresh();
}
