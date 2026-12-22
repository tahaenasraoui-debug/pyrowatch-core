// Builds the committed Dixie Fire replay from public archives. Run once; the past does not change.
// Usage: node scripts/build-dixie.mjs [local copy of the 2021 FIRMS CSV]
import { readFile, writeFile } from 'node:fs/promises';
import {
  distanceKm, dominantFuel, fetchRetry, groupPasses, isLowConfidence, mapPool, median, parseFirms,
  round, sampleLandfire
} from './sources.mjs';

const OUT = 'public/data/dixie.json';
const FIRMS_2021 =
  'https://firms.modaps.eosdis.nasa.gov/data/country/viirs-snpp/2021/viirs-snpp_2021_United_States.csv';
const PERIMETERS =
  'https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Interagency_Perimeters/FeatureServer/0/query';
const BUFFER_KM = 1;

const query = new URLSearchParams({
  where: "poly_IncidentName='Dixie' AND poly_GISAcres>900000",
  outFields: 'poly_GISAcres,attr_FireDiscoveryDateTime',
  maxAllowableOffset: '0.001',
  geometryPrecision: '4',
  outSR: '4326',
  f: 'geojson'
});
const { features } = await (await fetchRetry(`${PERIMETERS}?${query}`)).json();
if (features?.length !== 1) throw new Error('Expected exactly one Dixie perimeter');
const [feature] = features;
const polygons =
  feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
const outer = polygons.map((p) => p[0]).filter((ring) => ring.length > 8);
const discoveredMs = feature.properties.attr_FireDiscoveryDateTime;

const inRing = (lon, lat, ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const inFire = (d) =>
  outer.some((r) => inRing(d.lon, d.lat, r)) ||
  outer.some((r) =>
    r.some(([lon, lat]) => Math.abs(lat - d.lat) < 0.02 && distanceKm(lat, lon, d.lat, d.lon) < BUFFER_KM)
  );

// The Sugar Fire burned against Dixie's future eastern edge in July 2021. Dixie itself first
// crossed 120.5 W on 17 August, so anything east of that line before then is the other fire.
const isSugarFire = (d) => d.lon > -120.5 && d.ms < Date.parse('2021-08-17T07:00:00Z');

const csv = process.argv[2]
  ? await readFile(process.argv[2], 'utf8')
  : await (await fetchRetry(FIRMS_2021, { timeoutMs: 180_000 })).text();
const endMs = Date.parse('2021-10-26T07:00:00Z');
const detections = parseFirms(csv)
  .filter((d) => d.ms >= discoveredMs - 6 * 3600_000 && d.ms < endMs)
  .filter((d) => d.lat > 39.6 && d.lat < 40.9 && d.lon > -121.8 && d.lon < -120)
  .filter((d) => !isLowConfidence(d) && !isSugarFire(d) && inFire(d));

// Days are Pacific Daylight Time (UTC-7), so one day holds one afternoon burn period.
const dayOf = (ms) => new Date(ms - 7 * 3600_000).toISOString().slice(0, 10);
const byDay = [...Map.groupBy(detections, (d) => dayOf(d.ms))].sort(([a], [b]) => a.localeCompare(b));

const hottest = byDay.map(([, ds]) => [...ds].sort((a, b) => b.frp - a.frp).slice(0, 5));
const flat = hottest.flat();
const [fuel, slope] = await Promise.all([
  sampleLandfire('Landfire_LF2016/LF2016_FBFM13_CONUS', flat), // mapped before the fire
  sampleLandfire('Landfire_Topo/LF2020_SlpD_CONUS', flat)
]);

let offset = 0;
const samples = hottest.map((pts) => {
  const s = [fuel, slope].map((a) => a.slice(offset, offset + pts.length));
  offset += pts.length;
  return s;
});

const days = await mapPool(byDay, 4, async ([date, ds], i) => {
  const top = hottest[i][0];
  const hour = `${date}T22`; // 3 pm local, the active burn period, not the time of a night pass
  const params = new URLSearchParams({
    latitude: top.lat,
    longitude: top.lon,
    start_date: hour.slice(0, 10),
    end_date: hour.slice(0, 10),
    hourly: 'temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m',
    wind_speed_unit: 'ms'
  });
  const { hourly: h } = await (
    await fetchRetry(`https://archive-api.open-meteo.com/v1/archive?${params}`)
  ).json();
  const k = h.time.indexOf(`${hour}:00`);
  const peak = groupPasses(ds).sort((a, b) => b.frp - a.frp)[0];
  return {
    date,
    detections: ds.length,
    lat: round(top.lat, 4),
    lon: round(top.lon, 4),
    frpMw: round(peak.frp, 1),
    seenUtc: new Date(peak.endMs).toISOString(),
    fuelModel: dominantFuel(samples[i][0].filter((v) => v !== null)),
    slopeDeg: median(samples[i][1]),
    weather: {
      utc: `${hour}:00:00Z`,
      tempC: h.temperature_2m[k],
      humidityPct: h.relative_humidity_2m[k],
      windMps: h.wind_speed_10m[k],
      windFromDeg: h.wind_direction_10m[k]
    }
  };
});

const index = new Map(days.map((d, i) => [d.date, i]));
const replay = {
  name: 'Dixie Fire',
  discoveredUtc: new Date(discoveredMs).toISOString(),
  finalAcres: Math.round(feature.properties.poly_GISAcres),
  perimeter: outer,
  days,
  // [lat, lon, day index, MW]
  detections: detections.map((d) => [round(d.lat, 3), round(d.lon, 3), index.get(dayOf(d.ms)), round(d.frp, 1)])
};
await writeFile(OUT, JSON.stringify(replay));
console.log(`${OUT}: ${days.length} days, ${replay.detections.length} detections, ${outer.length} rings`);
