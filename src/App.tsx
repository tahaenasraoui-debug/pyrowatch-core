import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, FireList, ImportDialog } from './components/Dialogs';
import { Firefinder } from './components/Firefinder';
import { Inspector } from './components/Inspector';
import { MapCanvas } from './components/MapCanvas';
import { Sheet } from './components/Sheet';
import { Timeline } from './components/Timeline';
import { LOOKOUTS } from './lib/constants';
import { ageLabel, loadBasemap, loadLive, loadReplay, replayFire } from './lib/data';
import { firesToCsv, firesToGeoJson } from './lib/exchange';
import { estimate } from './lib/fireModel';
import { computeAzimuthBearing, computeTriangulation } from './lib/geodesy';
import { fit, scaleBar, type Camera } from './lib/projection';
import type { Basemap, Fire, HeatCell, LiveData, LookoutTower, Overrides, Replay } from './lib/types';

type Mode = 'replay' | 'live';
type Open = 'list' | 'import' | 'help' | null;

const VIEWS = {
  replay: { west: -121.72, east: -120.18, south: 39.8, north: 40.82 },
  live: { west: -125, east: -67, south: 24.5, north: 49.5 }
};
/** Height of the header and timeline on a phone. The panel covers half of what is left. */
const PHONE_BARS_PX = 185;
/** Shows the whole area in the part of the map that no panel covers. */
const viewOf = (mode: Mode): Camera => {
  const { innerWidth: w, innerHeight: h } = window;
  return w >= 768
    ? fit(VIEWS[mode], w, h, { left: 24, right: 336, top: 84, bottom: 150 })
    : fit(VIEWS[mode], w, h - PHONE_BARS_PX, { left: 8, right: 8, top: 8, bottom: (h - PHONE_BARS_PX) / 2 + 8 });
};
const DAY_MS = 450;
const NO_FIRES: Fire[] = [];
const NO_CELLS: HeatCell[] = [];

const COMMANDS: Array<[string, string]> = [
  [':dixie', 'replay the 2021 Dixie Fire'],
  [':live', 'show fires burning now'],
  [':fires', 'list and search fires'],
  [':firefinder', 'open or close the Osborne Firefinder'],
  [':import', 'add your own heat detections'],
  [':w csv', 'save the fires on screen as CSV'],
  [':w geojson', 'save the fires on screen as GeoJSON']
];

