# PyroWatch-Core

[![CI](https://github.com/tahaenasraoui-debug/pyrowatch-core/actions/workflows/ci.yml/badge.svg)](https://github.com/tahaenasraoui-debug/pyrowatch-core/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A client-side geospatial wildfire telemetry tracker, atmospheric smoke dispersion simulator, and orbital hotspot analyzer built with a Neovim TUI aesthetic.

The UI and 60fps Canvas GIS renderer live in `src/PyroWatchCore.tsx`, backed by pure, unit-tested physics, geodesy, NASA FIRMS parser, Web Audio, theme, and dataset modules under `src/lib/` (including 53 synthetic global wildfire incidents).

PyroWatch-Core pairs a 60fps HTML5 Canvas GIS projection engine with physical fire modeling. It implements the Rothermel (1972) surface fire spread model, Byram's fireline intensity, Wooster's Fire Radiative Energy (FRE) integration, and a 2D Gaussian smoke plume dispersion model across NASA FIRMS (VIIRS and MODIS) satellite detection schemas.

## Preview

![PyroWatch-Core Demo](docs/assets/demo.gif)

| Desktop (1440×900) | Mobile (390×844) |
| :---: | :---: |
| ![Desktop](docs/assets/desktop.png) | ![Mobile](docs/assets/mobile.png) |

## Why I Made This

This project started after I fell down a rabbit hole and developed a sudden interest in fire lookouts, backcountry fire spotting, and the physics of wildfire behavior across different terrains.

What began with reading about remote USFS lookout towers, Osborne Firefinders, and how spotters track azimuth bearings on smoke columns eventually turned into reading papers on orbital thermal anomalies (NASA FIRMS), fuel moisture extinction, and how wind and topography turn a small brush ignition into a complex megafire.

At the same time, I wanted an interface that matched the speed, keyboard workflow, and color palettes of custom Neovim setups (`tokyonight`, `catppuccin`, `gruvbox`, `kanagawa`, `rose-pine`). Instead of building another standard web dashboard, I built a digital fire lookout terminal structured like a Neovim environment, complete with `bufferline` tabs, a `telescope` fuzzy finder, `lualine` status bars, and an interactive `:command` prompt.

## Core Architecture

### 1. Wildfire & Atmospheric Physics Engine

* **Rothermel Surface Fire Spread Model:** Computes real-time Rate of Spread ($R$ in $\text{m/min}$ and $\text{km/h}$), Reaction Intensity ($I_R$), dimensionless wind multiplier ($\phi_W$), and topographic slope factor ($\phi_S$) across six fuel bed models (`Chaparral`, `Boreal Forest`, `Mediterranean Scrub`, `Eucalyptus Bush`, `Savanna Grassland`, `Tropical Rainforest`).
* **Byram's Fireline Intensity & Elliptical Growth:** Derives active flame length ($L_f$) and models forward elliptical burn area expansion ($\text{ha}$) over a 24-hour simulation horizon.
* **2D Gaussian Smoke Plume Model:** Evaluates downwind particulate matter ($\text{PM}_{2.5}$ in $\mu\text{g/m}^3$) along the wind vector using Pasquill-Gifford stability dispersion coefficients ($\sigma_y, \sigma_z$):

$$
C(x, y) = \frac{Q}{2\pi u \sigma_y \sigma_z} \exp\left(-\frac{y^2}{2\sigma_y^2}\right)
$$

* **Fire Radiative Energy (FRE) Integration:** Time-integrates orbital Fire Radiative Power ($\text{MW}$) into Gigajoules ($\text{GJ}$) and Terajoules ($\text{TJ}$), estimating dry biomass combustion rates ($\text{kg/s}$) using Wooster's radiative coefficient ($0.368\text{ kg/MJ}$).

### 2. 60FPS GIS Cartography Viewport

* **Dynamic FRP Pulse Rings:** Orbital anomaly markers whose pulse frequency and radius scale with radiated megawatts.
* **Directional Plume Vector Cones:** Renders 6-hour, 12-hour, and 24-hour downwind smoke drift corridors on the map canvas.
* **Hotspot Cluster Tessellation:** Groups proximate thermal anomalies within $15\text{ km}$ into buffered convex hull polygons using a Monotone Chain spatial hull algorithm.
* **Theater Presets:** Camera views for Global Command, California / Sierra Nevada, Mediterranean Basin, Canadian Boreal, SE Australia Bush, Amazonia, and Central African Savanna.

### 3. Neovim TUI & Keyboard Workflow

* **Colorschemes:** Live-switch between `tokyonight-storm`, `catppuccin-mocha`, `gruvbox-material`, `kanagawa-wave`, and `rose-pine`, updating both the UI split borders and the GIS vector canvas.
* **Buffers & Horizontal Splits:** Keep the interactive GIS map open while inspecting:
  * `1: [gis] viewport.gis` — Interactive 60fps canvas with lookout towers and hotspot perimeters.
  * `2: [csv] firms_nrt.csv` — Tabular NASA FIRMS telemetry buffer.
  * `3: [rust] rothermel_plume.rs` — Rust struct evaluation preview of the active Rothermel spread.
  * `4: [lookout] firefinder.rs` — Osborne Firefinder station with interactive brass azimuth ring, alidade sightline needle, and dual-bearing cross-triangulation solver.
  * `5: [docs] help_docs.txt` — Neovim operator cheat sheet and mathematical derivations.
* **Telescope Fuzzy Finder:** Press `/` or `Ctrl+K` to filter 53 built-in (plus ingested/ignited) global thermal anomalies by name, fuel type, satellite sensor, or region with a live physics preview pane.
* **NASA FIRMS NRT Ingestion & Export:** Paste raw NASA FIRMS CSV or GeoJSON payloads via `:Ingest` and export simulated perimeter and dispersion calculations back to `.csv` or `.geojson`.
* **Procedural Web Audio Telemetry:** Zero external audio assets. Emulates real-time VHF radio receiver hiss, squelch clicks on buffer switching, and low-frequency thermal combustion rumble scaled to the selected incident's radiated megawatts (FRP).
* **Tactical Suppression & Rothermel Sandbox:** Real-time right drawer sliders for wind speed, dead fuel moisture, and slope. Deploy tactical VLAT DC-10 Phos-Chek retardant drops, cut bulldozer mineral lines, or ignite spot fires on the canvas.

## Keybindings & Ex-Commands

| Key / Command | Action |
| :--- | :--- |
| `j` / `k` | Cycle next / previous wildfire anomaly in the buffer |
| `/` or `Ctrl+K` | Open Telescope fuzzy finder modal with physics preview |
| `Space` | Toggle forward dispersion simulation playback (`1x` / `5x`) |
| `:` | Focus the bottom Ex-command line |
| `:b1` to `:b5` | Switch active buffer (`cartography`, `csv`, `rust`, `firefinder`, `help`) |
| `:audio on` / `:audio off` | Toggle procedural VHF radio & thermal rumble sound engine |
| `:ignite` | Enter spot-fire placement mode (click anywhere on map canvas to ignite) |
| `:vlat` / `:dozer` | Deploy VLAT Phos-Chek drop or cut bulldozer mineral containment line |
| `:colorscheme <name>` | Switch theme (`tokyonight`, `catppuccin`, `gruvbox`, `kanagawa`, `rose-pine`) |
| `:sim play` / `:sim pause` | Start or pause the 24-hour forward spread and smoke plume clock |
| `:w csv` / `:w geojson` | Export active filtered and simulated telemetry to disk |
| `:e!` or `:reset` | Reset dataset and simulation clock to initial epoch |

## Installation

Requires Node.js 20.19 or newer.

```bash
git clone https://github.com/tahaenasraoui-debug/pyrowatch-core.git
cd pyrowatch-core
npm install
npm run dev
```

Open the `localhost` URL that Vite prints (usually `http://localhost:5173`).

### Verification & production build

```bash
npm run lint      # oxlint static analysis
npm test          # Vitest unit test suite
npm run build     # tsc -b && vite build -> dist/
npm run preview   # serves the built app locally
```

`dist/` is plain static files, so it can be hosted anywhere (GitHub Pages, Netlify, Vercel, Cloudflare Pages). For GitHub Pages under a repo path, set `base: '/pyrowatch-core/'` in `vite.config.ts` before building.

## Repository Structure

```text
pyrowatch-core/
├── .github/workflows/ci.yml
├── assets/
│   └── screenshot.png
├── public/
├── src/
│   ├── lib/
│   │   ├── audio.ts          # Procedural Web Audio VHF radio & thermal rumble engine
│   │   ├── constants.ts      # Neovim themes, theater presets, lookout towers, vector coastlines
│   │   ├── firmsParser.ts    # NASA FIRMS CSV/GeoJSON ingestion & export serializers
│   │   ├── geodesy.ts        # Haversine, spherical triangulation, hemisphere formatting, convex hull
│   │   ├── incidents.ts      # 53 synthetic global NASA FIRMS wildfire incidents
│   │   ├── physics.ts        # Rothermel spread, Byram intensity, FRE, 2D Gaussian plume, clustering
│   │   ├── types.ts          # Core domain TypeScript interfaces
│   │   └── __tests__/        # Vitest unit test suites
│   ├── PyroWatchCore.tsx     # Neovim TUI workspace & 60fps HTML5 Canvas GIS renderer
│   ├── main.tsx              # Vite entry point
│   └── index.css             # Tailwind import
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── README.md
└── LICENSE
```

Stack: React, TypeScript, Vite, Vitest, Tailwind CSS v4, `lucide-react`. There is no backend and no API key. Everything runs in the browser.

## References & Data Attribution

* **Rothermel, R. C. (1972).** *A mathematical model for predicting fire spread in wildland fuels.* USDA Forest Service Research Paper INT-115.
* **Anderson, H. E. (1983).** *Predicting wind-driven wild land fire size and shape.* USDA Forest Service Research Paper INT-305.
* **Wooster, M. J., Roberts, G., Perry, G. L. W., & Kaufman, Y. J. (2005).** *Retrieval of biomass combustion rates and totals from fire radiative power observations: FRP derivation and calibration relationships between biomass consumption and fire radiative energy release.* Journal of Geophysical Research: Atmospheres.
* **NASA FIRMS:** Fire Information for Resource Management System (VIIRS S-NPP / NOAA-20 and MODIS Terra / Aqua NRT schemas).

## Contributing

Contributions, bug reports, and feature suggestions are welcome. For larger changes or new features, please open an issue first to discuss the approach before writing code.

1. Fork the repository and create a branch from `main` (e.g., `git checkout -b fix/short-description` or `feat/short-description`).
2. Keep pull requests focused on a single change and follow the existing code style.
3. Run the local checks before opening a PR:

   ```bash
   npm run lint
   npx tsc -b --noEmit
   npm test
   npm run build
   ```

4. Open a Pull Request describing what changed and why (include a screenshot or GIF for UI/canvas changes, and link any related issue).

When reporting bugs, please include steps to reproduce, expected vs. actual behavior, and your environment details (OS and browser/Node.js version).

## License

MIT
