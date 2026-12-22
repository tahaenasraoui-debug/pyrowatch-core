import type { Replay } from '../lib/types';

interface Props {
  replay: Replay;
  dayIndex: number;
  running: boolean;
  onDay: (i: number) => void;
  onTogglePlay: () => void;
}

const dayLabel = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });

/** The scrubber is also the chart: one bar per day, as tall as that day's detections. */
export function Timeline({ replay, dayIndex, running, onDay, onTogglePlay }: Props) {
  const { days } = replay;
  const max = days.reduce((m, d) => Math.max(m, d.detections), 0);
  const day = days[dayIndex];
  return (
    <div className="flex items-stretch gap-4">
      <button
        className="w-20 shrink-0 self-center rounded-sm bg-forest py-2.5 font-semibold text-paper hover:bg-ink"
        onClick={onTogglePlay}
      >
        {running ? 'Pause' : 'Play'}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex justify-between text-xs text-faded">
          <span>Satellite detections per day</span>
          <span className="hidden sm:inline">peak {max.toLocaleString('en-US')}</span>
        </div>
        <div className="relative mt-1 h-11 rounded-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-forest">
          <svg viewBox={`0 0 ${days.length} 44`} preserveAspectRatio="none" className="h-full w-full" aria-hidden="true">
            {days.map((d, i) => {
              const h = Math.max(1, (d.detections / max) * 44);
              return (
                <rect
                  key={d.date}
                  x={i + 0.1}
                  width={0.8}
                  y={44 - h}
                  height={h}
                  className={i === dayIndex ? 'fill-fire' : i < dayIndex ? 'fill-scar' : 'fill-rule'}
                />
              );
            })}
          </svg>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 w-px bg-fire"
            style={{ left: `${((dayIndex + 0.5) / days.length) * 100}%` }}
          />
          <input
            type="range"
            aria-label="Day of the fire"
            aria-valuetext={dayLabel(day.date, { dateStyle: 'long' })}
            className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
            min={0}
            max={days.length - 1}
            value={dayIndex}
            onChange={(e) => onDay(Number(e.target.value))}
          />
        </div>
        <div className="mt-1 flex justify-between text-xs text-faded">
          <span>{dayLabel(days[0].date, { month: 'short', day: 'numeric' })}</span>
          <span>{dayLabel(days[days.length - 1].date, { month: 'short', day: 'numeric' })}</span>
        </div>
      </div>
    </div>
  );
}
