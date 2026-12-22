import type { Fire, Overrides } from './types';

/**
 * Surface fire spread: Rothermel (1972) as revised by Albini (1976), using the 13 fuel models
 * of Anderson (1982). Computed in the papers' US customary units and converted at the edges.
 *
 * It describes fire in surface fuels only. Crown fire and spotting, which drove the largest runs
 * of the Dixie Fire, spread faster than this predicts.
 */

interface FuelModel {
  name: string;
  load: [number, number, number, number]; // tons/acre: 1 h, 10 h, 100 h, live
  sav1h: number; // surface-area-to-volume ratio, 1/ft
  savLive: number;
  depthFt: number;
  extinctionPct: number;
  pm25: number; // g PM2.5 per kg burned, Akagi et al. (2011)
  sheltered: boolean; // under a tree canopy
}

const GRASS = 7.17;
const SHRUB = 11.9;
const TIMBER = 12.7;

const fuel = (
  name: string,
  load: FuelModel['load'],
  sav1h: number,
  savLive: number,
  depthFt: number,
  extinctionPct: number,
  pm25: number,
  sheltered = false
): FuelModel => ({ name, load, sav1h, savLive, depthFt, extinctionPct, pm25, sheltered });

export const FUEL_MODELS: Record<number, FuelModel> = {
  1: fuel('Short grass', [0.74, 0, 0, 0], 3500, 0, 1, 12, GRASS),
  2: fuel('Grass under open timber', [2, 1, 0.5, 0.5], 3000, 1500, 1, 15, GRASS),
  3: fuel('Tall grass', [3.01, 0, 0, 0], 1500, 0, 2.5, 25, GRASS),
  4: fuel('Chaparral', [5.01, 4.01, 2, 5.01], 2000, 1500, 6, 20, SHRUB),
  5: fuel('Low brush', [1, 0.5, 0, 2], 2000, 1500, 2, 20, SHRUB),
  6: fuel('Dormant brush', [1.5, 2.5, 2, 0], 1750, 0, 2.5, 25, SHRUB),
  7: fuel('Southern rough', [1.13, 1.87, 1.5, 0.37], 1750, 1550, 2.5, 40, SHRUB),
  8: fuel('Closed timber litter', [1.5, 1, 2.5, 0], 2000, 0, 0.2, 30, TIMBER, true),
  9: fuel('Long-needle and hardwood litter', [2.92, 0.41, 0.15, 0], 2500, 0, 0.2, 25, TIMBER, true),
  10: fuel('Timber with understory', [3.01, 2, 5.01, 2], 2000, 1500, 1, 25, TIMBER, true),
  11: fuel('Light logging slash', [1.5, 4.51, 5.51, 0], 1500, 0, 1, 15, TIMBER),
  12: fuel('Medium logging slash', [4.01, 14.03, 16.53, 0], 1500, 0, 2.3, 20, TIMBER),
  13: fuel('Heavy logging slash', [7.01, 23.04, 28.05, 0], 1500, 0, 3, 25, TIMBER)
};

const HEAT_CONTENT = 8000; // Btu/lb
const PARTICLE_DENSITY = 32; // lb/ft3
const MINERAL_TOTAL = 0.0555;
const MINERAL_DAMPING = 0.174 * 0.01 ** -0.19;
const LIVE_MOISTURE = 1; // 100%, the value used in Anderson's tables
const TONS_PER_ACRE = 2000 / 43560;
const MPS_TO_FTMIN = 196.85;

const damping = (ratio: number) => {
  const r = Math.min(1, ratio);
  return Math.max(0, 1 - 2.59 * r + 5.11 * r ** 2 - 3.52 * r ** 3);
};

export interface SurfaceSpread {
  spreadMpm: number; // m/min
  intensityKwm: number;
  flameM: number;
}

