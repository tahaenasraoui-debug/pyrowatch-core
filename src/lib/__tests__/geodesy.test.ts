import { describe, expect, it } from 'vitest';
import {
  computeAzimuthBearing,
  computeTriangulation,
  destinationCoordinate,
  formatBearingDms,
  formatCoordinatesHemisphere,
  formatLatitudeHemisphere,
  formatLongitudeHemisphere,
  haversineDistanceKm
} from '../geodesy';

describe('Geodesy & Bearing Formatters', () => {
  it('round-trips destinationCoordinate with haversineDistanceKm and computeAzimuthBearing', () => {
    const origin = { lat: 37.9235, lon: -122.5965 };
    const dest = destinationCoordinate(origin.lat, origin.lon, 62.5, 125.0);

    const dist = haversineDistanceKm(origin.lat, origin.lon, dest.lat, dest.lon);
    const bearing = computeAzimuthBearing(origin.lat, origin.lon, dest.lat, dest.lon);

    expect(dist).toBeCloseTo(125.0, 2);
    expect(bearing).toBeCloseTo(62.5, 2);
  });

  it('formats bearings including wraparound and minute carry', () => {
    expect(formatBearingDms(0)).toBe(`000° 00'`);
    expect(formatBearingDms(142.5)).toBe(`142° 30'`);
    expect(formatBearingDms(-90)).toBe(`270° 00'`);
    expect(formatBearingDms(-450)).toBe(`270° 00'`);
    expect(formatBearingDms(89.999)).toBe(`090° 00'`);
  });
});

describe('Hemisphere Formatting & Cross-Bearing Triangulation (N/S/E/W)', () => {
  it('formats coordinates with accurate N/S and E/W hemisphere suffixes without negative signs', () => {
    expect(formatCoordinatesHemisphere(39.82, -121.44, 3)).toBe('39.820° N, 121.440° W');
    expect(formatCoordinatesHemisphere(38.08, 23.88, 3)).toBe('38.080° N, 23.880° E');
    expect(formatCoordinatesHemisphere(-33.18, 150.42, 3)).toBe('33.180° S, 150.420° E');
    expect(formatCoordinatesHemisphere(-8.84, -55.22, 3)).toBe('8.840° S, 55.220° W');
    expect(formatCoordinatesHemisphere(0, 0, 3)).toBe('0.000° N, 0.000° E');
    expect(formatLatitudeHemisphere(-0, 2)).toBe('0.00° N');
    expect(formatLongitudeHemisphere(-0, 2)).toBe('0.00° E');
  });

  const hemisphereCases = [
    {
      label: 'NW Hemisphere (California)',
      t1: { latitude: 37.9235, longitude: -122.5965 },
      t2: { latitude: 39.59355, longitude: -120.64693 },
      target: { lat: 39.82, lon: -121.44 },
      expectedLatHemi: 'N',
      expectedLonHemi: 'W'
    },
    {
      label: 'NE Hemisphere (Mediterranean / Greece)',
      t1: { latitude: 38.0, longitude: 22.0 },
      t2: { latitude: 37.5, longitude: 24.5 },
      target: { lat: 38.8, lon: 23.3 },
      expectedLatHemi: 'N',
      expectedLonHemi: 'E'
    },
    {
      label: 'SE Hemisphere (SE Australia)',
      t1: { latitude: -34.0, longitude: 148.5 },
      t2: { latitude: -35.5, longitude: 150.2 },
      target: { lat: -33.7, lon: 150.3 },
      expectedLatHemi: 'S',
      expectedLonHemi: 'E'
    },
    {
      label: 'SW Hemisphere (Amazonia)',
      t1: { latitude: -10.0, longitude: -57.0 },
      t2: { latitude: -11.5, longitude: -55.0 },
      target: { lat: -9.5, lon: -55.8 },
      expectedLatHemi: 'S',
      expectedLonHemi: 'W'
    }
  ] as const;

  for (const c of hemisphereCases) {
    it(`triangulates accurately in ${c.label} and formats hemisphere correctly`, () => {
      const b1 = computeAzimuthBearing(c.t1.latitude, c.t1.longitude, c.target.lat, c.target.lon);
      const b2 = computeAzimuthBearing(c.t2.latitude, c.t2.longitude, c.target.lat, c.target.lon);

      const fix = computeTriangulation(c.t1, b1, c.t2, b2);
      expect(fix).not.toBeNull();
      expect(fix!.lat).toBeCloseTo(c.target.lat, 4);
      expect(fix!.lon).toBeCloseTo(c.target.lon, 4);
      expect(fix!.distFromAkm).toBeCloseTo(
        haversineDistanceKm(c.t1.latitude, c.t1.longitude, c.target.lat, c.target.lon),
        1
      );
      expect(fix!.distFromBkm).toBeCloseTo(
        haversineDistanceKm(c.t2.latitude, c.t2.longitude, c.target.lat, c.target.lon),
        1
      );

      const formatted = formatCoordinatesHemisphere(fix!.lat, fix!.lon, 3);
      expect(formatted).not.toContain('-');
      expect(formatted).toContain(`° ${c.expectedLatHemi},`);
      expect(formatted.endsWith(`° ${c.expectedLonHemi}`)).toBe(true);
    });
  }

  it('reports how far half a degree moves the crossing', () => {
    const south = { latitude: 40, longitude: -121 };
    const west = destinationCoordinate(40, -121, 315, 20 * Math.SQRT2);
    const t2 = { latitude: west.lat, longitude: west.lon };
    // Lines cross at a right angle 20 km from each lookout: each error moves it 20 km * tan(0.5 deg).
    const fix = computeTriangulation(south, 0, t2, 90)!;
    expect(fix.distFromAkm).toBeCloseTo(20, 0);
    expect(fix.halfDegreeErrorKm).toBeGreaterThan(0.24);
    expect(fix.halfDegreeErrorKm).toBeLessThan(0.26);
  });

  it('gives no crossing beyond sight, and no error figure when lines are nearly parallel', () => {
    const a = { latitude: 40, longitude: -121 };
    const b = { latitude: 40, longitude: -120.8 };
    expect(computeTriangulation(a, 0, b, 359.9)).toBeNull();
    expect(computeTriangulation(a, 0, b, 354)!.halfDegreeErrorKm).toBeGreaterThan(10);
    expect(computeTriangulation(a, 0, b, 355.5)?.halfDegreeErrorKm).toBeNull();
  });

  it('returns null for coincident stations or diverging sightlines', () => {
    const t1 = { latitude: 37.9235, longitude: -122.5965 };
    const t2 = { latitude: 36.7328, longitude: -118.8617 };

    expect(computeTriangulation(t1, 45, t1, 135)).toBeNull();
    expect(computeTriangulation(t1, 270, t2, 90)).toBeNull();
  });
});
