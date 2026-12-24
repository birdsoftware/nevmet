"""Extract daily Center weather summaries from verified VisualWeather reports."""

import argparse
import json
import re
from importlib.util import module_from_spec, spec_from_file_location
from datetime import datetime
from pathlib import Path

from pypdf import PdfReader

spec = spec_from_file_location("import_irrigation", Path(__file__).with_name("import-irrigation.py"))
irrigation = module_from_spec(spec)
spec.loader.exec_module(irrigation)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    args = parser.parse_args()
    files = sorted(args.folder.rglob("Center.*.pdf"))
    if not files:
        parser.error("No Center PDFs found")
    daily = {}
    ranks = {}
    conflicts = set()
    for path in files:
        start, end, _, _ = irrigation.extract(path, "Center")
        pages = PdfReader(path).pages
        readings = {}
        for index, heading, slots in [
            (2, "Date Air Temp Min", (0, 1, 2)),
            (3, "Date Total Solar Radiation", (3,)),
            (5, "Date Rain Fall", (4,)),
            (6, "Date Wind Speed Max", (5, 6)),
            (0, "Date Batt Volt Min", (7, 8)),
            (1, "Date Enclosure RH", (9,)),
            (4, "Date RH Min", (10, 11, 12)),
            (12, "Date Dew Point Min", (13, 14)),
            (14, "Date Wind Chill Min", (15, 16)),
            (15, "Date Heat Index Min", (17, 18)),
        ]:
            text = pages[index].extract_text()
            match = re.search(r"(?m)^Report Period: (.+)$", text)
            if not match or heading not in text or "Weather Station: Center_ET107" not in text:
                raise ValueError(f"{path.name}: unexpected weather table on page {index + 1}")
            period = tuple(datetime.strptime(s, "%A, %B %d, %Y").date() for s in match[1].strip().split(" - "))
            if period != (start, end):
                raise ValueError(f"{path.name}: inconsistent weather report period")
            for date, line in re.findall(r"(?m)^(\d{1,2}/\d{1,2}/\d{4})[ \t]+([^\n]+)$", text):
                date = datetime.strptime(date, "%m/%d/%Y").date()
                fields = line.split()
                if not start <= date <= end or len(fields) != len(slots):
                    raise ValueError(f"{path.name}: unexpected weather row for {date}")
                row = readings.setdefault(date, [None] * 19)
                for slot, value in zip(slots, fields):
                    if re.fullmatch(r"-?\d+(?:\.\d+)?", value):
                        row[slot] = float(value)
        for date, values in readings.items():
            rank = (min(date - start, end - date), end)
            row = daily.setdefault(date.isoformat(), [None] * 19)
            for slot, value in enumerate(values):
                if value is None:
                    continue
                if row[slot] is not None and row[slot] != value:
                    conflicts.add((date.isoformat(), slot))
                if rank > ranks.get((date, slot), ()):
                    row[slot] = value
                    ranks[date, slot] = rank
    output = Path(__file__).with_name("center-daily-weather.json")
    output.write_text(json.dumps(daily, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(files)} PDFs, {len(daily)} dates, {len(conflicts)} differences in overlapping values")
    if conflicts:
        print("Differences by date and metric index (first 20):", sorted(conflicts)[:20])


if __name__ == "__main__":
    main()
