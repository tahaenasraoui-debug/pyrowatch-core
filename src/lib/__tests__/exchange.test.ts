import { describe, expect, it } from 'vitest';
import { firesToCsv, firesToGeoJson, parseDetections } from '../exchange';
import type { Fire } from '../types';

const fire: Fire = {
  id: 'x', name: 'Oak, "North"', lat: 39, lon: -121, state: 'CA', county: null, acres: 50,
  containedPct: null, discoveredUtc: '2026-08-01T00:00:00Z', reportedUtc: null, cause: null,
  personnel: null, reportedFuel: null, heat: null, fuelModel: null, slopeDeg: null, weather: null
};

describe('parseDetections', () => {
  it('reads CSV and keeps a missing power reading missing', () => {
    expect(parseDetections('latitude,longitude,frp\n39.1,-121.2,12.5\n39.2,-121.3,\n999,0,1')).toEqual([
      [39.1, -121.2, 12.5, 1],
      [39.2, -121.3, null, 1]
    ]);
  });

  it('reads GeoJSON points and skips other shapes', () => {
    const text = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: [-121, 39] }, properties: { frp: 7 } },
        { type: 'Feature', geometry: { type: 'Polygon', coordinates: [] }, properties: {} }
      ]
    });
    expect(parseDetections(text)).toEqual([[39, -121, 7, 1]]);
  });

  it('explains bad input', () => {
    expect(() => parseDetections('  ')).toThrow('Nothing');
    expect(() => parseDetections('a,b\n1,2')).toThrow('latitude');
    expect(() => parseDetections('latitude,longitude\nx,y')).toThrow('No valid');
  });
});

describe('export', () => {
  it('quotes names and leaves unknown values empty', () => {
    const [head, row] = firesToCsv([fire]).split('\n');
    expect(row).toContain('"Oak, ""North"""');
    expect(row.endsWith(',,')).toBe(true);
    expect(head.split(',')).toContain('model_spread_m_per_min');
  });

  it('defuses spreadsheet formulas in names', () => {
    expect(firesToCsv([{ ...fire, name: '=1+1' }])).toContain("'=1+1");
  });

  it('writes GeoJSON in longitude, latitude order', () => {
    expect(JSON.parse(firesToGeoJson([fire])).features[0].geometry.coordinates).toEqual([-121, 39]);
  });
});
