"""Extract published daily ETo and crop water need from Aliante VisualWeather PDFs."""

import argparse
import json
import re
from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path

from pypdf import PdfReader


def extract(path):
    pages = PdfReader(path).pages
    eto, crop = (pages[index].extract_text() for index in (8, 9))
    if not all("Weather Station: Aliante_ET107" in page for page in (eto, crop)):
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
    start, end = dates[0], dates[-1]
    if end - start > timedelta(days=6):
        raise ValueError(f"{path.name}: unexpected date range")
    totals = [
        total if len(days) == 7 and end - start == timedelta(days=6) else None
        for days, total in ((eto_days, eto_total), (crop_days, crop_total))
    ]
    return start, end, {date: [eto_days.get(date), crop_days.get(date)] for date in dates}, totals


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reports", nargs="?", type=Path, default=Path("C:/Campbellsci/VisualWeather/Reports"))
    parser.add_argument("--since", default="2025-12-13", help="First daily value to import (YYYY-MM-DD)")
    parser.add_argument("--merge", action="store_true", help="Keep dates from previous imports")
    args = parser.parse_args()
    output = Path(__file__).with_name("aliante-irrigation.json")
    daily, ranks, weekly, conflicts = {}, {}, {}, set()
    paths = sorted(args.reports.glob("alainte.*.pdf"))
    if not paths:
        parser.error("No Aliante VisualWeather PDFs found")
    for path in paths:
        start, end, values, totals = extract(path)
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
    if args.merge and output.exists():
        previous = json.loads(output.read_text(encoding="utf-8"))
        daily = {**previous["daily"], **daily}
        weekly = {**previous["weekly"], **weekly}
    temporary = output.with_suffix(".tmp")
    temporary.write_text(json.dumps({"daily": daily, "weekly": weekly}, sort_keys=True) + "\n", encoding="utf-8")
    temporary.replace(output)
    print(f"{len(paths)} PDFs, {len(daily)} dates ({min(daily)} to {max(daily)}), {len(conflicts)} conflicting metric/dates")
    if conflicts:
        print("Conflicts resolved using the report where the date is farthest from either edge, with later report end as tiebreaker.")


if __name__ == "__main__":
    main()
