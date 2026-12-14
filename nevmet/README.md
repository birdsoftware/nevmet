# NevMet local rebuild

Run from this directory with Node.js 24 or newer. The site has no package dependencies.

```powershell
node server.mjs
```

Open http://127.0.0.1:4173/home-view. Set `NEVMET_PORT` to use another local port.

The browser app lives in `dist/`. The Node server serves the site and fetches RSS from four fixed publishers. It caches feeds in memory, combines simultaneous requests for the same feed, and uses a recently cached feed when a publisher temporarily fails.

Report names come from the Flutter project's `web/assets/WebData.xml`. The report pages and graphics are copied from the deployed web-build repository. Report image references now resolve locally. These are published reports. Replace the report assets and update the date fields in `dist/reports.js` when importing new reports. The station labeled Sunrise uses the existing Sunset report directory.

The station map uses the existing Google Maps embed. Location lookup runs in the browser and requires permission and a secure context such as HTTPS or localhost. The external map and profiles require internet access.

## Weekly historical archive

Run `node build-history.mjs` to rebuild the archive from `C:/Campbellsci/VisualWeather`. Pass another export directory as the first argument when needed. Run from the NevMet directory alongside the existing `aliante-reports` project, which supplies the TOA5 parser and report renderer.

The archive uses Sunday–Saturday station-clock weeks and assigns midnight records to the preceding hour. It keeps partial weeks, reports wind coverage separately, and leaves logger gaps blank. The archive is generated as static HTML and JSON under `dist/history-data/`.

To refresh Aliante ETo and crop water need, run `python import-irrigation.py --since YYYY-MM-DD` with `pypdf` installed, then run the archive build. The importer reads the VisualWeather PDFs and saves the published values in `aliante-irrigation.json`. Weeks that match a PDF use its printed totals. Other weeks sum the published daily values, which are rounded to hundredths of an inch. The archive shows partial coverage when fewer than seven daily values are available.

For a future deployment, serve the versioned static files through a CDN and run the news endpoint behind the same origin. When running multiple server instances, a shared RSS cache can prevent each instance from fetching the same feeds. This local build does not configure production hosting or automated report ingestion.
