# NevMet local rebuild

Run from this directory with Node.js 24 or newer. The site has no package dependencies.

```powershell
node server.mjs
```

Open http://127.0.0.1:4173/home-view. Set `NEVMET_PORT` to use another local port.

The browser app lives in `dist/`. The Node server serves the site and fetches RSS from four fixed publishers. It caches feeds in memory, combines simultaneous requests for the same feed, and uses a recently cached feed when a publisher temporarily fails.

Report names come from the Flutter project's `web/assets/WebData.xml`. The report pages and graphics are copied from the deployed web-build repository. Report image references now resolve locally. These are published reports. Replace the report assets and update the date fields in `dist/reports.js` when importing new reports. The station labeled Sunrise uses the existing Sunset report directory.

The station map uses the existing Google Maps embed. Location lookup runs in the browser and requires permission and a secure context such as HTTPS or localhost. The external map and profiles require internet access.

## Technician dashboard

Open `http://127.0.0.1:4173/technician` on the computer running VisualWeather and the local NevMet server. Set `NEVMET_TECHNICIAN_PASSCODE` in the server environment or place the passcode in a local `.technician-passcode` file beside `server.mjs`.

The dashboard reads five tables per station from `C:/Campbellsci/VisualWeather`. Set `NEVMET_EXPORT_ROOT` for another export folder. The default assumes the loggers use UTC−8 year-round. Set `NEVMET_STATION_UTC_OFFSET` to match the loggers if they use a different fixed offset. The local endpoint accepts loopback requests and requires a technician session.

The default battery review threshold is 11.8 V. To override it for individual stations, set `NEVMET_BATTERY_LIMITS` to a JSON object such as `{"Aliante":12.0,"Red_Rock":11.9}` before starting the server. Station IDs are `Aliante`, `Dragon`, `Red_Rock`, and `Sunrise`.

For Netlify, set `NEVMET_TECHNICIAN_PASSCODE`, `NEVMET_TECHNICIAN_SIGNING_KEY`, and `NEVMET_TECHNICIAN_SYNC_KEY` in the Netlify environment. Use separate random keys of at least 32 characters for signing and syncing. On the VisualWeather computer, set the matching sync key and run `node sync-technician.mjs` after exports are collected. Schedule the sync on that computer for ongoing updates. The function stores the latest derived snapshot in Netlify Blobs. The Windows exports stay on the VisualWeather computer. The dashboard labels snapshots older than two hours.

## Weekly historical archive

Run `node build-history.mjs` to rebuild the archive from `C:/Campbellsci/VisualWeather`. Pass another export directory as the first argument when needed. Run from the NevMet directory alongside the existing `aliante-reports` project, which supplies the TOA5 parser and report renderer.

The archive uses Sunday–Saturday station-clock weeks and assigns midnight records to the preceding hour. It keeps partial weeks, reports wind coverage separately, and leaves logger gaps blank. The archive is generated as static HTML and JSON under `dist/history-data/`.

To refresh Aliante ETo and crop water need, run `python import-irrigation.py --since YYYY-MM-DD` with `pypdf` installed, then run the archive build. The importer reads the VisualWeather PDFs and saves the published values in `aliante-irrigation.json`. Weeks that match a PDF use its printed totals. Other weeks sum the published daily values, which are rounded to hundredths of an inch. The archive shows partial coverage when fewer than seven daily values are available.

For a future deployment, serve the versioned static files through a CDN and run the news endpoint behind the same origin. When running multiple server instances, a shared RSS cache can prevent each instance from fetching the same feeds. This local build does not configure production hosting or automated report ingestion.
