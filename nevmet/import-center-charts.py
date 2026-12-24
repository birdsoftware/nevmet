"""Preserve Center chart images and date-specific metrics from local station PDFs."""

import argparse
import json
import re
from contextlib import closing
from datetime import datetime
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

import pypdfium2 as pdfium

spec = spec_from_file_location("irrigation", Path(__file__).with_name("import-irrigation.py"))
irrigation = module_from_spec(spec)
spec.loader.exec_module(irrigation)

CHARTS = (
    "Battery Voltage", "Enclosure RH", "Air Temperature", "Solar Radiation",
    "Relative Humidity", "Rainfall", "Wind Speed", "Wind Rose",
    "Evapotranspiration", "Crop water need", None, None, "Dew Point", None,
    "Wind Chill", "Heat Index",
)
DATE = r"\d{1,2}/\d{1,2}/\d{4}"


def date_key(text):
    return datetime.strptime(text, "%m/%d/%Y").date().isoformat()


def chart_image(page, wind_rose):
    width, height = page.get_size()
    if wind_rose:
        bounds = (66, 173, 546, 655)
    else:
        frames = [
            bounds for item in page.get_objects() if item.type == 2
            for bounds in [item.get_bounds()]
            if 83 < bounds[0] < 93 and 520 < bounds[2] < 532
            and bounds[3] - bounds[1] > 100
        ]
        if not frames:
            raise ValueError("Chart frame not found")
        bounds = (83, frames[0][1] - 44, 530, 656)
    left, bottom, right, top = bounds
    bitmap = page.render(scale=2, crop=(left, bottom, width - right, height - top))
    try:
        return bitmap.to_pil().copy()
    finally:
        bitmap.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--output", type=Path, default=Path(__file__).with_name("dist") / "history-data" / "center-charts")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    periods, chill = [], {}
    paths = sorted(args.folder.rglob("Center.*.pdf"))
    if not paths:
        parser.error("No Center PDFs found")
    for path in paths:
        start, end, _, _ = irrigation.extract(path, "Center")
        folder = args.output / end.isoformat()
        if any(period["to"] == folder.name for period in periods):
            raise ValueError(f"Duplicate Center period ending {end}")
        folder.mkdir(exist_ok=True)
        period = {"from": start.isoformat(), "to": end.isoformat(), "charts": {}, "gdd": []}
        with pdfium.PdfDocument(path) as document:
            if len(document) != len(CHARTS):
                raise ValueError(f"Unexpected page count in {path}")
            for index, label in enumerate(CHARTS):
                with closing(document[index]) as page:
                    if label:
                        filename = f"{index + 1}.webp"
                        chart_image(page, index == 7).save(folder / filename, quality=85, method=2)
                        period["charts"][label] = filename
                        continue
                    with closing(page.get_textpage()) as text_page:
                        content = text_page.get_text_range().replace("\r\n", "\n")
                    if index in (10, 11):
                        value = re.search(rf"(?m)^({DATE})\s+-\s+({DATE})[ \t]+([\d.]+)[ \t]+([\d.]+)[ \t]+([\d.]+)\s*$", content)
                        if value and (date_key(value[1]), date_key(value[2])) == (period["from"], period["to"]):
                            period["gdd"].append([float(field) for field in value.groups()[2:]])
                    else:
                        base = None
                        for date, cells in re.findall(rf"(?m)^({DATE})[ \t]+([^\n]+)$", content):
                            tokens = cells.split()
                            if len(tokens) == 2:
                                base = float(tokens[0])
                            key = date_key(date)
                            if base == 32 and tokens[-1].isdigit() and period["from"] <= key <= period["to"]:
                                count = int(tokens[-1])
                                if key in chill and chill[key] != count:
                                    raise ValueError(f"Conflicting chill hours for {key}")
                                chill[key] = count
        periods.append(period)
    periods.sort(key=lambda period: period["from"])
    (args.output / "index.json").write_text(json.dumps({"periods": periods, "chill": chill}, separators=(",", ":")), encoding="utf-8")
    print(f"{len(periods)} periods, {sum(len(p['charts']) for p in periods)} charts, {len(chill)} days of chill hours")


if __name__ == "__main__":
    main()
