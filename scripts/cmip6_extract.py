"""Build the story's +2°C warming fields directly from CMIP6.

Data access follows the DSC 106 lecture notebook "CMIP basic_search_and_load": read the public
Google Cloud CMIP6 catalog with pandas, then open each Zarr store anonymously with gcsfs + xarray.

Method (the IPCC AR6 global-warming-level approach, also used by the Copernicus Climate Atlas):
  1. For each model, load monthly near-surface air temperature (tas, table Amon) for the
     historical run (1850-2014) and a future scenario (2015-2100), one ensemble member.
  2. Average every month onto the story's 5° grid (72 x 36 cells). Each native cell is assigned to
     the 5° box that contains its centre and weighted by cos(latitude), which is its relative area.
  3. Global annual mean -> anomaly relative to 1850-1900. The model's +2°C period is the first
     20-year window whose mean anomaly reaches +2.0°C. SSP2-4.5 is used when the model reaches
     +2°C there before 2100; otherwise SSP5-8.5. (The regional pattern at a given warming level
     depends little on the scenario; that is why AR6 pools scenarios.)
  4. For that window, compute the change from 1850-1900 for the year and for each season
     (DJF, MAM, JJA, SON), each season compared with the same months in 1850-1900.
  5. Average the models with equal weight (one model per modelling centre).

Usage (from the repository root):
  .venv/bin/python scripts/cmip6_extract.py              # all models, then write data/warming.js
  .venv/bin/python scripts/cmip6_extract.py --models CanESM5 --no-write   # quick test
Per-model results are cached in data/cmip6/<model>.json, so a rerun skips finished models.
"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import gcsfs
import numpy as np
import pandas as pd
import xarray as xr

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
CACHE = DATA / "cmip6"
CATALOG = "https://storage.googleapis.com/cmip6/cmip6-zarr-consolidated-stores.csv"

# One model per modelling centre, so no family is counted twice (e.g. CESM2 and NorESM2 share an
# atmosphere, as do ACCESS-CM2, HadGEM3 and UKESM1). The set spans the CMIP6 range of climate
# sensitivity (ECS, °C per CO2 doubling, from Meehl et al. 2020 / Zelinka et al. 2020). Because we
# compare models at the same +2°C global warming level, "hot" high-ECS models simply reach +2°C
# earlier rather than inflating the result (Hausfather et al. 2022, Nature 605:26-29).
MODELS = {
    "ACCESS-CM2": "CSIRO-ARCCSS (Australia), UM atmosphere, ECS 4.7; in the team's first draft",
    "CanESM5": "CCCma (Canada), ECS 5.6, high sensitivity",
    "CESM2": "NCAR (USA), ECS 5.2",
    "CNRM-CM6-1": "CNRM-CERFACS (France), ECS 4.8; in the team's first draft",
    "EC-Earth3": "EC-Earth Consortium (Europe), ECS 4.3",
    "GFDL-ESM4": "NOAA-GFDL (USA), ECS 2.6, low sensitivity",
    "INM-CM5-0": "INM (Russia), ECS 1.9, lowest sensitivity",
    "IPSL-CM6A-LR": "IPSL (France), ECS 4.6",
    "MIROC6": "MIROC (Japan), ECS 2.6; in the team's first draft",
    "MPI-ESM1-2-LR": "MPI-M (Germany), ECS 3.0",
    "MRI-ESM2-0": "MRI (Japan), ECS 3.2",
}
SCENARIOS = ["ssp245", "ssp585"]
SEASONS = {"DJF": (12, 1, 2), "MAM": (3, 4, 5), "JJA": (6, 7, 8), "SON": (9, 10, 11)}
BASE = (1850, 1900)
TARGET, WINDOW = 2.0, 20
COLS, ROWS = 72, 36


def choose_member(cat: pd.DataFrame, source: str) -> str:
    """Prefer r1i1p1f1; otherwise the lowest-numbered member that has all three experiments."""
    rows = cat[(cat.source_id == source)]
    sets = rows.groupby("member_id").experiment_id.apply(set)
    ok = [m for m, e in sets.items() if {"historical", *SCENARIOS} <= e]
    if not ok:
        raise RuntimeError(f"{source}: no member with historical, ssp245 and ssp585")
    key = lambda m: (m != "r1i1p1f1", int(m[1:].split("i")[0]), m)
    return sorted(ok, key=key)[0]


def store(cat: pd.DataFrame, source: str, member: str, experiment: str) -> str:
    rows = cat[(cat.source_id == source) & (cat.member_id == member) & (cat.experiment_id == experiment)]
    rows = rows.assign(native=rows.grid_label.eq("gn")).sort_values(["native", "version"], ascending=False)
    return rows.zstore.iloc[0]


def box_mapping(lat: np.ndarray, lon: np.ndarray):
    """Index of the 5° box for every native cell, plus cos(lat) weights."""
    la, lo = np.meshgrid(lat, lon, indexing="ij")
    col = np.floor(((lo + 180) % 360) / 5).astype(int) % COLS
    row = np.clip(np.floor((90 - la) / 5).astype(int), 0, ROWS - 1)
    idx = (row * COLS + col).ravel()
    w = np.cos(np.deg2rad(la)).ravel().clip(0)
    order = np.argsort(idx, kind="stable")
    sorted_idx = idx[order]
    starts = np.flatnonzero(np.r_[True, sorted_idx[1:] != sorted_idx[:-1]])
    boxes = sorted_idx[starts]
    if len(boxes) != COLS * ROWS:
        raise RuntimeError(f"grid leaves {COLS * ROWS - len(boxes)} empty 5° boxes")
    wsum = np.add.reduceat(w[order], starts)
    return order, starts, w[order], wsum


def monthly_boxes(fs, path: str, years: tuple[int, int]) -> pd.DataFrame | tuple:
    """Return (year, month, box means [n_months, 2592], box weights) for one Zarr store."""
    ds = xr.open_zarr(fs.get_mapper(path), consolidated=True)
    tas = ds.tas.squeeze(drop=True)
    tas = tas.sel(time=(tas.time.dt.year >= years[0]) & (tas.time.dt.year <= years[1]))
    order, starts, w, wsum = box_mapping(tas.lat.values, tas.lon.values)
    yr, mo = tas.time.dt.year.values, tas.time.dt.month.values
    out = np.empty((tas.sizes["time"], COLS * ROWS), dtype=np.float64)
    for a in range(0, tas.sizes["time"], 240):
        block = tas.isel(time=slice(a, a + 240)).values.astype(np.float64)
        flat = block.reshape(block.shape[0], -1)[:, order] * w
        out[a:a + len(block)] = np.add.reduceat(flat, starts, axis=1) / wsum
    return yr, mo, out, wsum


def field(yr, mo, boxes, years, months=None) -> np.ndarray:
    keep = (yr >= years[0]) & (yr <= years[1])
    if months:
        keep &= np.isin(mo, months)
    return boxes[keep].mean(axis=0)


def process(fs, cat: pd.DataFrame, source: str) -> dict:
    member = choose_member(cat, source)
    t0 = time.time()
    hy, hm, hb, wsum = monthly_boxes(fs, store(cat, source, member, "historical"), (1850, 2014))
    gw = wsum / wsum.sum()
    for scenario in SCENARIOS:
        sy, sm, sb, _ = monthly_boxes(fs, store(cat, source, member, scenario), (2015, 2100))
        yr, mo, boxes = np.r_[hy, sy], np.r_[hm, sm], np.vstack([hb, sb])
        years = np.unique(yr)
        full = np.array([np.sum(yr == y) == 12 for y in years])
        years = years[full]
        annual = np.array([(boxes[yr == y] @ gw).mean() for y in years])
        anomaly = annual - annual[(years >= BASE[0]) & (years <= BASE[1])].mean()
        window = None
        for i in range(len(years) - WINDOW + 1):
            if years[i + WINDOW - 1] - years[i] == WINDOW - 1 and anomaly[i:i + WINDOW].mean() >= TARGET:
                window = (int(years[i]), int(years[i + WINDOW - 1]))
                break
        if window:
            break
        print(f"  {source}: no +{TARGET}°C window under {scenario}, trying the next scenario")
    if not window:
        raise RuntimeError(f"{source}: never reaches +{TARGET}°C")
    result = {"model": source, "member": member, "scenario": scenario, "window": window,
              "note": MODELS[source], "fields": {}}
    for name, months in [("annual", None), *SEASONS.items()]:
        change = field(yr, mo, boxes, window, months) - field(yr, mo, boxes, BASE, months)
        result["fields"][name] = np.round(change, 3).tolist()
    result["global_annual_change"] = round(float(np.array(result["fields"]["annual"]) @ gw), 3)
    print(f"  {source} {member} {scenario}: +2°C window {window[0]}-{window[1]}, "
          f"global {result['global_annual_change']:+.2f}°C ({time.time() - t0:.0f}s)")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--models", help="comma-separated subset of models")
    parser.add_argument("--no-write", action="store_true", help="do not rewrite data/warming.js")
    args = parser.parse_args()
    models = args.models.split(",") if args.models else list(MODELS)
    CACHE.mkdir(parents=True, exist_ok=True)
    print("Reading the CMIP6 catalog ...")
    cat = pd.read_csv(CATALOG)
    cat = cat[(cat.table_id == "Amon") & (cat.variable_id == "tas")
              & cat.experiment_id.isin(["historical", *SCENARIOS]) & cat.source_id.isin(models)]
    fs = gcsfs.GCSFileSystem(token="anon")
    results = []
    for source in models:
        path = CACHE / f"{source}.json"
        if path.exists():
            results.append(json.loads(path.read_text()))
            print(f"  {source}: cached")
            continue
        try:
            result = process(fs, cat, source)
        except Exception as error:  # keep going; report which models failed
            print(f"  {source}: FAILED ({error})")
            continue
        path.write_text(json.dumps(result))
        results.append(result)
    if args.no_write or not results:
        return
    names = ["annual", *SEASONS]
    fields = {n: np.round(np.mean([r["fields"][n] for r in results], axis=0), 3).tolist() for n in names}
    spread = {n: np.round(np.std([r["fields"][n] for r in results], axis=0), 3).tolist() for n in names}
    meta = {
        "source": "CMIP6 tas (Amon), Google Cloud public catalog; own extraction (scripts/cmip6_extract.py)",
        "method": "Change at the +2°C global warming level (first 20-year window), relative to 1850-1900; "
                  "each season relative to the same months in 1850-1900; equal-weight multi-model mean on 5° cells",
        "models": [{k: r[k] for k in ("model", "member", "scenario", "window", "global_annual_change", "note")}
                   for r in results],
    }
    payload = {"fields": fields, "spread": spread, "meta": meta}
    (DATA / "warming.js").write_text("window.CLIMATE = " + json.dumps(payload, separators=(",", ":")) + ";\n")
    print(f"Wrote data/warming.js from {len(results)} models")


if __name__ == "__main__":
    main()
