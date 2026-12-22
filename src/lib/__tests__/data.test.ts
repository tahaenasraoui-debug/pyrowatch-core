import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ageLabel, isLiveData, loadLive, replayFire } from '../data';
import { estimate, FUEL_MODELS } from '../fireModel';
import type { LiveData, Replay } from '../types';

const read = (n: string) => JSON.parse(readFileSync(`public/data/${n}`, 'utf8'));
const replay = read('dixie.json') as Replay;
const live = read('live.json') as LiveData;

describe('shipped data', () => {
  it('replays the Dixie Fire day by day', () => {
    expect(replay.finalAcres).toBe(963309);
    expect(replay.days.length).toBeGreaterThan(80);
    expect(replay.days.reduce((s, d) => s + d.detections, 0)).toBe(replay.detections.length);
    const dates = replay.days.map((d) => d.date);
    expect(dates).toEqual([...dates].sort());
    expect(replay.detections.every(([, , i]) => i >= 0 && i < replay.days.length)).toBe(true);
  });

  it('leaves out the neighbouring Sugar Fire', () => {
    const early = replay.detections.filter(([, lon, i]) => lon > -120.5 && replay.days[i].date < '2021-08-17');
    expect(early).toEqual([]);
  });

  it('gives every replay day a finite estimate', () => {
    replay.days.forEach((_, i) => {
      const e = estimate(replayFire(replay, i));
      expect(e && Number.isFinite(e.spreadMpm)).toBe(true);
    });
  });

  it('has valid live fires, with unique ids and known fuel models', () => {
    expect(isLiveData(live)).toBe(true);
    expect(new Set(live.fires.map((f) => f.id)).size).toBe(live.fires.length);
    for (const f of live.fires) expect(f.fuelModel === null || f.fuelModel in FUEL_MODELS).toBe(true);
  });
});

describe('loadLive', () => {
  afterEach(() => vi.unstubAllGlobals());
  const ok = (body: unknown) => ({ ok: true, json: async () => body });

  it('falls back to the shipped copy when the newest is missing or malformed', async () => {
    for (const first of [{ ok: false, status: 404 }, ok({ fires: 'nope' })]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(ok(live)));
      expect((await loadLive()).generatedUtc).toBe(live.generatedUtc);
    }
  });

  it('fails loudly when neither works', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(loadLive()).rejects.toThrow('could not be loaded');
  });
});

it('labels data age', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  expect(ageLabel('2026-12-22T11:30:00Z', now)).toBe('30 min ago');
  expect(ageLabel('2026-12-22T06:00:00Z', now)).toBe('6 h ago');
  expect(ageLabel('2026-12-12T12:00:00Z', now)).toBe('10 days ago');
});
