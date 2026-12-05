"""Build data/series.js: each model's global annual mean temperature change, 1850-2100.

This is the line chart in the opening. It uses the same 11 models, ensemble members and scenarios
as scripts/cmip6_extract.py (read from its per-model cache in data/cmip6/), so every line crosses
+2°C exactly where that model's +2°C window starts.

Method:
  1. For each model, open monthly near-surface air temperature (tas, Amon) for the historical run
     (1850-2014) and the model's scenario (2015-2100) from the public Google Cloud CMIP6 catalog.
  2. Global mean of each month, weighting every native grid cell by cos(latitude), its relative area.
     (This equals the area-weighted mean of the 5° boxes that cmip6_extract.py uses.)
  3. Annual mean of each full calendar year, then the change from the model's 1850-1900 mean.
  4. The ensemble mean is the equal-weight mean of the 11 models in each year.

Output: window.SERIES = {years, models: [{model, scenario, window, change}], mean, meta}.
The opening's globe takes its color from these numbers, so they are kept separate from the
+2°C maps in data/warming.js.

Usage (from the repository root, after cmip6_extract.py has filled data/cmip6/):
  .venv/bin/python scripts/global_series.py
  .venv/bin/python scripts/global_series.py --models CanESM5 --no-write   # quick test
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import gcsfs
import numpy as np
import pandas as pd
import xarray as xr

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cmip6_extract import BASE, CACHE, CATALOG, DATA, MODELS, store  # noqa: E402

YEARS = (1850, 2100)


def global_monthly(fs, path: str, years: tuple[int, int]):
    """Area-weighted global mean of every month in one Zarr store: (year, month, value)."""
    ds = xr.open_zarr(fs.get_mapper(path), consolidated=True)
    tas = ds.tas.squeeze(drop=True)
    tas = tas.sel(time=(tas.time.dt.year >= years[0]) & (tas.time.dt.year <= years[1]))
    w = np.cos(np.deg2rad(tas.lat)).clip(0)
    mean = tas.weighted(w).mean(("lat", "lon")).values.astype(np.float64)
    return tas.time.dt.year.values, tas.time.dt.month.values, mean


def process(fs, cat: pd.DataFrame, cached: dict) -> dict:
    source, member, scenario = cached["model"], cached["member"], cached["scenario"]
    t0 = time.time()
    hy, hm, hv = global_monthly(fs, store(cat, source, member, "historical"), (YEARS[0], 2014))
    sy, sm, sv = global_monthly(fs, store(cat, source, member, scenario), (2015, YEARS[1]))
    yr, values = np.r_[hy, sy], np.r_[hv, sv]
    years = np.array([y for y in np.unique(yr) if np.sum(yr == y) == 12])
    annual = np.array([values[yr == y].mean() for y in years])
    change = annual - annual[(years >= BASE[0]) & (years <= BASE[1])].mean()
    # Check against the +2°C window found by cmip6_extract.py: its 20-year mean should be >= +2°C.
    w0, w1 = cached["window"]
    window_mean = change[(years >= w0) & (years <= w1)].mean()
    print(f"  {source} {scenario}: {years[0]}-{years[-1]}, {window_mean:+.2f}°C in {w0}-{w1} "
          f"({time.time() - t0:.0f}s)")
    return {"model": source, "scenario": scenario, "window": [w0, w1],
            "years": years.tolist(), "change": np.round(change, 3).tolist()}


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--models", help="comma-separated subset of models")
    parser.add_argument("--no-write", action="store_true", help="do not write data/series.js")
    args = parser.parse_args()
    models = args.models.split(",") if args.models else list(MODELS)
    print("Reading the CMIP6 catalog ...")
    cat = pd.read_csv(CATALOG)
    cat = cat[(cat.table_id == "Amon") & (cat.variable_id == "tas") & cat.source_id.isin(models)]
    fs = gcsfs.GCSFileSystem(token="anon")
    results = []
    for source in models:
        path = CACHE / f"{source}.json"
        if not path.exists():
            print(f"  {source}: no data/cmip6/{source}.json; run cmip6_extract.py first")
            continue
        try:
            results.append(process(fs, cat, json.loads(path.read_text())))
        except Exception as error:  # keep going; report which models failed
            print(f"  {source}: FAILED ({error})")
    if args.no_write or not results:
        return
    years = list(range(YEARS[0], YEARS[1] + 1))
    table = np.full((len(results), len(years)), np.nan)
    for k, r in enumerate(results):
        for y, v in zip(r["years"], r["change"]):
            table[k, y - YEARS[0]] = v
    mean = [None if np.isnan(v) else round(float(v), 3) for v in np.mean(table, axis=0)]
    payload = {
        "years": years,
        "models": [{"model": r["model"], "scenario": r["scenario"], "window": r["window"],
                    "change": [None if np.isnan(v) else v for v in table[k].round(3).tolist()]}
                   for k, r in enumerate(results)],
        "mean": mean,
        "meta": {
            "source": "CMIP6 tas (Amon), Google Cloud public catalog; own extraction (scripts/global_series.py)",
            "method": "Global annual mean, area-weighted, change from each model's 1850-1900 mean; "
                      "historical run to 2014, then the model's scenario; ensemble mean with equal weights",
            "historical_end": 2014,
        },
    }
    (DATA / "series.js").write_text("window.SERIES = " + json.dumps(payload, separators=(",", ":")) + ";\n")
    print(f"Wrote data/series.js from {len(results)} models")


if __name__ == "__main__":
    main()
