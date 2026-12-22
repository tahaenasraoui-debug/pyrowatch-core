import { useRef, useState, type ReactNode } from 'react';

type Snap = 'peek' | 'half' | 'full';
const HEIGHT: Record<Snap, string> = { peek: '6.5rem', half: '50%', full: '100%' };
const NEXT: Record<Snap, Snap> = { peek: 'half', half: 'full', full: 'peek' };

/** Side panel on wide screens. On phones it is a panel that pulls up over the map. */
export function Sheet({ start, wide, children }: { start: Snap; wide: boolean; children: ReactNode }) {
  const [snap, setSnap] = useState<Snap>(start);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const ref = useRef<HTMLElement>(null);
  const drag = useRef<{ y: number; height: number; moved: boolean } | null>(null);

  const release = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved || !ref.current) return;
    const h = ref.current.offsetHeight;
    const full = ref.current.parentElement!.offsetHeight;
    setSnap(h < full * 0.33 ? 'peek' : h < full * 0.75 ? 'half' : 'full');
    setDragHeight(null);
  };

  return (
    <aside
      ref={ref}
      style={{ '--sheet-h': dragHeight === null ? HEIGHT[snap] : `${dragHeight}px` } as React.CSSProperties}
      className={`sheet absolute inset-x-0 bottom-0 flex h-(--sheet-h) max-h-full flex-col border-t md:inset-x-auto md:top-4 md:right-4 md:bottom-auto md:h-auto md:max-h-[calc(100dvh-11rem)] ${
        dragHeight === null ? 'transition-[height] duration-200 ease-out motion-reduce:transition-none' : ''
      } ${wide ? 'md:w-96' : 'md:w-72'}`}
    >
      <button
        aria-label={snap === 'full' ? 'Shrink panel' : 'Expand panel'}
        className="flex h-7 w-full shrink-0 touch-none items-center justify-center md:hidden"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, height: ref.current!.offsetHeight, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const by = d.y - e.clientY;
          if (!d.moved && Math.abs(by) < 6) return;
          d.moved = true;
          setDragHeight(Math.max(60, d.height + by));
        }}
        onPointerUp={(e) => {
          // A drag ends in a click too; only a plain tap or key press should step the panel.
          if (drag.current?.moved) e.currentTarget.dataset.dragged = 'yes';
          release();
        }}
        onPointerCancel={release}
        onClick={(e) => {
          if (e.currentTarget.dataset.dragged) delete e.currentTarget.dataset.dragged;
          else setSnap(NEXT[snap]);
        }}
      >
        <span className="h-1 w-10 rounded-full bg-rule" />
      </button>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </aside>
  );
}
