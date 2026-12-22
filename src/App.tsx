import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, FireList, ImportDialog } from './components/Dialogs';
import { Firefinder } from './components/Firefinder';
import { Inspector } from './components/Inspector';
import { MapCanvas, type Camera } from './components/MapCanvas';
import { HISTORIC_LOOKOUT_TOWERS } from './lib/constants';
import { ageLabel, loadLive, loadReplay, replayFire } from './lib/data';
import { firesToCsv, firesToGeoJson } from './lib/exchange';
import { estimate } from './lib/fireModel';
import { computeAzimuthBearing, computeTriangulation } from './lib/geodesy';
import type { Fire, HeatCell, LiveData, Overrides, Replay } from './lib/types';

type Mode = 'replay' | 'live';
type Open = 'list' | 'import' | 'help' | null;

const DIXIE_VIEW: Camera = { lat: 40.25, lon: -121.1, zoom: 9 };
const US_VIEW: Camera = { lat: 39, lon: -98, zoom: 4 };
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
  const [live, setLive] = useState<LiveData | null>(null);
  const [failed, setFailed] = useState<Record<Mode, boolean>>({ replay: false, live: false });
  const [imported, setImported] = useState<HeatCell[]>([]);

  const [dayIndex, setDayIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hours, setHours] = useState(6);
  const [overrides, setOverrides] = useState<Overrides>({});
  const [camera, setCamera] = useState<Camera>(DIXIE_VIEW);

  const [open, setOpen] = useState<Open>(null);
  const [finder, setFinder] = useState(false);
  const [towerIds, setTowerIds] = useState<[string, string]>(['TWR-SIERRA-BUTTES', 'TWR-TAMALPAIS']);
  const [aim, setAim] = useState<number | null>(null);
  const [command, setCommand] = useState('');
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
    setCamera(next === 'live' ? US_VIEW : DIXIE_VIEW);
  }, []);
  const togglePlay = useCallback(() => {
    if (mode !== 'replay') return;
    if (!running && dayIndex >= lastDay) setDayIndex(0);
    setPlaying(!running);
  }, [mode, running, dayIndex, lastDay]);

  const towers = towerIds.map((id) => HISTORIC_LOOKOUT_TOWERS.find((t) => t.id === id)!);
  const bearingTo = (i: number) =>
    selected ? computeAzimuthBearing(towers[i].latitude, towers[i].longitude, selected.lat, selected.lon) : 0;
  const bearings: [number, number] = [aim ?? bearingTo(0), bearingTo(1)];
  const fix =
    finder && towerIds[0] !== towerIds[1]
      ? computeTriangulation(towers[0], bearings[0], towers[1], bearings[1])
      : null;

  const run = (raw: string) => {
    const c = raw.trim().replace(/^:/, '').toLowerCase();
    setMessage('');
    if (c === 'dixie') switchMode('replay');
    else if (c === 'live') switchMode('live');
    else if (c === 'fires') setOpen('list');
    else if (c === 'firefinder') setFinder((v) => !v);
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

  const day = replay?.days[dayIndex];
  const modeButton = (m: Mode, label: string) => (
    <button
      aria-pressed={mode === m}
      onClick={() => switchMode(m)}
      className={`px-3 py-1.5 ${mode === m ? 'bg-forest text-paper' : 'text-forest'}`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-rule px-4 py-2 text-sm">
        <h1 className="text-base font-bold">PyroWatch</h1>
        <div className="flex border border-forest">
          {modeButton('replay', 'Dixie Fire, 2021')}
          {modeButton('live', 'Live now')}
        </div>
        {mode === 'live' && live && (
          <p className="text-faded">
            {live.fires.length} open US wildfires. Updated {ageLabel(live.generatedUtc)}.
          </p>
        )}
        <nav className="ml-auto flex gap-4 text-forest underline">
          <button onClick={() => setOpen('list')}>Fires</button>
          <button onClick={() => setFinder((v) => !v)} aria-pressed={finder}>
            Firefinder
          </button>
          <button onClick={() => setOpen('help')}>Help</button>
        </nav>
      </header>

      <main className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="relative min-h-0 flex-1">
          <MapCanvas
            camera={camera}
            onCamera={setCamera}
            fires={fires}
            selected={selected}
            onSelect={select}
            estimate={model}
            hours={hours}
            cells={cells}
            replay={mode === 'replay' ? replay : null}
            dayIndex={dayIndex}
            sightlines={
              finder
                ? towers.map((t, i) => ({ lat: t.latitude, lon: t.longitude, bearing: bearings[i] }))
                : []
            }
          />
          {failed[mode] && (
            <p role="alert" className="absolute inset-x-4 top-4 border border-fire bg-paper p-3 text-sm">
              {mode === 'live' ? 'Live fire data' : 'The Dixie Fire replay'} could not be loaded. Check your
              connection and reload.
            </p>
          )}
        </div>
        <aside className="h-[45%] shrink-0 overflow-y-auto border-t border-rule md:h-auto md:w-80 md:border-t-0 md:border-l">
          {finder ? (
            <Firefinder
              towerIds={towerIds}
              onTowers={setTowerIds}
              bearings={bearings}
              aim={aim}
              onAim={setAim}
              fix={fix}
              onGoToFix={() => fix && setCamera((c) => ({ ...c, lat: fix.lat, lon: fix.lon }))}
            />
          ) : (
            selected && (
              <Inspector
                key={selected.id}
                fire={selected}
                replay={mode === 'replay' ? replay : null}
                estimate={model}
                hours={hours}
                onHours={setHours}
                overrides={overrides}
                onOverrides={setOverrides}
              />
            )
          )}
        </aside>
      </main>

      <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-rule px-4 py-2 text-sm">
        {mode === 'replay' && day && (
          <>
            <button className="w-16 bg-forest px-2 py-1 text-paper" onClick={togglePlay}>
              {running ? 'Pause' : 'Play'}
            </button>
            <input
              type="range"
              aria-label="Day of the fire"
              aria-valuetext={day.date}
              className="min-w-40 flex-1"
              min={0}
              max={lastDay}
              value={dayIndex}
              onChange={(e) => {
                setPlaying(false);
                setDayIndex(Number(e.target.value));
              }}
            />
            <time dateTime={day.date}>
              {new Date(`${day.date}T12:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' })}
            </time>
          </>
        )}
        {mode === 'live' && live && (
          <p className="flex-1 text-faded">
            Small squares are satellite heat detections: fires, but also gas flares and volcanoes.
          </p>
        )}
        <form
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
            placeholder=": command"
            className="w-36 border-b border-rule bg-transparent py-1"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            onFocus={() => setCommand(':')}
            onBlur={() => setCommand('')}
            onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()}
          />
        </form>
        <p role="status" className="text-fire empty:hidden">
          {message}
        </p>
      </footer>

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
            smoke drift.
          </p>
          <p className="mt-3 text-faded">
            Heat: NASA FIRMS (VIIRS). US fires and perimeters: National Interagency Fire Center. Weather:
            Open-Meteo. Fuel and slope: LANDFIRE.
          </p>
        </Dialog>
      )}
    </div>
  );
}
