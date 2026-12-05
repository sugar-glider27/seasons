# Where would you put two degrees?

A local, offline interactive climate story built with Canvas, D3 and plain JavaScript. Open **index.html** in Safari, Chrome or Firefox. No installation, account or server is needed.

## Reading the story

Scroll the opening globe through warming levels. Paint the flat map by dragging, or use the region buttons (Arctic, mid-latitude and tropical bands, Antarctic, all land, all ocean) to move a whole region by 0.5°C per click. The region buttons also work from the keyboard. The painting starts at a uniform +1.5°C. Brush strokes change the local values and the live area-weighted mean. The target is +2°C. The readout shows how far the painting is from the target. Reveal the model, drag the divider, or tap a cell to pin it. The score measures the share of Earth's area within 0.5°C of the annual ensemble mean. In Explore the Earth, scrolling turns a globe to the Arctic Ocean, the subpolar North Atlantic, the equatorial Pacific and the Sahara, then home to Western North America, which contains UC San Diego. The globe colors each region by its annual warming; the chart beside it shows the four seasons against that annual line and Earth's average. Sliders provide keyboard alternatives to dragging on the comparison map.

## Data and limits

- **CMIP6, our own extraction.** `scripts/cmip6_extract.py` reads monthly near-surface air temperature (tas, Amon) from the public Google Cloud CMIP6 catalog, following the DSC 106 lecture notebook (pandas catalog, gcsfs, xarray, Zarr). It uses 11 models, one per modelling centre so no model family counts twice, spanning climate sensitivity from INM-CM5-0 (ECS about 1.9°C) to CanESM5 (about 5.6°C): ACCESS-CM2, CanESM5, CESM2, CNRM-CM6-1, EC-Earth3, GFDL-ESM4, INM-CM5-0, IPSL-CM6A-LR, MIROC6, MPI-ESM1-2-LR and MRI-ESM2-0. Each model's monthly values are averaged onto 5° cells (native cells assigned by centre, weighted by cos latitude).
- **+2°C warming level.** As in IPCC AR6 and the Copernicus Atlas, each model contributes its first 20-year period whose global mean is +2°C above 1850–1900, under SSP2-4.5 (all 11 reach it, between 2015–2034 and 2064–2083). Comparing at a warming level rather than a year keeps high-sensitivity models from inflating the result. Annual and seasonal changes are relative to 1850–1900, each season against the same months. Models are averaged with equal weight; data/warming.js also stores the between-model standard deviation. The ensemble's global annual mean is +2.02°C.
- **Check against the Atlas.** Our annual, DJF and MAM maps match the Copernicus Interactive Climate Atlas (+2°C, 1850–1900) with pattern correlations of 0.995, 0.995 and 0.988 and RMS differences of 0.13–0.18°C.
- **Explore the Earth regions.** Each region is a lon/lat box limited to land or ocean with the models' land fraction and averaged by area. The subpolar North Atlantic is where models disagree most: 7 of 11 warm it far less than Earth, 4 warm it faster.
- **Geography.** `scripts/coast.py` builds data/coast.js from two sources. Land fractions come from CMIP6 itself: the fixed land-area fraction (sftlf) of the same 11 models, averaged onto the 5° cells the same way as temperature and then across models (29.3% of Earth is land). Coastlines for drawing come from public-domain Natural Earth 1:110m land polygons, downloaded once and cached in data/natural-earth/, since CMIP6 has no coastline outlines. The models count Antarctica's floating Ross and Ronne ice shelves as land. Land and ocean averages split coastal cells proportionally; both portions use the cell's shared temperature. The UCSD pin represents a coarse coastal model cell.
- **Brush.** The paint score compares playfully against an ensemble average, not a deterministic forecast. The brush has a radius of 20 degrees on the flat map, wraps at the date line, and stops at the top and bottom edges. Paint is laid along the stroke path, so one full pass changes the cells under its centre by about 1°C regardless of pointer speed; a tap adds a single dab. Region buttons use 30° latitude bands and shift every cell in the band equally; All land and All ocean weight coastal cells by their land fraction. Because the radius is measured in map degrees, a stroke near a pole covers less surface area and moves the global mean less. Values stay between 0 and 12°C.
- **Score.** If the painting does not average +2°C at the reveal, every cell is shifted by the same amount so it does. The score then compares the painted pattern with the model at the same global mean as the uniform guess. Undo after editing restores the unshifted painting.

## Rebuild the data

```bash
python3 -m venv .venv
.venv/bin/pip install xarray zarr gcsfs pandas numpy cftime dask
.venv/bin/python scripts/cmip6_extract.py   # temperatures -> data/warming.js
.venv/bin/python scripts/global_series.py   # yearly global mean per model -> data/series.js (opening chart)
.venv/bin/python scripts/coast.py           # land fraction + coastlines -> data/coast.js
```

The script streams each model's monthly fields from Google Cloud; on our run all 11 took about 8 minutes (30–60 seconds each). Results are cached per model in data/cmip6/, so reruns only fetch missing models; delete a model's JSON to refetch it. It writes data/warming.js. `coast.py` takes under a minute; add `--no-write` to compare with the current data/coast.js without replacing it. The website itself has no runtime Python dependencies, and `.venv/` is only needed to rerun these scripts (it is git-ignored).

Sources: [CMIP6 on Google Cloud](https://console.cloud.google.com/marketplace/details/noaa-public/cmip6) · [Copernicus Interactive Climate Atlas](https://atlas.climate.copernicus.eu/atlas) (validation) · [Team's original seasonal data](https://sugar-glider27.github.io/seasons/) · [IPCC Chapter 7](https://www.ipcc.ch/report/ar6/wg1/chapter/chapter-7/) · [Natural Earth](https://www.naturalearthdata.com/) (coastlines) · [D3](https://d3js.org/).

We acknowledge the World Climate Research Programme and the climate modelling groups listed above for producing and making available their CMIP6 output (CC BY 4.0).