export function surfaceSpread(
  model: number,
  moistures: { h1: number; h10: number; h100: number; live: number }, // fractions
  midflameMps: number,
  slopeDeg: number
): SurfaceSpread {
  const f = FUEL_MODELS[model];
  const m = [moistures.h1, moistures.h10, moistures.h100, moistures.live];
  const sav = [f.sav1h, 109, 30, f.savLive];
  const load = f.load.map((t) => t * TONS_PER_ACRE);

  const area = load.map((w, i) => (sav[i] * w) / PARTICLE_DENSITY);
  const deadArea = area[0] + area[1] + area[2];
  const totalArea = deadArea + area[3];
  // Share of each size class within its own category (dead or live).
  const share = area.map((a, i) => (i === 3 ? (a > 0 ? 1 : 0) : a / deadArea));
  const category = [deadArea / totalArea, area[3] / totalArea];
  const of = (i: number) => category[i === 3 ? 1 : 0];

  const sigma = share.reduce((s, x, i) => s + of(i) * x * sav[i], 0);
  const bulk = load.reduce((s, w) => s + w, 0) / f.depthFt;
  const packing = bulk / PARTICLE_DENSITY;
  const relPacking = packing / (3.348 * sigma ** -0.8189);

  const gammaMax = sigma ** 1.5 / (495 + 0.0594 * sigma ** 1.5);
  const a = 133 * sigma ** -0.7913;
  const gamma = gammaMax * relPacking ** a * Math.exp(a * (1 - relPacking));

  const deadExtinction = f.extinctionPct / 100;
  const deadMoisture = share[0] * m[0] + share[1] * m[1] + share[2] * m[2];
  const deadNet = (share[0] * load[0] + share[1] * load[1] + share[2] * load[2]) * (1 - MINERAL_TOTAL);
  let reaction = deadNet * damping(deadMoisture / deadExtinction);
  if (load[3] > 0) {
    const fine = [0, 1, 2].map((i) => load[i] * Math.exp(-138 / sav[i]));
    const fineLoad = fine[0] + fine[1] + fine[2];
    const fineMoisture = (fine[0] * m[0] + fine[1] * m[1] + fine[2] * m[2]) / fineLoad;
    const ratio = fineLoad / (load[3] * Math.exp(-500 / sav[3]));
    const liveExtinction = Math.max(
      deadExtinction,
      2.9 * ratio * (1 - fineMoisture / deadExtinction) - 0.226
    );
    reaction += load[3] * (1 - MINERAL_TOTAL) * damping(m[3] / liveExtinction);
  }
  const intensity = gamma * HEAT_CONTENT * MINERAL_DAMPING * reaction; // Btu/ft2/min

  const flux =
    Math.exp((0.792 + 0.681 * Math.sqrt(sigma)) * (packing + 0.1)) / (192 + 0.2595 * sigma);
  const c = 7.47 * Math.exp(-0.133 * sigma ** 0.55);
  const b = 0.02526 * sigma ** 0.54;
  const e = 0.715 * Math.exp(-0.000359 * sigma);
  // Rothermel's wind limit: stronger wind adds nothing once it exceeds 0.9 of reaction intensity.
  const wind = Math.min(midflameMps * MPS_TO_FTMIN, 0.9 * intensity);
  const windFactor = wind > 0 ? c * wind ** b * relPacking ** -e : 0;
  const slopeFactor = 5.275 * packing ** -0.3 * Math.tan((slopeDeg * Math.PI) / 180) ** 2;

  const heatSink =
    bulk *
    share.reduce(
      (s, x, i) => (x > 0 ? s + of(i) * x * Math.exp(-138 / sav[i]) * (250 + 1116 * m[i]) : s),
      0
    );
  const spread = (intensity * flux * (1 + windFactor + slopeFactor)) / heatSink; // ft/min
  const fireline = (intensity * (384 / sigma) * spread) / 60; // Btu/ft/s
  return {
    spreadMpm: spread * 0.3048,
    intensityKwm: fireline * 3.4613,
    flameM: fireline > 0 ? 0.45 * fireline ** 0.46 * 0.3048 : 0
  };
}

