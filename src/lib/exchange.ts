import { estimate } from './fireModel';
import type { Fire, HeatCell } from './types';

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function toCell(lat: unknown, lon: unknown, frp: unknown): HeatCell | null {
  const la = num(lat);
  const lo = num(lon);
  if (la === null || lo === null || Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
  return [la, lo, num(frp), 1]; // a missing power reading stays missing
}

/** Reads NASA FIRMS CSV, or GeoJSON points, as heat detections. */
export function parseDetections(text: string): HeatCell[] {
  const raw = text.trim();
  if (!raw) throw new Error('Nothing to import.');
  let cells: Array<HeatCell | null>;
  if (raw.startsWith('{')) {
    const json = JSON.parse(raw) as {
      features?: Array<{
        geometry?: { type?: string; coordinates?: unknown[] };
        properties?: Record<string, unknown> | null;
      }>;
    };
    cells = (json.features ?? []).map((f) =>
      f.geometry?.type === 'Point'
        ? toCell(f.geometry.coordinates?.[1], f.geometry.coordinates?.[0], f.properties?.frp)
        : null
    );
  } else {
    const [head, ...rows] = raw.split(/\r?\n/);
    const cols = head.split(',').map((c) => c.trim().toLowerCase());
    const [la, lo, f] = ['latitude', 'longitude', 'frp'].map((c) => cols.indexOf(c));
    if (la < 0 || lo < 0) throw new Error('The CSV needs latitude and longitude columns.');
    cells = rows.map((r) => {
      const v = r.split(',');
      return toCell(v[la], v[lo], v[f]);
    });
  }
  const good = cells.filter((c) => c !== null);
  if (good.length === 0) throw new Error('No valid coordinates found.');
  return good;
}

const record = (f: Fire) => {
  const e = estimate(f);
  return {
    id: f.id,
    name: f.name,
    state: f.state,
    latitude: f.lat,
    longitude: f.lon,
    acres: f.acres,
    contained_pct: f.containedPct,
    discovered_utc: f.discoveredUtc,
    heat_mw: f.heat?.frpMw ?? null,
    heat_seen_utc: f.heat?.seenUtc ?? null,
    fuel_model: f.fuelModel,
    slope_deg: f.slopeDeg,
    wind_mps: f.weather?.windMps ?? null,
    wind_from_deg: f.weather?.windFromDeg ?? null,
    model_spread_m_per_min: e ? Number(e.spreadMpm.toFixed(2)) : null,
    model_flame_m: e ? Number(e.flameM.toFixed(2)) : null
  };
};

const csvCell = (v: string | number | null) => {
  if (v === null) return '';
  if (typeof v === 'number') return String(v);
  // A leading = + - @ would run as a formula when opened in a spreadsheet.
  const s = /^[=+\-@]/.test(v) ? `'${v}` : v;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function firesToCsv(fires: Fire[]): string {
  const rows = fires.map(record);
  if (rows.length === 0) return '';
  return [Object.keys(rows[0]).join(','), ...rows.map((r) => Object.values(r).map(csvCell).join(','))].join('\n');
}

export function firesToGeoJson(fires: Fire[]): string {
  return JSON.stringify({
    type: 'FeatureCollection',
    features: fires.map((f) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [f.lon, f.lat] },
      properties: record(f)
    }))
  });
}
