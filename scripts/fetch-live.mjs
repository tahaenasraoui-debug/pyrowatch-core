// Builds live.json: open US wildfires plus worldwide satellite heat detections.
// Usage: node scripts/fetch-live.mjs [output path]
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  attachHeat, dominantFuel, fetchRetry, isLowConfidence, median, parseFirms, round, sampleLandfire,
  toCells
} from './sources.mjs';

const OUT = process.argv[2] ?? 'public/data/live.json';
const FIRMS = 'https://firms.modaps.eosdis.nasa.gov/data/active_fire';
const FEEDS = [
  `${FIRMS}/noaa-20-viirs-c2/csv/J1_VIIRS_C2_Global_24h.csv`,
  `${FIRMS}/noaa-21-viirs-c2/csv/J2_VIIRS_C2_Global_24h.csv`
];
const WFIGS =
  'https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Incident_Locations_Current/FeatureServer/0/query';
const MIN_ACRES = 10;

async function fetchHeat() {
  const results = await Promise.allSettled(
    FEEDS.map(async (u) => parseFirms(await (await fetchRetry(u)).text()))
  );
  for (const r of results) if (r.status === 'rejected') console.warn('FIRMS feed failed:', r.reason.message);
  const all = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])).filter((d) => !isLowConfidence(d));
  // An empty world means a broken feed, never a planet without fire.
  if (all.length < 1000) throw new Error(`Only ${all.length} heat detections; refusing to publish`);
  return all;
}

async function fetchIncidents() {
  const params = new URLSearchParams({
    where: `IncidentTypeCategory='WF' AND FireOutDateTime IS NULL AND IncidentSize>=${MIN_ACRES}`,
    outFields:
      'IrwinID,IncidentName,IncidentSize,PercentContained,POOState,POOCounty,FireDiscoveryDateTime,ModifiedOnDateTime_dt,PrimaryFuelModel,TotalIncidentPersonnel,FireCause',
    outSR: '4326',
    resultRecordCount: '2000',
    f: 'geojson'
  });
  const json = await (await fetchRetry(`${WFIGS}?${params}`)).json();
  if (!Array.isArray(json.features)) throw new Error('WFIGS returned no feature list');
  return json.features
    .filter((f) => f.geometry && (f.properties.PercentContained ?? 0) < 100)
    .map(({ geometry, properties: p }) => ({
      id: p.IrwinID.replace(/[{}]/g, ''),
      name: titleCase(p.IncidentName),
      lat: round(geometry.coordinates[1], 4),
      lon: round(geometry.coordinates[0], 4),
      state: p.POOState?.replace('US-', '') ?? null,
      county: p.POOCounty ?? null,
      acres: p.IncidentSize,
      containedPct: p.PercentContained ?? null,
      discoveredUtc: new Date(p.FireDiscoveryDateTime).toISOString(),
      reportedUtc: new Date(p.ModifiedOnDateTime_dt).toISOString(),
      cause: p.FireCause ?? null,
      personnel: p.TotalIncidentPersonnel ?? null,
      reportedFuel: p.PrimaryFuelModel ?? null
    }))
    .sort((a, b) => b.acres - a.acres);
}

const titleCase = (s) =>
  /[a-z]/.test(s) ? s.trim() : s.trim().toLowerCase().replace(/(^|[\s(-])\w/g, (m) => m.toUpperCase());

const region = (state) => ({ AK: 'AK', HI: 'HI', PR: 'PRVI', VI: 'PRVI' })[state] ?? 'CONUS';

async function attachGround(fires) {
  const byRegion = Map.groupBy(fires, (f) => region(f.state));
  await Promise.all(
    [...byRegion].map(async ([reg, group]) => {
      const pts = group.flatMap((f) => f.points);
      const [fuel, slope] = await Promise.all(
        [`Landfire_LF2025/LF2025_FBFM13_${reg}`, `Landfire_Topo/LF2020_SlpD_${reg}`].map((s) =>
          sampleLandfire(s, pts).catch((err) => {
            console.warn('LANDFIRE failed:', err.message);
            return pts.map(() => null);
          })
        )
      );
      let i = 0;
      for (const f of group) {
        const n = f.points.length;
        f.fuelModel = dominantFuel(fuel.slice(i, i + n).filter((v) => v !== null));
        f.slopeDeg = median(slope.slice(i, i + n));
        i += n;
      }
    })
  );
}

async function attachWeather(fires) {
  for (let i = 0; i < fires.length; i += 50) {
    const batch = fires.slice(i, i + 50);
    const at = batch.map((f) => f.heat ?? f);
    const params = new URLSearchParams({
      latitude: at.map((p) => p.lat).join(','),
      longitude: at.map((p) => p.lon).join(','),
      current: 'temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m',
      wind_speed_unit: 'ms'
    });
    try {
      const json = await (await fetchRetry(`https://api.open-meteo.com/v1/forecast?${params}`)).json();
      [json].flat().forEach(({ current: c }, k) => {
        batch[k].weather = {
          utc: `${c.time}:00Z`,
          tempC: c.temperature_2m,
          humidityPct: c.relative_humidity_2m,
          windMps: c.wind_speed_10m,
          windFromDeg: c.wind_direction_10m
        };
      });
    } catch (err) {
      console.warn('Weather failed:', err.message);
    }
  }
}

const [heat, reported] = await Promise.all([fetchHeat(), fetchIncidents()]);
const fires = reported.map((f) => attachHeat(f, heat));
await Promise.all([attachGround(fires), attachWeather(fires)]);

const live = {
  generatedUtc: new Date().toISOString(),
  newestDetectionUtc: new Date(heat.reduce((m, d) => Math.max(m, d.ms), 0)).toISOString(),
  detections: heat.length,
  fires: fires.map(({ points: _points, ...f }) => ({ weather: null, ...f })),
  cells: toCells(heat)
};
await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(live));
console.log(
  `${OUT}: ${live.fires.length} fires (${live.fires.filter((f) => f.heat).length} with recent heat, ` +
    `${live.fires.filter((f) => f.fuelModel && f.weather && f.slopeDeg !== null).length} modelable), ` +
    `${live.detections} detections in ${live.cells.length} cells`
);
