import { useEffect, useRef, useState, type ReactNode } from 'react';
import { parseDetections } from '../lib/exchange';
import type { Fire, HeatCell } from '../lib/types';

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="m-auto max-h-[80dvh] w-[min(56rem,94vw)] overflow-auto rounded-sm border border-rule bg-paper p-0 text-ink backdrop:bg-ink/40"
    >
      <div className="p-4 text-sm">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <button className="text-forest underline" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** Search box and table in one: the table doubles as the keyboard way to pick a fire. */
export function FireList(props: { fires: Fire[]; onPick: (f: Fire) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const found = props.fires.filter((f) =>
    [f.name, f.county, f.state].some((s) => s?.toLowerCase().includes(q))
  );
  return (
    <Dialog title="Fires" onClose={props.onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (found[0]) props.onPick(found[0]);
        }}
      >
        <input autoFocus aria-label="Search by name, county or state" placeholder="Name, county or state" className="mb-3 w-full border border-rule bg-transparent p-2" value={query} onChange={(e) => setQuery(e.target.value)} />
      </form>
      <table className="w-full text-left">
        <thead className="text-faded">
          <tr>
            <th className="py-1 font-normal">Name</th>
            <th className="font-normal">State</th>
            <th className="text-right font-normal">Acres</th>
            <th className="text-right font-normal">Contained</th>
          </tr>
        </thead>
        <tbody>
          {found.map((f) => (
            <tr key={f.id} className="border-t border-rule">
              <td>
                <button className="py-1.5 text-left text-forest underline" onClick={() => props.onPick(f)}>
                  {f.name}
                </button>
              </td>
              <td>{f.state}</td>
              <td className="text-right">{f.acres?.toLocaleString('en-US') ?? '–'}</td>
              <td className="text-right">{f.containedPct === null ? '–' : `${f.containedPct}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {found.length === 0 && <p className="py-2">No fire matches “{query}”.</p>}
    </Dialog>
  );
}

export function ImportDialog(props: { onImport: (cells: HeatCell[]) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog title="Import heat detections" onClose={props.onClose}>
      <p className="mb-2">Paste a NASA FIRMS CSV or GeoJSON points. It stays in this browser.</p>
      <textarea autoFocus aria-label="CSV or GeoJSON" className="h-48 w-full border border-rule bg-transparent p-2" value={text} onChange={(e) => setText(e.target.value)} />
      {error && (
        <p role="alert" className="text-fire">
          {error}
        </p>
      )}
      <button
        className="mt-2 bg-forest px-3 py-1.5 text-paper"
        onClick={() => {
          try {
            props.onImport(parseDetections(text));
          } catch (err) {
            setError(err instanceof SyntaxError ? 'That is not valid JSON.' : (err as Error).message);
          }
        }}
      >
        Import
      </button>
    </Dialog>
  );
}
