// Shared helpers for the data scripts. No dependencies: Node 22+ only.

const LANDFIRE = 'https://lfps.usgs.gov/arcgis/rest/services';

export async function fetchRetry(url, { tries = 3, timeoutMs = 60_000, ...init } = {}) {
  let lastError;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return res;
      lastError = new Error(`HTTP ${res.status} from ${new URL(url).host}`);
      if (res.status < 500 && res.status !== 429) break;
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
  }
  throw lastError;
}

export async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    })
  );
  return out;
}

/** Parses a NASA FIRMS CSV. FIRMS never quotes fields, so a plain split is safe. */
export function parseFirms(text) {
  const [head, ...lines] = text.trim().split(/\r?\n/);
  const cols = head.split(',');
  const at = (name) => cols.indexOf(name);
  const [la, lo, d, t, c, f, s] = [
    'latitude', 'longitude', 'acq_date', 'acq_time', 'confidence', 'frp', 'satellite'
  ].map(at);
  if ([la, lo, d, t, f].includes(-1)) throw new Error('Unexpected FIRMS columns');
  return lines.filter(Boolean).map((line) => {
    const v = line.split(',');
    const hhmm = v[t].padStart(4, '0');
    return {
      lat: Number(v[la]),
      lon: Number(v[lo]),
      ms: Date.parse(`${v[d]}T${hhmm.slice(0, 2)}:${hhmm.slice(2)}:00Z`),
      confidence: v[c],
      frp: Number(v[f]),
      satellite: v[s]
    };
  });
}

export const isLowConfidence = (d) => d.confidence === 'low' || d.confidence === 'l';

/** Splits detections into satellite overpasses: same satellite, gaps under 15 minutes. */
export function groupPasses(detections) {
  const passes = [];
  const open = new Map();
  for (const d of [...detections].sort((a, b) => a.ms - b.ms)) {
    let p = open.get(d.satellite);
    if (!p || d.ms - p.endMs > 15 * 60_000) {
      p = { satellite: d.satellite, startMs: d.ms, endMs: d.ms, frp: 0, count: 0 };
      open.set(d.satellite, p);
      passes.push(p);
    }
    p.endMs = d.ms;
    p.frp += d.frp;
    p.count++;
  }
  return passes;
}

export function distanceKm(aLat, aLon, bLat, bLon) {
  const r = Math.PI / 180;
  const h =
    Math.sin(((bLat - aLat) * r) / 2) ** 2 +
    Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLon - aLon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Samples a LANDFIRE raster at many points. Returns one number or null per point. */
export async function sampleLandfire(service, points) {
  if (points.length === 0) return [];
  const out = new Array(points.length).fill(null);
  for (let start = 0; start < points.length; start += 200) {
    const batch = points.slice(start, start + 200);
    const body = new URLSearchParams({
      geometry: JSON.stringify({
        points: batch.map((p) => [p.lon, p.lat]),
        spatialReference: { wkid: 4326 }
      }),
      geometryType: 'esriGeometryMultipoint',
      returnFirstValueOnly: 'true',
      interpolation: 'RSP_NearestNeighbor',
      f: 'json'
    });
    const res = await fetchRetry(`${LANDFIRE}/${service}/ImageServer/getSamples`, {
      method: 'POST',
      body
    });
    const json = await res.json();
    if (!Array.isArray(json.samples)) {
      throw new Error(`LANDFIRE ${service}: ${json.error?.message ?? 'no samples'}`);
    }
    for (const s of json.samples) {
      const n = Number(s.value);
      if (s.value !== '' && Number.isFinite(n) && n >= 0) out[start + s.locationId] = n;
    }
  }
  return out;
}

/** Most common burnable fuel model (1-13), or null when most samples cannot burn. */
export function dominantFuel(values) {
  const burnable = values.filter((v) => v >= 1 && v <= 13);
  if (burnable.length === 0 || burnable.length < values.length / 2) return null;
  const counts = new Map();
  for (const v of burnable) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0][0];
}

export function median(values) {
  const v = values.filter((x) => x !== null).sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : null;
}

export const round = (n, digits) => Number(n.toFixed(digits));

/** Attaches detections inside a circle sized from the reported area, plus a margin. */
export function attachHeat(fire, heat) {
  const radiusKm = Math.sqrt((fire.acres * 0.00404686) / Math.PI) * 1.5 + 2;
  const near = heat.filter(
    (d) => Math.abs(d.lat - fire.lat) < 0.6 && distanceKm(fire.lat, fire.lon, d.lat, d.lon) <= radiusKm
  );
  if (near.length === 0) return { ...fire, heat: null, points: [fire] };
  const last = groupPasses(near).at(-1);
  const points = [...near].sort((a, b) => b.frp - a.frp).slice(0, 5);
  return {
    ...fire,
    heat: {
      lat: points[0].lat,
      lon: points[0].lon,
      frpMw: round(last.frp, 1),
      detections24h: near.length,
      seenUtc: new Date(last.endMs).toISOString()
    },
    points
  };
}

const CELL_DEG = 0.1;

/** Groups detections into 0.1 degree cells: [lat, lon, total MW, count]. */
export function toCells(heat) {
  const cells = new Map();
  for (const d of heat) {
    const key = `${Math.round(d.lat / CELL_DEG)},${Math.round(d.lon / CELL_DEG)}`;
    const c = cells.get(key) ?? { lat: 0, lon: 0, frp: 0, n: 0 };
    c.lat += d.lat;
    c.lon += d.lon;
    c.frp += d.frp;
    c.n++;
    cells.set(key, c);
  }
  return [...cells.values()].map((c) => [round(c.lat / c.n, 2), round(c.lon / c.n, 2), round(c.frp, 1), c.n]);
}
