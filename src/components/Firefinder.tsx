import { HISTORIC_LOOKOUT_TOWERS } from '../lib/constants';
import { formatBearingDms, formatCoordinatesHemisphere } from '../lib/geodesy';
import type { TriangulationSolution } from '../lib/types';

interface Props {
  towerIds: [string, string];
  onTowers: (ids: [string, string]) => void;
  bearings: [number, number];
  aim: number | null; // null: locked onto the selected fire
  onAim: (deg: number | null) => void;
  fix: TriangulationSolution | null;
  onGoToFix: () => void;
}

export function Firefinder({ towerIds, onTowers, bearings, aim, onAim, fix, onGoToFix }: Props) {
  const towerSelect = (i: 0 | 1, label: string) => (
    <label className="block">
      <span className="text-faded">{label}</span>
      <select
        className="mt-1 w-full border border-rule bg-paper p-1.5"
        value={towerIds[i]}
        onChange={(e) =>
          onTowers(i === 0 ? [e.target.value, towerIds[1]] : [towerIds[0], e.target.value])
        }
      >
        {HISTORIC_LOOKOUT_TOWERS.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name} ({t.elevationFt.toLocaleString('en-US')} ft)
          </option>
        ))}
      </select>
      <span>{formatBearingDms(bearings[i])}</span>
    </label>
  );

  return (
    <div className="space-y-4 p-4 text-sm">
      <h2 className="text-lg font-bold">Osborne Firefinder</h2>
      <svg viewBox="0 0 200 200" className="mx-auto block w-56" role="img" aria-label={`Sight set to ${formatBearingDms(bearings[0])}`}>
        <circle cx="100" cy="100" r="96" fill="none" stroke="currentColor" strokeWidth="1.5" />
        {Array.from({ length: 72 }, (_, i) => (
          <line
            key={i}
            x1="100"
            x2="100"
            y1="4"
            y2={i % 6 === 0 ? 18 : i % 2 === 0 ? 13 : 9}
            stroke="currentColor"
            strokeWidth={i % 6 === 0 ? 1.5 : 0.7}
            transform={`rotate(${i * 5} 100 100)`}
          />
        ))}
        {['N', 'E', 'S', 'W'].map((l, i) => (
          <text key={l} x={100 + 70 * Math.sin((i * Math.PI) / 2)} y={105 - 70 * Math.cos((i * Math.PI) / 2)} textAnchor="middle" fontSize="14" fontWeight="bold" fill="currentColor">
            {l}
          </text>
        ))}
        <g transform={`rotate(${bearings[0]} 100 100)`} className="text-fire">
          <line x1="100" y1="22" x2="100" y2="180" stroke="currentColor" strokeWidth="2" />
          <polygon points="100,10 95,24 105,24" fill="currentColor" />
        </g>
        <circle cx="100" cy="100" r="4" fill="currentColor" />
      </svg>

      <label className="block">
        <span className="text-faded">Turn the sight</span>
        <input type="range" className="w-full" min={0} max={359.5} step={0.5} value={bearings[0]} onChange={(e) => onAim(Number(e.target.value))} />
      </label>
      {aim !== null && (
        <button className="text-forest underline" onClick={() => onAim(null)}>
          Aim at the selected fire
        </button>
      )}
      {towerSelect(0, 'First lookout')}
      {towerSelect(1, 'Second lookout')}
      {fix ? (
        <p>
          The lines cross at {formatCoordinatesHemisphere(fix.lat, fix.lon, 3)}, ±{fix.errorRadiusKm} km.{' '}
          <button className="text-forest underline" onClick={onGoToFix}>
            Show on map
          </button>
        </p>
      ) : (
        <p className="text-faded">These two sightlines do not cross.</p>
      )}
    </div>
  );
}
