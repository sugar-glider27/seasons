"""Build data/impact.csv: the country indicators for the "Same warming. Different consequences." cards.

Downloaded once and saved, so the page makes no live requests (faster, works offline, numbers fixed).

Columns (one row per country, ISO3 code):
  heat_days        Hot days: days per year with a maximum temperature above 30°C, averaged over
                   2015-2024. Source: World Bank Climate Change Knowledge Portal (CCKP), ERA5
                   reanalysis at 0.25°, country average (by area, not population), variable hd30.
                   (The heat-index variable hi35 was tried first, but it is near 0 for most countries.)
  health, health_year  UHC service coverage index (0-100), latest year. World Bank, SH_UHC_SCI.
  water, water_year    % of people using safely managed drinking water, latest year. World Bank,
                       SH.H2O.SMDW.ZS.
The ND-GAIN readiness index stays in data/readiness.csv.

Usage (from the repository root; only the Python standard library is needed):
  python3 scripts/impact_data.py
"""
from __future__ import annotations

import csv
import json
import urllib.request
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"
HEAT_YEARS = range(2015, 2025)  # the last 10 years available: 2015-2024
HEAT_URL = ("https://cckpapi.worldbank.org/cckp/v1/"
            "era5-x0.25_timeseries_hd30_timeseries_annual_1950-2024_mean_historical_era5_x0.25_mean/"
            "{codes}?_format=json")
WB_URL = "https://api.worldbank.org/v2/country/all/indicator/{code}?format=json&mrnev=1&per_page=1000"
WB = {"health": "SH_UHC_SCI", "water": "SH.H2O.SMDW.ZS"}


def get_json(url: str):
    request = urllib.request.Request(url, headers={"User-Agent": "dsc106-climate-story data script"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.load(response)


def heat_days(countries: list[str]) -> dict[str, float]:
    """10-year mean of the yearly hd30 count for each country.
    Asked for 25 countries at a time: the whole 1950-2024 series for all countries at once times out."""
    out = {}
    for k in range(0, len(countries), 25):
        data = get_json(HEAT_URL.format(codes=",".join(countries[k:k + 25])))["data"]
        for iso3, series in (data or {}).items():
            values = [series.get(f"{year}-07") for year in HEAT_YEARS]
            values = [v for v in values if v is not None]
            if len(values) == len(HEAT_YEARS):
                out[iso3] = round(sum(values) / len(values), 1)
        print(f"  heat days: {min(k + 25, len(countries))}/{len(countries)} countries")
    return out


def world_bank(code: str) -> dict[str, tuple[float, str]]:
    """Most recent non-empty value of one World Bank indicator for every country: (value, year)."""
    meta, rows = get_json(WB_URL.format(code=code))
    if meta["pages"] > 1:
        raise RuntimeError(f"{code}: more than one page of results")
    return {r["countryiso3code"]: (round(r["value"], 1), r["date"])
            for r in rows if r["countryiso3code"] and r["value"] is not None}


def main():
    # Countries come from the ND-GAIN file, which the page already uses for its country list.
    with open(DATA / "readiness.csv", newline="") as f:
        countries = [row["ISO3"].strip() for row in csv.DictReader(f)]
    heat = heat_days(countries)
    wb = {name: world_bank(code) for name, code in WB.items()}
    with open(DATA / "impact.csv", "w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["ISO3", "heat_days", "health", "health_year", "water", "water_year"])
        for iso3 in countries:
            row = [iso3, heat.get(iso3, "")]
            for name in WB:
                value, year = wb[name].get(iso3, ("", ""))
                row += [value, year]
            writer.writerow(row)
    missing = {name: sum(iso3 not in table for iso3 in countries) for name, table in [("heat", heat), *wb.items()]}
    print(f"Wrote data/impact.csv for {len(countries)} countries; missing values: {missing}")


if __name__ == "__main__":
    main()
