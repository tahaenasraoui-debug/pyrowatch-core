import type { ReactNode } from 'react';
import { ageLabel } from '../lib/data';
import { growth, type Estimate } from '../lib/fireModel';
import type { Fire, Overrides, Replay } from '../lib/types';

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const compass = (deg: number) => COMPASS[Math.round(deg / 45) % 8];
const whole = (n: number) => Math.round(n).toLocaleString('en-US');

const longDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });
/** Counted from the discovery date in local time, 13 July 2021. */
const dayNumber = (r: Replay, i: number) => {
  const start = Date.parse(new Date(Date.parse(r.discoveredUtc) - 7 * 3600_000).toISOString().slice(0, 10));
  return Math.round((Date.parse(r.days[i].date) - start) / 86_400_000) + 1;
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1">
      <dt className="text-faded">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

function Slider(props: {
  label: string;
  unit: string;
  value: number;
  max: number;
  onChange: (n: number) => void;
}) {
  return (
    <label className="block py-1">
      <span className="flex justify-between">
        <span className="text-faded">{props.label}</span>
        <span>
          {props.value.toFixed(0)}
          {props.unit}
        </span>
      </span>
      <input
        type="range"
        className="w-full"
        min={0}
        max={props.max}
        step={1}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </label>
  );
}

interface Props {
  fire: Fire;
  replay: Replay | null;
  estimate: Estimate | null;
  hours: number;
  onHours: (h: number) => void;
  overrides: Overrides;
  onOverrides: (o: Overrides) => void;
  dayIndex: number;
  modelOpen: boolean;
  onModelOpen: (open: boolean) => void;
}

export function Inspector(props: Props) {
  const { fire, replay, estimate: e, hours, onHours, overrides, onOverrides } = props;
  const changed = Object.keys(overrides).length > 0;
  return (
    <div className="space-y-4 p-4 pt-1 text-sm md:pt-4">
      <header>
        <h2 className="text-2xl leading-tight">{replay ? longDate(replay.days[props.dayIndex].date) : fire.name}</h2>
        <p className="mt-1 text-faded">
          {replay
            ? `Day ${dayNumber(replay, props.dayIndex)} of the ${replay.name}`
            : [fire.county && `${fire.county} County`, fire.state].filter(Boolean).join(', ')}
        </p>
      </header>

      <section>
        <dl>
          {replay ? (
            <Row label="Final size">{whole(replay.finalAcres)} acres</Row>
          ) : (
            <>
              <Row label="Size">{fire.acres === null ? 'not reported' : `${whole(fire.acres)} acres`}</Row>
              <Row label="Contained">
                {fire.containedPct === null ? 'not reported' : `${fire.containedPct}%`}
              </Row>
            </>
          )}
          <Row label="Discovered">
            {new Date(fire.discoveredUtc).toLocaleDateString('en-US', {
              dateStyle: 'medium',
              timeZone: replay ? 'America/Los_Angeles' : undefined
            })}
          </Row>
          {fire.reportedUtc && <Row label="Last report">{ageLabel(fire.reportedUtc)}</Row>}
          {fire.heat ? (
            <>
              <Row label={replay ? 'Heat, strongest pass' : 'Heat, latest pass'}>
                {whole(fire.heat.frpMw)} MW
              </Row>
              <Row label={replay ? 'Detections this day' : 'Detections, 24 h'}>
                {whole(fire.heat.detections24h)}
              </Row>
            </>
          ) : (
            <p className="py-1 text-faded">No satellite heat in the last 24 h.</p>
          )}
          {fire.weather && (
            <>
              <Row label={replay ? 'Wind, 3 pm' : 'Wind'}>
                {fire.weather.windMps.toFixed(1)} m/s from {compass(fire.weather.windFromDeg)}
              </Row>
              <Row label={replay ? 'Air, 3 pm' : 'Air'}>
                {fire.weather.tempC.toFixed(0)} °C, {fire.weather.humidityPct}% humidity
              </Row>
            </>
          )}
        </dl>
      </section>

      <details
        className="border-t border-rule pt-3"
        open={props.modelOpen}
        onToggle={(ev) => props.onModelOpen(ev.currentTarget.open)}
      >
        <summary className="cursor-pointer font-semibold text-forest">Model estimate</summary>
        {e ? (
          <>
            <dl>
              <Row label="Fuel">{e.fuelName}</Row>
              {e.burnsOut ? (
                <p className="py-1">Too damp for surface fire to spread.</p>
              ) : (
                <>
                  <Row label="Spread">{((e.spreadMpm * 60) / 1000).toFixed(2)} km/h</Row>
                  <Row label="Flame length">{e.flameM.toFixed(1)} m</Row>
                  <Row label={`New area in ${hours} h`}>{whole(growth(e, hours).hectares * 2.47105)} acres</Row>
                </>
              )}
              {e.pm25Kgs !== null && <Row label="Smoke (PM2.5)">{e.pm25Kgs.toFixed(1)} kg/s</Row>}
            </dl>
            <label className="block py-1">
              <span className="flex justify-between">
                <span className="text-faded">Look ahead</span>
                <span>{hours} h</span>
              </span>
              <input
                type="range"
                className="w-full"
                min={0}
                max={24}
                value={hours}
                onChange={(ev) => onHours(Number(ev.target.value))}
              />
            </label>
            <fieldset className="mt-2 border-t border-rule pt-2">
              <legend className="sr-only">What if conditions were different</legend>
              <p className="font-semibold">What if…</p>
              <Slider label="Wind" unit=" m/s" max={30} value={e.windMps} onChange={(windMps) => onOverrides({ ...overrides, windMps })} />
              <Slider label="Fuel moisture" unit="%" max={40} value={e.moisturePct} onChange={(moisturePct) => onOverrides({ ...overrides, moisturePct })} />
              <Slider label="Slope" unit="°" max={45} value={e.slopeDeg} onChange={(slopeDeg) => onOverrides({ ...overrides, slopeDeg })} />
              {changed && (
                <button className="text-forest underline" onClick={() => onOverrides({})}>
                  Back to real conditions
                </button>
              )}
            </fieldset>
            <p className="mt-2 text-xs text-faded">
              {replay
                ? 'Expect this to read far too low on big days. It covers fire on the ground only, and the largest Dixie runs burned through the treetops.'
                : 'Fire on the ground, from one point, in steady wind blowing upslope. Fires that climb into the trees move faster. Not for safety decisions.'}
            </p>
          </>
        ) : (
          <p className="py-1 text-faded">
            No estimate: fuel, slope or weather is missing here, or the ground does not burn.
          </p>
        )}
      </details>
    </div>
  );
}
