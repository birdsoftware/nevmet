"""Extract published daily ETo and crop water need from VisualWeather PDFs."""

import argparse
import json
import re
from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path

from pypdf import PdfReader


def extract(path, station="Aliante"):
    pages = PdfReader(path).pages
    eto, crop = (pages[index].extract_text() for index in (8, 9))
    if not all(f"Weather Station: {station}_ET107" in page for page in (eto, crop)):
        raise ValueError(f"{path.name}: unexpected station")
    if "Date Daily ETo (in/day)" not in eto or "Date Crop Coefficient Crop Water Need (in/day)" not in crop:
        raise ValueError(f"{path.name}: irrigation tables not found")

    def table(text):
        daily = {}
        for date, water in re.findall(
            r"(?m)^(\d{1,2}/\d{1,2}/\d{4}) +(?:\d+(?:\.\d+)? +)?(\d+\.\d{2}) +\d+\.\d+ *$", text
        ):
            daily[datetime.strptime(date, "%m/%d/%Y").date()] = int(Decimal(water) * 100)
        total = re.search(r"(?m)^Total +(?:N/A +)?(\d+\.\d{2}) +\d+\.\d+ *$", text)
        return daily, int(Decimal(total[1]) * 100) if total else None

    eto_days, eto_total = table(eto)
    crop_days, crop_total = table(crop)
    if not eto_days and not crop_days:
        raise ValueError(f"{path.name}: no daily values extracted")
    dates = sorted(eto_days.keys() | crop_days.keys())
    periods = [re.search(r"(?m)^Report Period: (.+)$", text) for text in (pages[0].extract_text(), eto, crop)]
    if not all(periods) or len({match[1].strip() for match in periods}) != 1:
        raise ValueError(f"{path.name}: printed report periods disagree")
    start, end = (datetime.strptime(value, "%A, %B %d, %Y").date()
                  for value in periods[0][1].strip().split(" - "))
    named = re.fullmatch(r"[^.]+\.(\d{1,2}\.\d{1,2}\.\d{2})(?:\s+.*)?", path.stem)
    if not named or end != datetime.strptime(named[1], "%m.%d.%y").date():
        raise ValueError(f"{path.name}: printed period {start} to {end} does not match filename")
    if dates[0] < start or dates[-1] > end:
        raise ValueError(f"{path.name}: daily readings fall outside printed report period")
    if end - start > timedelta(days=6):
        raise ValueError(f"{path.name}: unexpected date range")
    totals = [
        total if len(days) == 7 and end - start == timedelta(days=6) else None
        for days, total in ((eto_days, eto_total), (crop_days, crop_total))
    ]
    return start, end, {date: [eto_days.get(date), crop_days.get(date)] for date in dates}, totals


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reports", nargs="*", type=Path, default=[Path("C:/Campbellsci/VisualWeather/Reports")])
    parser.add_argument("--since", default="2025-12-13", help="First daily value to import (YYYY-MM-DD)")
    parser.add_argument("--merge", action="store_true", help="Keep dates from previous imports")
    parser.add_argument("--station", choices=("Aliante", "Center"), default="Aliante")
    parser.add_argument("--partial-date", action="append", default=[], help="Published date with incomplete observations")
    args = parser.parse_args()
    output = Path(__file__).with_name(args.station.lower() + "-irrigation.json")
    daily, ranks, weekly, conflicts = {}, {}, {}, set()
    pattern = "Center.*.pdf" if args.station == "Center" else "alainte.*.pdf"
    paths = sorted({path for folder in args.reports for path in folder.rglob(pattern)})
    if not paths:
        parser.error("No station VisualWeather PDFs found")
    for path in paths:
        start, end, values, totals = extract(path, args.station)
        if start.isoformat() >= args.since and any(value is not None for value in totals):
            weekly[start.isoformat()] = totals
        for date, pair in values.items():
            key = date.isoformat()
            if key < args.since:
                continue
            for metric, value in enumerate(pair):
                if value is None:
                    continue
                day = daily.setdefault(key, [None, None])
                rank = (min(date - start, end - date), end)
                if day[metric] is not None and day[metric] != value:
                    conflicts.add((key, metric))
                if (key, metric) not in ranks or rank > ranks[key, metric]:
                    day[metric] = value
                    ranks[key, metric] = rank
    if not daily:
        parser.error("No daily values found in the requested period")
    partial_dates = set(args.partial_date)
    if args.merge and output.exists():
        previous = json.loads(output.read_text(encoding="utf-8"))
        daily = {**previous["daily"], **daily}
        weekly = {**previous["weekly"], **weekly}
        partial_dates.update(previous.get("partialDates", []))
    temporary = output.with_suffix(".tmp")
    temporary.write_text(json.dumps({"daily": daily, "weekly": weekly, "partialDates": sorted(partial_dates)}, sort_keys=True) + "\n", encoding="utf-8")
    temporary.replace(output)
    print(f"{len(paths)} PDFs, {len(daily)} dates ({min(daily)} to {max(daily)}), {len(conflicts)} conflicting metric/dates")
    if conflicts:
        print("Conflicts resolved using the report where the date is farthest from either edge, with later report end as tiebreaker.")


if __name__ == "__main__":
    main()