function save(name: string, type: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function App() {
  const [mode, setMode] = useState<Mode>('replay');
  const [replay, setReplay] = useState<Replay | null>(null);
  const [basemap, setBasemap] = useState<Basemap | null>(null);
  const [live, setLive] = useState<LiveData | null>(null);
  const [failed, setFailed] = useState<Record<Mode, boolean>>({ replay: false, live: false });
  const [imported, setImported] = useState<HeatCell[]>([]);

  const [dayIndex, setDayIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hours, setHours] = useState(6);
  const [overrides, setOverrides] = useState<Overrides>({});
  const [camera, setCamera] = useState<Camera>(() => viewOf('replay'));

  const [open, setOpen] = useState<Open>(null);
  const [modelOpen, setModelOpen] = useState(false);
  const [finder, setFinder] = useState(false);
  const [towerIds, setTowerIds] = useState<[string, string]>(['harkness', 'dyer']);
  const [aims, setAims] = useState<[number | null, number | null]>([null, null]); // null: on the fire
  const [command, setCommand] = useState('');
  const [commandOpen, setCommandOpen] = useState(false);
  const [message, setMessage] = useState('');
  const commandRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadReplay().then(
      (r) => {
        setReplay(r);
        // Open on the biggest day; Play starts from the beginning.
        setDayIndex(r.days.reduce((best, d, i) => (d.detections > r.days[best].detections ? i : best), 0));
      },
      () => setFailed((f) => ({ ...f, replay: true }))
    );
    loadBasemap().then(setBasemap, () => console.warn('Coastlines could not be loaded.'));
    loadLive().then(setLive, () => setFailed((f) => ({ ...f, live: true })));
  }, []);

  const lastDay = (replay?.days.length ?? 1) - 1;
  const running = playing && mode === 'replay' && dayIndex < lastDay;
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => setDayIndex((d) => d + 1), DAY_MS);
    return () => clearTimeout(t);
  }, [running, dayIndex]);

  const fires = useMemo(() => {
    if (mode === 'live') return live?.fires ?? NO_FIRES;
    return replay ? [replayFire(replay, dayIndex)] : NO_FIRES;
  }, [mode, live, replay, dayIndex]);
  const selected = fires.find((f) => f.id === selectedId) ?? fires[0] ?? null;
  const model = useMemo(() => (selected ? estimate(selected, overrides) : null), [selected, overrides]);
  const cells = useMemo(
    () => (mode === 'live' ? [...(live?.cells ?? NO_CELLS), ...imported] : imported),
    [mode, live, imported]
  );

  const select = useCallback((id: string) => {
    setSelectedId(id);
    setOverrides({});
  }, []);
  const goTo = useCallback(
    (f: Fire) => {
      select(f.id);
      setCamera((c) => ({ lat: f.lat, lon: f.lon, zoom: Math.max(c.zoom, 7) }));
    },
    [select]
  );
  const switchMode = useCallback((next: Mode) => {
    setMode(next);
    setPlaying(false);
    setOverrides({});
    setCamera(viewOf(next));
    if (next === 'live') setFinder(false);
  }, []);
  /** The lookouts stand around the Dixie Fire, so the Firefinder always works on the replay. */
  const toggleFinder = () => {
    if (!finder && mode === 'live') switchMode('replay');
    setFinder(!finder);
  };
  const togglePlay = useCallback(() => {
    if (mode !== 'replay') return;
    if (!running && dayIndex >= lastDay) setDayIndex(0);
    setPlaying(!running);
  }, [mode, running, dayIndex, lastDay]);

  const towers = towerIds.map((id) => LOOKOUTS.find((t) => t.id === id)!) as [LookoutTower, LookoutTower];
  const bearingOf = (i: 0 | 1) =>
    aims[i] ?? (selected ? computeAzimuthBearing(towers[i].latitude, towers[i].longitude, selected.lat, selected.lon) : 0);
  const bearings: [number, number] = [bearingOf(0), bearingOf(1)];
  const fix = finder ? computeTriangulation(towers[0], bearings[0], towers[1], bearings[1]) : null;

  const run = (raw: string) => {
    const c = raw.trim().replace(/^:/, '').toLowerCase();
    setMessage('');
    if (c === 'dixie') switchMode('replay');
    else if (c === 'live') switchMode('live');
    else if (c === 'fires') setOpen('list');
    else if (c === 'firefinder') toggleFinder();
    else if (c === 'import') setOpen('import');
    else if (c === 'help' || c === 'h') setOpen('help');
    else if (c === 'w' || c === 'w csv') save('pyrowatch-fires.csv', 'text/csv', firesToCsv(fires));
    else if (c === 'w geojson') save('pyrowatch-fires.geojson', 'application/geo+json', firesToGeoJson(fires));
    else if (c) setMessage(`Unknown command “${c}”. Try :help`);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (open || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (e.key === ' ' && /^(BUTTON|SUMMARY|A)$/.test(el.tagName)) return;
      const step = (by: number) => {
        if (mode === 'replay') {
          setPlaying(false);
          setDayIndex((d) => Math.max(0, Math.min(lastDay, d + by)));
        } else if (fires.length && selected) {
          goTo(fires[(fires.indexOf(selected) + by + fires.length) % fires.length]);
        }
      };
      if (e.key === 'j') step(1);
      else if (e.key === 'k') step(-1);
      else if (e.key === '/') setOpen('list');
      else if (e.key === ' ') togglePlay();
      else if (e.key === ':') commandRef.current?.focus();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, mode, fires, selected, lastDay, goTo, togglePlay]);

  const scale = scaleBar(camera, 110);
  const modeButton = (m: Mode, label: string) => (
    <button
      aria-pressed={mode === m}
      onClick={() => switchMode(m)}
      className={`rounded-sm px-3 py-1.5 font-semibold ${mode === m ? 'bg-forest text-paper' : 'text-forest hover:bg-rule/40'}`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex h-dvh flex-col md:block">
      <div className="relative min-h-0 flex-1 md:absolute md:inset-0">
        <MapCanvas
          camera={camera}
          onCamera={setCamera}
          basemap={basemap}
          fires={fires}
          selected={selected}
          onSelect={select}
          estimate={modelOpen && !finder ? model : null}
          hours={hours}
          cells={cells}
          replay={mode === 'replay' ? replay : null}
          dayIndex={dayIndex}
          sightlines={
            finder ? towers.map((t, i) => ({ lat: t.latitude, lon: t.longitude, bearing: bearings[i] })) : []
          }
          fix={fix}
        />
        {failed[mode] && (
          <p role="alert" className="sheet absolute inset-x-4 top-4 border-fire p-3 text-sm md:top-24 md:right-auto md:w-96">
            {mode === 'live' ? 'Live fire data' : 'The Dixie Fire replay'} could not be loaded. Check your
            connection and reload.
          </p>
        )}
        <Sheet key={finder ? 'finder' : 'fire'} start={finder ? 'full' : 'half'} wide={finder}>
          {finder && selected && replay ? (
            <Firefinder
              towers={towers}
              onTowers={(ids) => {
                setTowerIds(ids);
                setAims([null, null]);
              }}
              bearings={bearings}
              aimed={aims[0] === null && aims[1] === null}
              onAim={(i, deg) => {
                const turned = (deg + 360) % 360;
                setAims(i === 0 ? [turned, aims[1]] : [aims[0], turned]);
              }}
              onAimAtFire={() => setAims([null, null])}
              fix={fix}
              target={selected}
              replay={replay}
              dayIndex={dayIndex}
              basemap={basemap}
            />
          ) : (
            selected && (
              <Inspector
                key={selected.id}
                fire={selected}
                replay={mode === 'replay' ? replay : null}
                dayIndex={dayIndex}
                estimate={model}
                hours={hours}
                onHours={setHours}
                overrides={overrides}
                onOverrides={setOverrides}
                modelOpen={modelOpen}
                onModelOpen={setModelOpen}
              />
            )
          )}
        </Sheet>
      </div>

      <header className="sheet order-first flex flex-wrap items-center gap-x-5 gap-y-2 border-b px-4 py-2 text-sm md:absolute md:top-4 md:left-4">
        <h1 className="text-xl">PyroWatch</h1>
        <div className="flex gap-1">
          {modeButton('replay', 'Dixie Fire, 2021')}
          {modeButton('live', 'Live now')}
        </div>
        <nav className="flex gap-4 font-medium text-forest">
          <button className="hover:underline" onClick={() => setOpen('list')}>
            Fires
          </button>
          <button className="hover:underline" onClick={toggleFinder} aria-pressed={finder}>
            Firefinder
          </button>
          <button className="hover:underline" onClick={() => setOpen('help')}>
            Help
          </button>
        </nav>
      </header>


      <footer className="sheet border-t px-4 py-3 text-sm md:absolute md:inset-x-4 md:bottom-4">
        {mode === 'replay' && replay && (
          <Timeline
            replay={replay}
            dayIndex={dayIndex}
            running={running}
            onTogglePlay={togglePlay}
            onDay={(i) => {
              setPlaying(false);
              setDayIndex(i);
            }}
          />
        )}
        {mode === 'live' && live && (
          <p>
            <b>{live.fires.length} open US wildfires.</b> Updated {ageLabel(live.generatedUtc)}. Red squares are
            satellite heat: fires, but also gas flares and volcanoes.
          </p>
        )}
        <form
          className={commandOpen || message ? 'mt-2 flex items-center gap-3' : 'sr-only'}
          onSubmit={(e) => {
            e.preventDefault();
            run(command);
            setCommand('');
            commandRef.current?.blur();
          }}
        >
          <input
            ref={commandRef}
            aria-label="Command"
            className="w-56 border-b border-rule bg-transparent py-1"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            onFocus={() => {
              setCommandOpen(true);
              setCommand(':');
            }}
            onBlur={() => {
              setCommandOpen(false);
              setCommand('');
            }}
            onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()}
          />
          <p role="status" className="text-fire">
            {message}
          </p>
        </form>
      </footer>

      <div
        aria-hidden="true"
        className={`pointer-events-none hidden text-xs font-medium md:absolute md:right-5 md:bottom-34 ${commandOpen || message ? '' : 'md:block'}`}
        style={{ width: scale.px }}
      >
        <span>{scale.km} km</span>
        <div className="h-1.5 border-x-2 border-b-2 border-ink" />
      </div>

      {open === 'list' && (
        <FireList
          fires={live?.fires ?? NO_FIRES}
          onClose={() => setOpen(null)}
          onPick={(f) => {
            if (mode !== 'live') switchMode('live');
            goTo(f);
            setOpen(null);
          }}
        />
      )}
      {open === 'import' && (
        <ImportDialog
          onClose={() => setOpen(null)}
          onImport={(c) => {
            setImported((old) => [...old, ...c]);
            setCamera((cam) => ({ ...cam, lat: c[0][0], lon: c[0][1] }));
            setOpen(null);
          }}
        />
      )}
      {open === 'help' && (
        <Dialog title="Help" onClose={() => setOpen(null)}>
          <p>
            <b>j</b> and <b>k</b> step through days or fires, <b>space</b> plays the replay, <b>/</b> searches,{' '}
            <b>:</b> starts a command.
          </p>
          <ul className="my-3">
            {COMMANDS.map(([c, what]) => (
              <li key={c}>
                <b>{c}</b>: {what}
              </li>
            ))}
          </ul>
          <p>
            Solid marks are observations. Dashed lines are model estimates: red for fire spread, black for
            smoke drift. They appear when you open “Model estimate”.
          </p>
          <p className="mt-3 text-faded">
            Heat: NASA FIRMS (VIIRS). US fires and perimeters: National Interagency Fire Center. Weather:
            Open-Meteo. Fuel and slope: LANDFIRE. Terrain: Terrain Tiles on AWS (Mapzen, USGS and others).
            Forest: tree cover in 2000, Hansen/UMD/Google/USGS/NASA through Global Forest Watch. Coastlines:
            Natural Earth. Towns: GeoNames. Lookouts: firelookout.org.
          </p>
        </Dialog>
      )}
    </div>
  );
}