/** Fine dead fuel moisture (%) from air temperature and humidity, Simard (1968) as used in NFDRS. */
export function fineFuelMoisturePct(tempC: number, humidityPct: number): number {
  const t = tempC * 1.8 + 32;
  const h = humidityPct;
  const emc =
    h < 10
      ? 0.03229 + 0.281073 * h - 0.000578 * h * t
      : h <= 50
        ? 2.22749 + 0.160107 * h - 0.01478 * t
        : 21.0606 + 0.005565 * h ** 2 - 0.00035 * h * t - 0.483199 * h;
  return Math.max(1, 1.0329 * emc);
}

/** 10 m wind to wind at flame height. Open fuels: Albini and Baughman (1979). Under trees: 0.3. */
export function midflameWind(model: number, wind10mMps: number): number {
  const f = FUEL_MODELS[model];
  const factor = f.sheltered
    ? 0.3
    : 1.83 / Math.log((20 + 0.36 * f.depthFt) / (0.13 * f.depthFt));
  return (wind10mMps / 1.15) * factor; // 1.15: 10 m to 20 ft
}

export interface Estimate {
  fuelName: string;
  windMps: number;
  windTowardDeg: number;
  moisturePct: number;
  slopeDeg: number;
  spreadMpm: number;
  intensityKwm: number;
  flameM: number;
  lengthToWidth: number;
  backingMpm: number;
  burnsOut: boolean; // too damp to spread
  pm25Kgs: number | null; // null without a satellite heat reading
}

export type Modelable = Pick<Fire, 'fuelModel' | 'slopeDeg' | 'weather' | 'heat'>;

/** Returns null when an input is missing: the app shows "no estimate" rather than a guess. */
export function estimate(fire: Modelable, overrides: Overrides = {}): Estimate | null {
  const { fuelModel, slopeDeg, weather, heat } = fire;
  if (fuelModel === null || slopeDeg === null || !weather || !FUEL_MODELS[fuelModel]) return null;
  const f = FUEL_MODELS[fuelModel];

  const windMps = overrides.windMps ?? weather.windMps;
  const slope = overrides.slopeDeg ?? slopeDeg;
  const moisturePct =
    overrides.moisturePct ?? fineFuelMoisturePct(weather.tempC, weather.humidityPct);
  const h1 = moisturePct / 100;
  const midflame = midflameWind(fuelModel, windMps);
  const s = surfaceSpread(
    fuelModel,
    { h1, h10: h1 + 0.01, h100: h1 + 0.02, live: LIVE_MOISTURE },
    midflame,
    slope
  );

  // Ellipse shape from wind, Anderson (1983), capped at 8:1.
  const lengthToWidth = Math.min(
    8,
    Math.max(1, 0.936 * Math.exp(0.2566 * midflame) + 0.461 * Math.exp(-0.1548 * midflame) - 0.397)
  );
  const ecc = Math.sqrt(1 - 1 / lengthToWidth ** 2);

  return {
    fuelName: f.name,
    windMps,
    windTowardDeg: (weather.windFromDeg + 180) % 360,
    moisturePct,
    slopeDeg: slope,
    ...s,
    lengthToWidth,
    backingMpm: (s.spreadMpm * (1 - ecc)) / (1 + ecc),
    burnsOut: moisturePct >= f.extinctionPct || s.spreadMpm < 0.01,
    // Wooster et al. (2005): 0.368 kg of fuel per MJ radiated.
    pm25Kgs: heat ? (heat.frpMw * 0.368 * f.pm25) / 1000 : null
  };
}

/** Ellipse grown from one point after some hours of steady conditions, in km and hectares. */
export function growth(e: Estimate, hours: number) {
  const km = (mpm: number) => (mpm * 60 * hours) / 1000;
  const forwardKm = km(e.spreadMpm);
  const backKm = km(e.backingMpm);
  const halfLength = (forwardKm + backKm) / 2;
  const halfWidth = halfLength / e.lengthToWidth;
  return { forwardKm, backKm, halfLength, halfWidth, hectares: Math.PI * halfLength * halfWidth * 100 };
}
