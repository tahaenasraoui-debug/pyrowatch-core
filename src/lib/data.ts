import type { Basemap, Fire, LiveData, Replay } from './types';

/** Written every 3 hours by .github/workflows/refresh-data.yml. */
const LIVE_URL =
  'https://raw.githubusercontent.com/tahaenasraoui-debug/pyrowatch-core/data/live.json';
const bundled = (name: string) => `${import.meta.env.BASE_URL}data/${name}`;

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export function isLiveData(x: unknown): x is LiveData {
  const d = x as LiveData | null;
  return (
    !!d &&
    !Number.isNaN(Date.parse(d.generatedUtc)) &&
    !Number.isNaN(Date.parse(d.newestDetectionUtc)) &&
    Array.isArray(d.fires) &&
    Array.isArray(d.cells)
  );
}

/** Newest published data, or the older copy shipped with the app. Its age is always shown. */
export async function loadLive(): Promise<LiveData> {
  for (const url of [LIVE_URL, bundled('live.json')]) {
    try {
      const json = await getJson(url);
      if (isLiveData(json)) return json;
    } catch {
      // Try the next source.
    }
  }
  throw new Error('Live fire data could not be loaded.');
}

export async function loadReplay(): Promise<Replay> {
  return (await getJson(bundled('dixie.json'))) as Replay;
}

export async function loadBasemap(): Promise<Basemap> {
  return (await getJson(bundled('basemap.json'))) as Basemap;
}

/** One day of the replay, in the same shape as a live fire. */
export function replayFire(r: Replay, dayIndex: number): Fire {
  const day = r.days[dayIndex];
  return {
    id: 'dixie-2021',
    name: r.name,
    lat: day.lat,
    lon: day.lon,
    state: 'CA',
    county: null,
    acres: null, // daily acreage is not in the archive; only the final figure is known
    containedPct: null,
    discoveredUtc: r.discoveredUtc,
    reportedUtc: null,
    cause: null,
    personnel: null,
    reportedFuel: null,
    heat: {
      lat: day.lat,
      lon: day.lon,
      frpMw: day.frpMw,
      detections24h: day.detections,
      seenUtc: day.seenUtc
    },
    fuelModel: day.fuelModel,
    slopeDeg: day.slopeDeg,
    weather: day.weather
  };
}

export function ageLabel(utc: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - Date.parse(utc)) / 60_000));
  if (min < 60) return `${min} min ago`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`;
  return `${Math.round(min / 1440)} days ago`;
}
