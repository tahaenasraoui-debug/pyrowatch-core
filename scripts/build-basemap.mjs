// Builds the committed base map: coastline, lakes, borders and towns. Run once.
// Usage: node scripts/build-basemap.mjs
import { writeFile } from 'node:fs/promises';
import { fetchRetry, mapPool, round } from './sources.mjs';

const OUT = 'public/data/basemap.json';
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson';
// North America gets finer detail, because that is where people zoom in.
const isDetailed = ([lon, lat]) => lon > -170 && lon < -52 && lat > 15 && lat < 62;

const load = async (name) =>
  (await (await fetchRetry(`${NE}/${name}.geojson`, { timeoutMs: 90_000 })).json()).features;

/** Douglas-Peucker, iterative so long coastlines cannot overflow the stack. */
function simplify(points, tolerance) {
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a];
    const dx = points[b][0] - ax;
    const dy = points[b][1] - ay;
    const len2 = dx * dx + dy * dy;
    let worst = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = points[i][0] - ax;
      const py = points[i][1] - ay;
      const t = len2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0;
      const d = Math.hypot(px - t * dx, py - t * dy);
      if (d > worst) [worst, at] = [d, i];
    }
    if (worst > tolerance) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

const lines = (g) =>
  ({ Polygon: () => g.coordinates, MultiPolygon: () => g.coordinates.flat(), LineString: () => [g.coordinates], MultiLineString: () => g.coordinates })[g.type]();
const span = (l) => {
  const xs = l.map((p) => p[0]);
  const ys = l.map((p) => p[1]);
  return Math.max(...[xs, ys].map((v) => v.reduce((a, b) => Math.max(a, b)) - v.reduce((a, b) => Math.min(a, b))));
};
const compact = (l, tolerance) => simplify(l, tolerance).map(([x, y]) => [round(x, 3), round(y, 3)]);

const [land10, land50, lakes10, lakesNA, states, borders, places] = await Promise.all(
  ['ne_10m_land', 'ne_50m_land', 'ne_10m_lakes', 'ne_10m_lakes_north_america',
   'ne_50m_admin_1_states_provinces_lines', 'ne_50m_admin_0_boundary_lines_land',
   'ne_50m_populated_places_simple'].map(load)
);

const landOf = (features) => features.flatMap((f) => lines(f.geometry));
// A ring is taken whole from one source, never stitched, so coastlines always close.
const rings = [
  ...landOf(land10).filter((r) => r.some(isDetailed) && span(r) > 0.06).map((r) => compact(r, 0.012)),
  ...landOf(land50).filter((r) => !r.some(isDetailed)).map((r) => compact(r, 0.03))
].filter((r) => r.length > 3);

const lakes = [...lakes10, ...lakesNA]
  .flatMap((f) => lines(f.geometry).slice(0, 1))
  .filter((r) => (r.some(isDetailed) && span(r) > 0.09) || span(r) > 0.8)
  .map((r) => compact(r, 0.006))
  .filter((r) => r.length > 3);

const inUS = (f) => f.properties.adm0_a3 === 'USA' || f.properties.ADM0_A3 === 'USA';

// Places around the Dixie Fire are too small for Natural Earth. Positions come from GeoNames.
const TOWNS = ['Greenville', 'Chester', 'Quincy', 'Susanville', 'Paradise', 'Westwood'];
const towns = await mapPool(TOWNS, 3, async (name) => {
  const { results = [] } = await (
    await fetchRetry(`https://geocoding-api.open-meteo.com/v1/search?name=${name}&count=50&countryCode=US`)
  ).json();
  const hit = results.find((r) => r.admin1 === 'California' && Math.abs(r.latitude - 40.1) < 0.6 && Math.abs(r.longitude + 121.1) < 0.7);
  if (!hit) throw new Error(`No match for ${name}, California`);
  return [name, round(hit.latitude, 3), round(hit.longitude, 3), 7.5];
});
const cities = places
  .filter((f) => f.properties.adm0_a3 === 'USA' || f.properties.scalerank <= 2)
  .map(({ properties: p, geometry: g }) => [
    p.name, round(g.coordinates[1], 3), round(g.coordinates[0], 3), p.scalerank <= 1 ? 3.6 : p.scalerank <= 4 ? 5 : 6
  ]);

const map = {
  land: rings,
  lakes,
  states: states.filter(inUS).flatMap((f) => lines(f.geometry)).map((l) => compact(l, 0.01)),
  borders: borders.flatMap((f) => lines(f.geometry)).map((l) => compact(l, 0.02)),
  places: [...towns, ...cities] // [name, lat, lon, first zoom level shown]
};
await writeFile(OUT, JSON.stringify(map));
console.log(Object.entries(map).map(([k, v]) => `${k}: ${v.length} (${Math.round(JSON.stringify(v).length / 1024)} KB)`).join(', '));
console.log(towns.map((t) => t.slice(0, 3).join(' ')).join('; '));
