# PyroWatch

[![CI](https://github.com/tahaenasraoui-debug/pyrowatch-core/actions/workflows/ci.yml/badge.svg)](https://github.com/tahaenasraoui-debug/pyrowatch-core/actions/workflows/ci.yml)

**[Open the live demo](https://tahaenasraoui-debug.github.io/pyrowatch-core/)**

A digital fire lookout. Replay the 2021 Dixie Fire day by day from satellite detections, or see which
US wildfires are open now. Everything on the map is real data, and it runs in the browser with no
backend and no API key.

![The Dixie Fire on 5 August 2021](docs/assets/desktop.jpg)

## Why I made this

I fell down a rabbit hole about fire lookouts: remote Forest Service towers, the Osborne Firefinder,
and how spotters fix a smoke column by crossing bearings from two peaks. That led to papers on
satellite heat detection and on how fuel, wind and slope turn a small ignition into a very large fire.

## What you see

- **Solid marks are observations.** Orange-red squares are satellite heat detections. Circles are named US
  wildfires, filled when a satellite saw heat there in the last 24 hours.
- **Dashed lines are model estimates**: red for fire spread, black for smoke drift. They appear when you open
  "Model estimate".
- **Green is forest**: at least 30% tree cover in 2000, so the replay shows what stood before the fire.
- **Missing data stays missing.** If a source did not report something, the app says so.

Outside the US only unnamed heat detections are shown. They include gas flares and volcanoes.

## The Firefinder

![Two sightlines crossing on the Dixie Fire](docs/assets/firefinder.jpg)

Lookouts used the Osborne Firefinder to take a bearing on smoke. Two bearings from two peaks give a position.
Here you turn the sight at one of six real lookouts around the Dixie Fire, and the app shows where the lines
cross, how far that is from the hottest satellite detection, and how much a half-degree error would matter.

It opens on Mount Harkness, a 1930s lookout in Lassen Volcanic National Park that
[burned down in the fire](https://www.nps.gov/places/mount-harkness-fire-lookout.htm). The satellite data shows
heat there from 5 August 2021.

## Data

| What | Source |
| :--- | :--- |
| Heat detections | [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/) (VIIRS) |
| US incidents and perimeters | National Interagency Fire Center (WFIGS) |
| Fuel and slope | [LANDFIRE](https://landfire.gov/) |
| Weather | [Open-Meteo](https://open-meteo.com/) |
| Terrain | [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) (Mapzen, USGS and others) |
| Forest | Hansen/UMD/Google/USGS/NASA, through [Global Forest Watch](https://www.globalforestwatch.org/) |
| Coastlines, borders, lakes | [Natural Earth](https://www.naturalearthdata.com/) |
| Towns | [GeoNames](https://www.geonames.org/) |
| Lookout positions | [firelookout.org](https://firelookout.org/lookouts/us/ca/ca-st/), checked against the terrain |

`refresh-data.yml` runs every 3 hours and publishes `live.json` to the `data` branch. The app reads that
file and shows its age. If it is unavailable, the app uses the older copy in `public/data`.
Live fires are those with at least 10 acres that are not fully contained or declared out.

The Dixie replay is `public/data/dixie.json`, built once by `scripts/build-dixie.mjs`. Detections from the
neighbouring Sugar Fire are removed.

## The map

There is no map library. The browser reads elevation tiles and draws the shading and contour lines itself.
Zoomed in, lakes come from the same tiles: a water surface is stored as one exact height, so a large level
area is a lake. Coastlines and borders are in `public/data/basemap.json`, built by `scripts/build-basemap.mjs`.

## The fire model

Spread and flame length use Rothermel (1972) with Albini's 1976 revisions and Anderson's 13 fuel models.
Fire shape follows Anderson (1983), fuel moisture Simard (1968), and smoke output Wooster et al. (2005)
with emission factors from Akagi et al. (2011).

Tests compare all 13 fuel models with the spread rates printed in Anderson (1982). Eleven agree within
12%. Model 5 (low brush) comes out 19% slow and model 7 (southern rough) 30% fast; I have not found why.

It describes fire on the ground in steady wind blowing upslope. It cannot predict crown fire or spotting,
so it reads far too low on Dixie's biggest days. **Do not use it for safety decisions.**

## Keys

`j` / `k` step through days or fires, `space` plays the replay, `/` searches, and `:` starts a command.
`:help` lists the commands. In the Firefinder, the arrow keys turn the sight by a tenth of a degree, or by five
degrees with `shift`.

## Run it

Needs Node.js 20.19 or newer.

```bash
git clone https://github.com/tahaenasraoui-debug/pyrowatch-core.git
cd pyrowatch-core
npm install
npm run dev
```

Before sending a change, run the checks:

```bash
npm run lint && npm test && npm run build
```

The data scripts need Node.js 22: `node scripts/fetch-live.mjs` refreshes the shipped copy of the live data.

## Contributing

Bug reports and focused pull requests are welcome. Please open an issue before a larger change.

## License

[MIT](LICENSE)
