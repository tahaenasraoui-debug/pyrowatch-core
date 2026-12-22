import { useEffect, useRef } from 'react';
import { HISTORIC_LOOKOUT_TOWERS, WORLD_LANDMASS_POLYGONS } from '../lib/constants';
import { growth, type Estimate } from '../lib/fireModel';
import { destinationCoordinate } from '../lib/geodesy';
import type { Fire, HeatCell, Replay } from '../lib/types';

export interface Camera {
  lat: number;
  lon: number;
  zoom: number; // web map zoom: the world is 256 * 2^zoom pixels wide
}

interface Props {
  camera: Camera;
  onCamera: (update: (c: Camera) => Camera) => void;
  fires: Fire[];
  selected: Fire | null;
  onSelect: (id: string) => void;
  estimate: Estimate | null;
  hours: number;
  cells: HeatCell[];
  replay: Replay | null;
  dayIndex: number;
  sightlines: Array<{ lat: number; lon: number; bearing: number }>;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 13;
const C = {
  sea: '#cfdcd6', land: '#e6dfc6', coast: '#8d8a70', ink: '#2b2a24', forest: '#35573f',
  fire: '#c8401a', burned: '#8a6a52'
};

const mercY = (lat: number) => {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};
const unmercY = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

function projector(c: Camera, w: number, h: number) {
  const world = 256 * 2 ** c.zoom;
  const cx = (c.lon / 360 + 0.5) * world;
  const cy = mercY(c.lat) * world;
  return {
    to: (lat: number, lon: number): [number, number] => [
      (lon / 360 + 0.5) * world - cx + w / 2,
      mercY(lat) * world - cy + h / 2
    ],
    from: (x: number, y: number) => ({
      lon: ((x + cx - w / 2) / world - 0.5) * 360,
      lat: unmercY((y + cy - h / 2) / world)
    })
  };
}

const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;

export function MapCanvas(props: Props) {
  const { camera, onCamera, fires, onSelect } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; moved: number } | null>(null);
  const latest = useRef(props);

  // Redraw only when something changed or the canvas was resized.
  useEffect(() => {
    latest.current = props;
    if (ref.current) draw(ref.current, props);
  });
  useEffect(() => {
    const canvas = ref.current!;
    const watch = new ResizeObserver(() => draw(canvas, latest.current));
    watch.observe(canvas);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    const canvas = ref.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      onCamera((c) => {
        const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, c.zoom - e.deltaY * 0.003));
        // Keep the point under the cursor in place.
        const under = projector(c, r.width, r.height).from(x, y);
        const [nx, ny] = projector({ ...c, zoom }, r.width, r.height).to(under.lat, under.lon);
        const next = projector({ ...c, zoom }, r.width, r.height).from(
          r.width / 2 + nx - x,
          r.height / 2 + ny - y
        );
        return { lat: next.lat, lon: wrapLon(next.lon), zoom };
      });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [onCamera]);

  return (
    <canvas
      ref={ref}
      role="img"
      aria-label="Map of fires. Use the fire list to select one with the keyboard."
      className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, moved: 0 };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        drag.current = { x: e.clientX, y: e.clientY, moved: d.moved + Math.hypot(dx, dy) };
        const { width, height } = e.currentTarget.getBoundingClientRect();
        onCamera((c) => {
          const p = projector(c, width, height).from(width / 2 - dx, height / 2 - dy);
          return { ...c, lat: Math.max(-80, Math.min(80, p.lat)), lon: wrapLon(p.lon) };
        });
      }}
      onPointerCancel={() => (drag.current = null)}
      onPointerUp={(e) => {
        const clicked = drag.current !== null && drag.current.moved < 6;
        drag.current = null;
        if (!clicked) return;
        const r = e.currentTarget.getBoundingClientRect();
        const { to } = projector(camera, r.width, r.height);
        let best: { id: string; d: number } | null = null;
        for (const f of fires) {
          const [x, y] = to(f.lat, f.lon);
          const d = Math.hypot(e.clientX - r.left - x, e.clientY - r.top - y);
          if (d < 22 && (!best || d < best.d)) best = { id: f.id, d };
        }
        if (best) onSelect(best.id);
      }}
    />
  );
}

