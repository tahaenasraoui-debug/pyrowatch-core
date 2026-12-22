import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fit, projector, scaleBar, wrapLon } from '../projection';
import { contourInterval, decodeElevation, findWater, paintTile } from '../terrain';
import type { Basemap } from '../types';

const N = 256;
const ground = (f: (r: number, c: number) => number) =>
  Float32Array.from({ length: N * N }, (_, i) => f(Math.floor(i / N), i % N));
const paint = (dem: Float32Array, z: number, forest: Uint8ClampedArray | null = null) => {
  const out = new Uint8ClampedArray(N * N * 4);
  paintTile(dem, forest, z, Math.floor(2 ** z * 0.38), out);
  return (r: number, c: number) => [...out.slice((r * N + c) * 4, (r * N + c) * 4 + 3)];
};
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

describe('projection', () => {
  const cam = { lat: 40, lon: -121, zoom: 9 };

  it('puts the camera in the middle and round-trips', () => {
    const p = projector(cam, 800, 600);
    expect(p.to(40, -121)[0]).toBeCloseTo(400);
    const back = p.from(...p.to(40.3, -120.6));
    expect(back.lat).toBeCloseTo(40.3, 6);
    expect(back.lon).toBeCloseTo(-120.6, 6);
  });

  it('fits a box inside the uncovered area', () => {
    const box = { west: -121.7, east: -120.2, south: 39.8, north: 40.8 };
    const pad = { left: 20, right: 320, top: 80, bottom: 120 };
    const p = projector(fit(box, 1280, 800, pad), 1280, 800);
    const [x0, y0] = p.to(box.north, box.west);
    const [x1, y1] = p.to(box.south, box.east);
    expect(x0).toBeGreaterThanOrEqual(pad.left - 0.01);
    expect(y0).toBeGreaterThanOrEqual(pad.top - 0.01);
    expect(x1).toBeLessThanOrEqual(1280 - pad.right + 0.01);
    expect(y1).toBeLessThanOrEqual(800 - pad.bottom + 0.01);
  });

  it('wraps longitude and picks a round scale', () => {
    expect(wrapLon(190)).toBe(-170);
    expect(scaleBar(cam, 120).km).toBe(20);
    expect(scaleBar(cam, 120).px).toBeLessThanOrEqual(120);
  });
});

describe('terrain', () => {
  it('decodes elevation in meters, below zero too', () => {
    const px = new Uint8ClampedArray([128, 100, 128, 255, 127, 246, 0, 255]);
    expect([...decodeElevation(px)]).toEqual([100.5, -10]);
  });

  it('lights northwest slopes and shades southeast slopes', () => {
    // Rising to the southeast faces northwest, toward the light.
    const lit = paint(ground((r, c) => (r + c) * 40), 8)(100, 100);
    const flat = paint(ground(() => 500), 8)(100, 100);
    const dark = paint(ground((r, c) => 30000 - (r + c) * 40), 8)(100, 100);
    expect(sum(lit)).toBeGreaterThan(sum(flat));
    expect(sum(dark)).toBeLessThan(sum(flat));
  });

  it('paints forest greener than open ground', () => {
    const mask = new Uint8ClampedArray(N * N * 4).fill(255);
    const [r, g] = paint(ground(() => 500), 8, mask)(5, 5);
    expect(g).toBeGreaterThan(r);
  });

  it('finds a lake but not small level patches or slopes', () => {
    const bumpy = (r: number, c: number) => 100 + ((r * 31 + c * 17) % 97) / 10;
    const lake = (r: number, c: number) => r > 100 && r < 130 && c > 100 && c < 130;
    const patch = (r: number, c: number) => r > 20 && r < 26 && c > 20 && c < 26;
    const water = findWater(ground((r, c) => (lake(r, c) ? 99 : patch(r, c) ? 98 : bumpy(r, c))));
    expect(water[115 * N + 115]).toBe(1);
    expect(water[23 * N + 23]).toBe(0);
    expect(water.reduce((a, b) => a + b, 0)).toBe(29 * 29);
  });

  it('rejects lace: level strips joined across a plain', () => {
    const lace = findWater(ground((r, c) => (r % 3 === 0 || c % 3 === 0 ? 50 : 50 + ((r * 7 + c * 13) % 50) / 10 + 1)));
    expect(lace.some(Boolean)).toBe(false);
  });

  it('draws a contour only where a level is crossed', () => {
    const at = paint(ground((r, c) => (c < 128 ? 199 : 201) + ((r + c) % 2) * 0.1), 10);
    expect(sum(at(50, 127))).toBeLessThan(sum(at(50, 60)) - 20);
    expect(contourInterval(6)).toBe(0);
  });
});

it('ships a closed, in-range base map', () => {
  const map = JSON.parse(readFileSync('public/data/basemap.json', 'utf8')) as Basemap;
  for (const ring of [...map.land, ...map.lakes]) {
    expect(ring[0]).toEqual(ring.at(-1));
    expect(ring.every(([lon, lat]) => Math.abs(lon) <= 180 && Math.abs(lat) <= 90)).toBe(true);
  }
  expect(map.places.map((p) => p[0])).toContain('Greenville');
});
