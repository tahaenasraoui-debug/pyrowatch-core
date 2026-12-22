import { describe, expect, it } from 'vitest';
import { attachHeat, dominantFuel, groupPasses, isLowConfidence, median, parseFirms, toCells } from '../sources.mjs';

const CSV = `latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,confidence,version,bright_ti5,frp,daynight
40.00,-121.00,330,0.4,0.4,2026-08-01,0930,N20,nominal,2.0NRT,290,10,N
40.01,-121.01,330,0.4,0.4,2026-08-01,2100,N20,high,2.0NRT,290,30,D
40.02,-121.01,330,0.4,0.4,2026-08-01,2106,N20,low,2.0NRT,290,5,D
45.00,-100.00,330,0.4,0.4,2026-08-01,2106,N20,high,2.0NRT,290,99,D`;

describe('FIRMS parsing', () => {
  const rows = parseFirms(CSV);

  it('reads position, UTC time and power', () => {
    expect(rows).toHaveLength(4);
    expect(new Date(rows[0].ms).toISOString()).toBe('2026-08-01T09:30:00.000Z');
    expect(rows[1].frp).toBe(30);
    expect(rows.filter(isLowConfidence)).toHaveLength(1);
  });

  it('rejects a file with different columns', () => {
    expect(() => parseFirms('a,b\n1,2')).toThrow('columns');
  });

  it('separates overpasses', () => {
    expect(groupPasses(rows.slice(0, 3)).map((p) => [p.count, p.frp])).toEqual([[1, 10], [2, 35]]);
  });

  it('gives a fire the latest pass, its hottest point, and nothing from far away', () => {
    const { heat } = attachHeat({ lat: 40, lon: -121, acres: 1000 }, rows);
    expect(heat).toMatchObject({ lat: 40.01, lon: -121.01, frpMw: 35, detections24h: 3 });
    expect(heat.seenUtc).toBe('2026-08-01T21:06:00.000Z');
  });

  it('leaves heat empty when no detection is near', () => {
    expect(attachHeat({ lat: 30, lon: -90, acres: 1000 }, rows).heat).toBeNull();
  });

  it('adds up power per cell without losing any', () => {
    const cells = toCells(rows);
    expect(cells.reduce((s, c) => s + c[2], 0)).toBeCloseTo(144);
    expect(cells.reduce((s, c) => s + c[3], 0)).toBe(4);
  });
});

describe('ground samples', () => {
  it('picks the usual fuel and refuses ground that mostly cannot burn', () => {
    expect(dominantFuel([10, 8, 10, 99])).toBe(10);
    expect(dominantFuel([99, 98, 8])).toBeNull();
    expect(dominantFuel([])).toBeNull();
    expect(median([null, 5, 1, 9])).toBe(5);
  });
});
