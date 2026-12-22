import { useState } from 'react';
import { LOOKOUTS } from '../lib/constants';
import {
  formatBearingDms,
  formatCoordinatesHemisphere,
  haversineDistanceKm
} from '../lib/geodesy';
import type { Basemap, Fire, LookoutTower, Replay, TriangulationSolution } from '../lib/types';
import { MapCanvas } from './MapCanvas';

type Pair<T> = [T, T];
interface Props {
  towers: Pair<LookoutTower>;
  onTowers: (ids: Pair<string>) => void;
  bearings: Pair<number>;
  aimed: boolean; // true while both sights follow the hottest detection
  onAim: (i: 0 | 1, deg: number) => void;
  onAimAtFire: () => void;
  fix: TriangulationSolution | null;
  target: Fire;
  replay: Replay;
  dayIndex: number;
  basemap: Basemap | null;
}

const ignore = () => {};
const km = (x: number) => `${x.toFixed(x < 10 ? 1 : 0)} km`;

export function Firefinder(props: Props) {
  const { towers, bearings, onAim, fix, target, replay, dayIndex } = props;
  const [active, setActive] = useState<0 | 1>(0);
  const tower = towers[active];
  const bearing = bearings[active];
  const burned = tower.burned && replay.days[dayIndex].date >= tower.burned;

  return (
    <div className="space-y-3 p-4 pt-1 text-sm md:pt-4">
      <h2 className="text-lg">Osborne Firefinder</h2>
      <div className="grid grid-cols-2 gap-1" role="group" aria-label="Lookout">
        {towers.map((t, i) => (
          <button
            key={i}
            aria-pressed={active === i}
            onClick={() => setActive(i as 0 | 1)}
            className={`rounded-sm px-2 py-1.5 text-left ${active === i ? 'bg-forest text-paper' : 'text-forest hover:bg-rule/40'}`}
          >
            <span className="block font-semibold">{t.name}</span>
            {formatBearingDms(bearings[i])}
          </button>
        ))}
      </div>

      <Dial {...props} tower={tower} bearing={bearing} onTurn={(deg) => onAim(active, deg)} />

      <div className="flex items-center justify-center gap-3">
        <button aria-label="Turn left a tenth of a degree" className="size-9 rounded-sm text-xl text-forest hover:bg-rule/40" onClick={() => onAim(active, bearing - 0.1)}>
          −
        </button>
        <output className="w-32 text-center font-sign text-2xl font-bold">{formatBearingDms(bearing)}</output>
        <button aria-label="Turn right a tenth of a degree" className="size-9 rounded-sm text-xl text-forest hover:bg-rule/40" onClick={() => onAim(active, bearing + 0.1)}>
          +
        </button>
      </div>

      <div aria-live="polite">
        {!fix ? (
          <p>These two sightlines do not cross.</p>
        ) : props.aimed ? (
          <p>
            Both sights are on the day’s hottest satellite detection,{' '}
            {formatCoordinatesHemisphere(target.lat, target.lon, 3)}. Turn one to take your own bearing.
          </p>
        ) : (
          <p>
            The lines cross <b>{km(haversineDistanceKm(fix.lat, fix.lon, target.lat, target.lon))}</b> from the
            day’s hottest satellite detection.{' '}
            <button className="text-forest underline" onClick={props.onAimAtFire}>
              Aim both at it
            </button>
          </p>
        )}
        {fix && (
          <p className="mt-1 text-faded">
            {fix.halfDegreeErrorKm === null
              ? 'The lines are almost parallel, so a small error in either reading moves the crossing a long way.'
              : `If each reading were half a degree off, the crossing could move ${km(fix.halfDegreeErrorKm)}.`}
          </p>
        )}
      </div>
      {burned && (
        <p className="border-t border-rule pt-3">
          <b>This lookout burned down in the Dixie Fire.</b> Satellites first saw heat here on August 5.
        </p>
      )}

      <label className="flex items-center justify-between gap-3 border-t border-rule pt-3">
        <span className="shrink-0 text-faded">Change lookout</span>
        <select
          className="min-w-0 rounded-sm border border-rule bg-paper p-1.5"
          value={tower.id}
          onChange={(e) =>
            props.onTowers(active === 0 ? [e.target.value, towers[1].id] : [towers[0].id, e.target.value])
          }
        >
          {LOOKOUTS.map((t) => (
            <option key={t.id} value={t.id} disabled={t.id === towers[1 - active].id}>
              {t.name} ({t.elevationFt.toLocaleString('en-US')} ft)
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

const ticks = (every: number, length: number) => {
  let d = '';
  for (let a = 0; a < 360; a += every) {
    const [s, c] = [Math.sin((a * Math.PI) / 180), Math.cos((a * Math.PI) / 180)];
    d += `M${(200 + 156 * s).toFixed(1)} ${(200 - 156 * c).toFixed(1)}L${(200 + (156 + length) * s).toFixed(1)} ${(200 - (156 + length) * c).toFixed(1)}`;
  }
  return d;
};
const TICKS = { one: ticks(1, 5), five: ticks(5, 9), ten: ticks(10, 14) };
const COMPASS: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };

/** As on the real instrument: a map centred on the lookout, a fixed degree ring, and a sight that turns. */
function Dial(props: Props & { tower: LookoutTower; bearing: number; onTurn: (deg: number) => void }) {
  const { tower, bearing, onTurn, target } = props;
  const away = haversineDistanceKm(tower.latitude, tower.longitude, target.lat, target.lon);
  const rangeKm = Math.max(22, Math.min(90, away * 1.3));
  const zoom = Math.log2((40075 * Math.cos((tower.latitude * Math.PI) / 180) * 125) / (rangeKm * 256));

  const turnTo = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const deg = Math.atan2(e.clientX - r.left - r.width / 2, r.top + r.height / 2 - e.clientY);
    onTurn((deg * 180) / Math.PI);
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={`Sight at ${tower.name}`}
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={Math.round(bearing * 10) / 10}
      aria-valuetext={formatBearingDms(bearing)}
      className="relative mx-auto aspect-square w-[min(100%,40dvh)] md:w-[min(100%,34dvh)] cursor-grab touch-none rounded-full select-none active:cursor-grabbing"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        turnTo(e);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && turnTo(e)}
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
        if (!by) return;
        e.preventDefault();
        onTurn(bearing + by * (e.shiftKey ? 5 : 0.1));
      }}
    >
      <div className="pointer-events-none absolute inset-[11%] overflow-hidden rounded-full" aria-hidden="true">
        <MapCanvas
          camera={{ lat: tower.latitude, lon: tower.longitude, zoom }}
          onCamera={ignore}
          basemap={props.basemap}
          fires={[target]}
          selected={null}
          onSelect={ignore}
          estimate={null}
          hours={0}
          cells={[]}
          replay={props.replay}
          dayIndex={props.dayIndex}
          sightlines={[]}
          fix={null}
        />
      </div>
      <svg viewBox="0 0 400 400" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
        <circle cx="200" cy="200" r="177" fill="none" strokeWidth="42" className="stroke-paper" />
        <circle cx="200" cy="200" r="156" fill="none" strokeWidth="1.5" className="stroke-ink" />
        <circle cx="200" cy="200" r="198" fill="none" strokeWidth="2.5" className="stroke-ink" />
        <path d={TICKS.one} strokeWidth="0.7" className="stroke-ink" />
        <path d={TICKS.five} strokeWidth="1" className="stroke-ink" />
        <path d={TICKS.ten} strokeWidth="1.6" className="stroke-ink" />
        {Array.from({ length: 12 }, (_, i) => i * 30).map((a) => (
          <text
            key={a}
            x="200"
            y="24"
            textAnchor="middle"
            transform={`rotate(${a} 200 200)`}
            className={`fill-ink font-sign ${COMPASS[a] ? 'text-[19px] font-extrabold' : 'text-[14px] font-semibold'}`}
          >
            {COMPASS[a] ?? a}
          </text>
        ))}
        {/* The sight: an open frame with a hair at the front, a peep slot at the back. */}
        <g transform={`rotate(${bearing} 200 200)`}>
          <line x1="200" x2="200" y1="30" y2="370" strokeWidth="5" className="stroke-paper/80" />
          <line x1="200" x2="200" y1="30" y2="370" strokeWidth="1.8" className="stroke-ink" />
          <path d="M188 52V28H212V52" fill="none" strokeWidth="4" className="stroke-forest" />
          <path d="M186 352H214V374H186Z" className="fill-forest" />
          <path d="M200 355V371" strokeWidth="3" className="stroke-paper" />
        </g>
      </svg>
    </div>
  );
}