function draw(canvas: HTMLCanvasElement, p: Props) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx || w === 0 || h === 0) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const { to } = projector(p.camera, w, h);
  const visible = (x: number, y: number) => x > -20 && x < w + 20 && y > -20 && y < h + 20;
  const path = (points: Array<[number, number]>) => {
    ctx.beginPath();
    for (const [lon, lat] of points) ctx.lineTo(...to(lat, lon));
    ctx.closePath();
  };

  ctx.fillStyle = C.sea;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = C.land;
  ctx.strokeStyle = C.coast;
  ctx.lineWidth = 1;
  for (const land of WORLD_LANDMASS_POLYGONS) {
    path(land.coords);
    ctx.fill();
    ctx.stroke();
  }

  // Unnamed satellite heat, live view only
  ctx.fillStyle = C.fire;
  for (const [lat, lon, mw] of p.cells) {
    const [x, y] = to(lat, lon);
    if (!visible(x, y)) continue;
    ctx.globalAlpha = 0.35;
    const s = Math.min(5, 1.2 + Math.sqrt(mw ?? 0) / 12) * Math.max(1, p.camera.zoom / 4);
    ctx.fillRect(x - s / 2, y - s / 2, s, s);
  }
  ctx.globalAlpha = 1;

  if (p.replay) {
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.55;
    for (const ring of p.replay.perimeter) {
      path(ring);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // A VIIRS pixel is about 375 m across; draw it to scale, never below 1.5 px.
    const size = Math.max(1.5, (256 * 2 ** p.camera.zoom * 0.375) / 40075 / Math.cos((40 * Math.PI) / 180));
    for (const today of [false, true]) {
      ctx.fillStyle = today ? C.fire : C.burned;
      ctx.globalAlpha = today ? 0.9 : 0.3;
      for (const [lat, lon, day] of p.replay.detections) {
        if (today ? day !== p.dayIndex : day >= p.dayIndex) continue;
        const [x, y] = to(lat, lon);
        if (visible(x, y)) ctx.fillRect(x - size / 2, y - size / 2, size, size);
      }
    }
    ctx.globalAlpha = 1;
  }

  // Model output is always dashed; observations are always solid.
  if (p.selected && p.estimate && !p.estimate.burnsOut && p.hours > 0) {
    const e = p.estimate;
    const at = p.selected.heat ?? p.selected;
    const g = growth(e, p.hours);
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.5;

    const reach = e.windMps * 3.6 * p.hours;
    if (p.selected.heat && reach > 0) {
      ctx.strokeStyle = C.ink;
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.moveTo(...to(at.lat, at.lon));
      for (let a = -12; a <= 12; a += 4) {
        const q = destinationCoordinate(at.lat, at.lon, e.windTowardDeg + a, reach);
        ctx.lineTo(...to(q.lat, q.lon));
      }
      ctx.closePath();
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.strokeStyle = C.fire;
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const t = (i / 48) * 2 * Math.PI;
      const along = g.halfLength * Math.cos(t) + (g.forwardKm - g.backKm) / 2;
      const across = g.halfWidth * Math.sin(t);
      const q = destinationCoordinate(
        at.lat,
        at.lon,
        e.windTowardDeg + (Math.atan2(across, along) * 180) / Math.PI,
        Math.hypot(along, across)
      );
      ctx.lineTo(...to(q.lat, q.lon));
    }
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.font = '12px "JetBrains Mono", monospace';
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = C.forest;
  for (const s of p.sightlines) {
    const end = destinationCoordinate(s.lat, s.lon, s.bearing, 300);
    ctx.beginPath();
    ctx.moveTo(...to(s.lat, s.lon));
    ctx.lineTo(...to(end.lat, end.lon));
    ctx.stroke();
  }
  if (p.camera.zoom > 4.5) {
    ctx.fillStyle = C.forest;
    for (const t of HISTORIC_LOOKOUT_TOWERS) {
      const [x, y] = to(t.latitude, t.longitude);
      if (!visible(x, y)) continue;
      ctx.beginPath();
      ctx.moveTo(x, y - 7);
      ctx.lineTo(x + 6, y + 5);
      ctx.lineTo(x - 6, y + 5);
      ctx.fill();
      if (p.camera.zoom > 6) ctx.fillText(t.name, x + 10, y + 4);
    }
  }

  for (const f of p.fires) {
    const [x, y] = to(f.lat, f.lon);
    if (!visible(x, y)) continue;
    const isSelected = f.id === p.selected?.id;
    const r = Math.max(4, Math.min(12, Math.log10((f.acres ?? 100) + 1) * 2.2));
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = f.heat ? C.fire : '#f4eedd';
    ctx.fill();
    ctx.strokeStyle = isSelected ? C.ink : C.fire;
    ctx.lineWidth = isSelected ? 3 : 1.5;
    ctx.stroke();
    if (isSelected) {
      ctx.lineWidth = 4;
      ctx.strokeStyle = C.land;
      ctx.strokeText(f.name, x + r + 6, y + 4);
      ctx.fillStyle = C.ink;
      ctx.fillText(f.name, x + r + 6, y + 4);
    }
  }
}
