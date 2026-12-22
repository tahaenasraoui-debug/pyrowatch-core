export interface LookoutTower {
  id: string;
  name: string;
  region: string;
  latitude: number;
  longitude: number;
  elevationFt: number;
  established: number;
  status: 'ACTIVE_STAFFED' | 'HISTORIC_PRESERVED' | 'AUTOMATED_OPTICAL';
}

export interface TriangulationSolution {
  lat: number;
  lon: number;
  distFromAkm: number;
  distFromBkm: number;
  errorRadiusKm: number;
  elevationEstFt: number;
}

export interface Weather {
  utc: string;
  tempC: number;
  humidityPct: number;
  windMps: number; // 10 m above ground
  windFromDeg: number; // direction the wind comes from
}

export interface Heat {
  lat: number;
  lon: number;
  frpMw: number; // summed over the latest satellite pass
  detections24h: number;
  seenUtc: string;
}

/** A named US wildfire. Null always means the source did not report it. */
export interface Fire {
  id: string;
  name: string;
  lat: number;
  lon: number;
  state: string | null;
  county: string | null;
  acres: number | null;
  containedPct: number | null;
  discoveredUtc: string;
  reportedUtc: string | null;
  cause: string | null;
  personnel: number | null;
  reportedFuel: string | null;
  heat: Heat | null;
  fuelModel: number | null; // LANDFIRE / Anderson 1-13
  slopeDeg: number | null;
  weather: Weather | null;
}

/** [lat, lon, total MW or null, detection count] */
export type HeatCell = [number, number, number | null, number];

export interface LiveData {
  generatedUtc: string;
  newestDetectionUtc: string;
  detections: number;
  fires: Fire[];
  cells: HeatCell[];
}

export interface ReplayDay {
  date: string; // Pacific Daylight Time
  detections: number;
  lat: number;
  lon: number;
  frpMw: number; // largest single pass that day
  seenUtc: string;
  fuelModel: number | null;
  slopeDeg: number | null;
  weather: Weather;
}

export interface Replay {
  name: string;
  discoveredUtc: string;
  finalAcres: number;
  perimeter: Array<Array<[number, number]>>; // [lon, lat]
  days: ReplayDay[];
  detections: Array<[number, number, number, number]>; // [lat, lon, day index, MW]
}

export interface Overrides {
  windMps?: number;
  moisturePct?: number;
  slopeDeg?: number;
}

type Line = Array<[number, number]>; // [lon, lat]

export interface Basemap {
  land: Line[];
  lakes: Line[];
  states: Line[];
  borders: Line[];
  places: Array<[string, number, number, number]>; // [name, lat, lon, first zoom level shown]
}
