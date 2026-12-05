"""Build data/coast.js: coastline shapes for drawing and the land fraction of each 5° cell.

Two sources, because CMIP6 has land fractions but no coastline outlines:
  * Land fraction: CMIP6 variable sftlf ("percentage of the grid cell occupied by land", table fx)
    for the same 11 models as scripts/cmip6_extract.py, read from the public Google Cloud CMIP6
    catalog with gcsfs + xarray (as in the DSC 106 lecture notebook). Each model's grid is averaged
    onto the story's 5° cells with the same cos(latitude) box mapping as the temperature data, then
    the models are averaged with equal weight. "Land" therefore means land as the models see it.
  * Coastlines: Natural Earth 1:110m land polygons (public domain), downloaded once from the
    official Natural Earth GitHub repository and cached in data/natural-earth/.

Output keeps the format app.js expects: window.WORLD = {land: MultiPolygon, fraction: [2592 values]}.

Usage (from the repository root):
  .venv/bin/python scripts/coast.py --no-write   # build and compare with the current data/coast.js
  .venv/bin/python scripts/coast.py              # build and replace data/coast.js
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
from pathlib import Path

import gcsfs
import numpy as np
import pandas as pd
import xarray as xr

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cmip6_extract import CATALOG, COLS, MODELS, ROWS, box_mapping  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
NE_URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_land.geojson"
NE_FILE = DATA / "natural-earth" / "ne_110m_land.geojson"
# Prefer the store most likely to carry the standard fixed land mask.
EXPERIMENT_ORDER = ["historical", "piControl", "amip", "ssp245"]


def land_fraction(fs, cat: pd.DataFrame, source: str) -> np.ndarray:
    rows = cat[cat.source_id == source].copy()
    rows["rank"] = rows.experiment_id.map({e: i for i, e in enumerate(EXPERIMENT_ORDER)}).fillna(99)
    rows["native"] = rows.grid_label.eq("gn")
    row = rows.sort_values(["rank", "native", "version"], ascending=[True, False, False]).iloc[0]
    ds = xr.open_zarr(fs.get_mapper(row.zstore), consolidated=True)
    sftlf = ds.sftlf.squeeze(drop=True).values.astype(np.float64)
    if np.nanmax(sftlf) > 1.5:  # stored as percent
        sftlf = sftlf / 100
    sftlf = np.nan_to_num(sftlf, nan=0.0).clip(0, 1)
    order, starts, w, wsum = box_mapping(ds.lat.values, ds.lon.values)
    boxes = np.add.reduceat(sftlf.ravel()[order] * w, starts) / wsum
    print(f"  {source}: {row.experiment_id} {row.member_id}, land {float((boxes * wsum).sum() / wsum.sum()):.1%}")
    return boxes


def ring_area(ring) -> float:
    return sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1])) / 2


def coastlines() -> dict:
    if not NE_FILE.exists():
        NE_FILE.parent.mkdir(parents=True, exist_ok=True)
        print(f"Downloading {NE_URL}")
        urllib.request.urlretrieve(NE_URL, NE_FILE)
    polygons = []
    for feature in json.loads(NE_FILE.read_text())["features"]:
        geom = feature["geometry"]
        for poly in ([geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]):
            rings = []
            for k, ring in enumerate(poly):
                ring = [[round(x, 2), round(y, 2)] for x, y in ring]
                # D3 treats geometry as spherical: outer rings must run clockwise, holes anticlockwise.
                if (ring_area(ring) > 0) == (k == 0):
                    ring = ring[::-1]
                rings.append(ring)
            polygons.append(rings)
    return {"type": "MultiPolygon", "coordinates": polygons}


def read_current() -> dict | None:
    path = DATA / "coast.js"
    if not path.exists():
        return None
    return json.loads(re.search(r"window\.WORLD\s*=\s*(\{.*\})\s*;?\s*$", path.read_text(), re.S).group(1))


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--no-write", action="store_true", help="compare only; do not replace data/coast.js")
    args = parser.parse_args()

    print("Reading the CMIP6 catalog ...")
    cat = pd.read_csv(CATALOG)
    cat = cat[(cat.variable_id == "sftlf") & (cat.table_id == "fx") & cat.source_id.isin(list(MODELS))]
    fs = gcsfs.GCSFileSystem(token="anon")
    fractions = []
    for source in MODELS:
        try:
            fractions.append(land_fraction(fs, cat, source))
        except Exception as error:
            print(f"  {source}: FAILED ({error})")
    if not fractions:
        raise SystemExit("no land fractions could be read")
    fraction = np.round(np.mean(fractions, axis=0), 3)
    land = coastlines()

    lat = np.repeat(87.5 - 5 * np.arange(ROWS), COLS)
    w = np.cos(np.deg2rad(lat))
    share = lambda f: float((np.asarray(f) * w).sum() / w.sum())
    print(f"\nNew: {len(fractions)} models, land share {share(fraction):.1%}; "
          f"{len(land['coordinates'])} polygons, {sum(len(r) for p in land['coordinates'] for r in p)} points")
    current = read_current()
    if current:
        old = np.array(current["fraction"])
        diff = fraction - old
        print(f"Old: land share {share(old):.1%}; {len(current['land']['coordinates'])} polygons")
        print(f"Land fraction change: mean |diff| {np.abs(diff).mean():.3f}, largest {np.abs(diff).max():.2f}, "
              f"cells changed by >0.25: {(np.abs(diff) > 0.25).sum()} of {COLS * ROWS}")

    if args.no_write:
        return
    payload = {"land": land, "fraction": fraction.tolist()}
    (DATA / "coast.js").write_text("window.WORLD = " + json.dumps(payload, separators=(",", ":")) + ";\n")
    print("Wrote data/coast.js")


if __name__ == "__main__":
    main()
