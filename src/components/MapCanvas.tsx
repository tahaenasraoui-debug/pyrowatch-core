import { useEffect, useRef } from 'react';
import { LOOKOUTS } from '../lib/constants';
import { growth, type Estimate } from '../lib/fireModel';
import { destinationCoordinate } from '../lib/geodesy';
import { MAX_ZOOM, MIN_ZOOM, projector, wrapLon, type Camera } from '../lib/projection';
import { TerrainTiles, tileZoom, WATER_FROM_ZOOM } from '../lib/terrain';
import type { Basemap, Fire, HeatCell, Replay } from '../lib/types';

interface Props {
  camera: Camera;
  onCamera: (update: (c: Camera) => Camera) => void;
  basemap: Basemap | null;
  fires: Fire[];
  selected: Fire | null;
  onSelect: (id: string) => void;
  estimate: Estimate | null; // null hides the model overlay
  hours: number;
  cells: HeatCell[];
  replay: Replay | null;
  dayIndex: number;
  sightlines: Array<{ lat: number; lon: number; bearing: number }>;
  fix: { lat: number; lon: number } | null; // where the sightlines cross
}

const C = {
  sea: '#c5d8d3', shore: '#6f9492', land: '#eee5c9', paper: '#f6f1e1', ink: '#26261f',
  border: '#7d7359', forest: '#27492f', fire: '#d4380d', hot: '#ff8a1f', scar: '#3d2a20'
};
const LABEL_FONT = '"Public Sans Variable", sans-serif';

/** Lakes smaller than this many pixels only add specks. */
const MIN_LAKE_SIZE = 9;

/** The longer side of a shape on screen, in pixels. */
function extent(ring: Array<[number, number]>, to: To): number {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [lon, lat] of ring) {
    const [x, y] = to(lat, lon);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return Math.max(x1 - x0, y1 - y0);
}

/** Zooms while keeping the point under (x, y) in place. */
function zoomAt(c: Camera, by: number, x: number, y: number, w: number, h: number): Camera {
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, c.zoom + by));
  const under = projector(c, w, h).from(x, y);
  const p = projector({ ...c, zoom }, w, h);
  const [nx, ny] = p.to(under.lat, under.lon);
  const next = p.from(w / 2 + nx - x, h / 2 + ny - y);
  return { lat: next.lat, lon: wrapLon(next.lon), zoom };
}

export function MapCanvas(props: Props) {
  const { camera, onCamera, fires, onSelect } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; moved: number } | null>(null);
  const redraw = useRef(() => {});

  // One draw per frame at most, and none while nothing changes.
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
    redraw.current();
  });
  useEffect(() => {
    const canvas = ref.current!;
    let frame = 0;
    const schedule = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        draw(canvas, latest.current, terrain);
      });
    };
    const terrain = new TerrainTiles(schedule);
    redraw.current = schedule;
    const watch = new ResizeObserver(schedule);
    watch.observe(canvas);
    void document.fonts.load(`12px ${LABEL_FONT}`).then(schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      terrain.dispose();
      redraw.current = () => {};
    };
  }, []);

  useEffect(() => {
    const canvas = ref.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const lines = e.deltaMode === 1 ? 16 : 1;
      const by = Math.max(-0.5, Math.min(0.5, -e.deltaY * lines * 0.003));
      onCamera((c) => zoomAt(c, by, e.clientX - r.left, e.clientY - r.top, r.width, r.height));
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
      onDoubleClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onCamera((c) => zoomAt(c, 1, e.clientX - r.left, e.clientY - r.top, r.width, r.height));
      }}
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

function draw(canvas: HTMLCanvasElement, p: Props, terrain: TerrainTiles) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx || w === 0 || h === 0) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const { zoom } = p.camera;
  const view = projector(p.camera, w, h);
  const { to } = view;
  const visible = (x: number, y: number) => x > -20 && x < w + 20 && y > -20 && y < h + 20;

  /** Adds a line to the current path, skipping points too close together to see. */
  const trace = (points: Array<[number, number]>, close: boolean) => {
    let lastX = Infinity;
    let lastY = Infinity;
    points.forEach(([lon, lat], i) => {
      const [x, y] = to(lat, lon);
      if (i > 0 && i < points.length - 1 && Math.abs(x - lastX) + Math.abs(y - lastY) < 0.8) return;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      lastX = x;
      lastY = y;
    });
    if (close) ctx.closePath();
  };

  ctx.fillStyle = C.land;
  ctx.fillRect(0, 0, w, h);
  terrain.draw(ctx, view, w, h, dpr);

  if (p.basemap) {
    // The sea is everything outside the coastline, painted over the terrain tiles.
    ctx.beginPath();
    ctx.rect(-10, -10, w + 20, h + 20);
    for (const ring of p.basemap.land) trace(ring, true);
    ctx.fillStyle = C.sea;
    ctx.fill('evenodd');
    ctx.strokeStyle = C.shore;
    ctx.lineWidth = 0.9;
    ctx.stroke();
    if (zoom > 3.5 && tileZoom(view.world, dpr) < WATER_FROM_ZOOM) {
      ctx.beginPath();
      for (const ring of p.basemap.lakes) if (extent(ring, to) > MIN_LAKE_SIZE) trace(ring, true);
      ctx.fillStyle = C.sea;
      ctx.fill();
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
    ctx.strokeStyle = C.border;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (const l of p.basemap.borders) trace(l, false);
    ctx.stroke();
    if (zoom > 3) {
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      for (const l of p.basemap.states) trace(l, false);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Unnamed satellite heat
  for (const [lat, lon, mw] of p.cells) {
    const [x, y] = to(lat, lon);
    if (!visible(x, y)) continue;
    const s = (1.6 + Math.min(4, Math.sqrt(mw ?? 0) / 10)) * Math.max(0.8, zoom / 5);
    ctx.fillStyle = C.fire;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(x - s / 2, y - s / 2, s, s);
  }
  ctx.globalAlpha = 1;

  if (p.replay) drawReplay(ctx, p, view, visible, trace);
  if (p.selected && p.estimate) drawEstimate(ctx, p.selected, p.estimate, p.hours, to);

  ctx.strokeStyle = C.forest;
  ctx.lineWidth = 1.5;
  for (const s of p.sightlines) {
    const end = destinationCoordinate(s.lat, s.lon, s.bearing, 300);
    ctx.beginPath();
    ctx.moveTo(...to(s.lat, s.lon));
    ctx.lineTo(...to(end.lat, end.lon));
    ctx.stroke();
  }

  drawFiresAndLabels(ctx, p, zoom, to, visible);

  if (p.fix) {
    const [x, y] = to(p.fix.lat, p.fix.lon);
    for (const [color, width] of [[C.paper, 6], [C.forest, 2.5]] as const) {
      ctx.beginPath();
      ctx.moveTo(x - 11, y);
      ctx.lineTo(x, y - 11);
      ctx.lineTo(x + 11, y);
      ctx.lineTo(x, y + 11);
      ctx.closePath();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    }
  }
}

type To = (lat: number, lon: number) => [number, number];

function drawReplay(
  ctx: CanvasRenderingContext2D,
  p: Props,
  view: { world: number; to: To },
  visible: (x: number, y: number) => boolean,
  trace: (points: Array<[number, number]>, close: boolean) => void
) {
  const { detections, perimeter } = p.replay!;
  // A VIIRS pixel covers about 375 m; draw it to scale, never below 1.6 px.
  const size = Math.max(1.6, (view.world * 0.4) / 40075 / Math.cos((40 * Math.PI) / 180));
  const square = (lat: number, lon: number, s: number) => {
    const [x, y] = view.to(lat, lon);
    if (visible(x, y)) ctx.fillRect(x - s / 2, y - s / 2, s, s);
  };

  ctx.fillStyle = C.scar;
  ctx.globalAlpha = 0.3;
  for (const [lat, lon, day] of detections) if (day < p.dayIndex) square(lat, lon, size * 1.25);

  ctx.globalAlpha = 0.6;
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (const ring of perimeter) trace(ring, true);
  ctx.stroke();

  ctx.globalAlpha = 1;
  const today = detections.filter(([, , day]) => day === p.dayIndex);
  ctx.fillStyle = C.fire;
  for (const [lat, lon] of today) square(lat, lon, size * 1.1);
  ctx.fillStyle = C.hot;
  for (const [lat, lon, , mw] of today) if (mw >= 40) square(lat, lon, size * 0.75);
}

/** Model output is always dashed; observations are always solid. */
function drawEstimate(ctx: CanvasRenderingContext2D, fire: Fire, e: Estimate, hours: number, to: To) {
  if (hours === 0) return;
  const at = fire.heat ?? fire;
  const [ox, oy] = to(at.lat, at.lon);
  ctx.save();
  ctx.setLineDash([5, 4]);

  const reach = e.windMps * 3.6 * hours;
  if (fire.heat && reach > 0) {
    const tip = destinationCoordinate(at.lat, at.lon, e.windTowardDeg, reach);
    const [tx, ty] = to(tip.lat, tip.lon);
    const smoke = ctx.createLinearGradient(ox, oy, tx, ty);
    smoke.addColorStop(0, 'rgba(60, 56, 50, 0.4)');
    smoke.addColorStop(1, 'rgba(60, 56, 50, 0)');
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    for (let a = -12; a <= 12; a += 3) {
      const q = destinationCoordinate(at.lat, at.lon, e.windTowardDeg + a, reach);
      ctx.lineTo(...to(q.lat, q.lon));
    }
    ctx.closePath();
    ctx.fillStyle = smoke;
    ctx.fill();
    ctx.strokeStyle = 'rgba(38, 38, 31, 0.6)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  if (!e.burnsOut) {
    const g = growth(e, hours);
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const t = (i / 48) * 2 * Math.PI;
      const along = g.halfLength * Math.cos(t) + (g.forwardKm - g.backKm) / 2;
      const across = g.halfWidth * Math.sin(t);
      const q = destinationCoordinate(
        at.lat, at.lon,
        e.windTowardDeg + (Math.atan2(across, along) * 180) / Math.PI,
        Math.hypot(along, across)
      );
      ctx.lineTo(...to(q.lat, q.lon));
    }
    ctx.closePath();
    ctx.strokeStyle = C.fire;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}

function drawFiresAndLabels(
  ctx: CanvasRenderingContext2D,
  p: Props,
  zoom: number,
  to: To,
  visible: (x: number, y: number) => boolean
) {
  // Labels claim space in order of importance; later ones that would overlap are dropped.
  const taken: Array<[number, number, number, number]> = [];
  const label = (text: string, x: number, y: number, font: string, color: string, markerWidth = 3) => {
    ctx.font = font;
    const width = ctx.measureText(text).width;
    const box: [number, number, number, number] = [x - markerWidth, y - 12, x + width + 3, y + 5];
    if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) return false;
    taken.push(box);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(246, 241, 225, 0.9)';
    ctx.lineWidth = 3.5;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    return true;
  };

  const ordered = [...p.fires].sort((a, b) => Number(b.id === p.selected?.id) - Number(a.id === p.selected?.id));
  for (const f of [...ordered].reverse()) {
    const [x, y] = to(f.lat, f.lon);
    if (!visible(x, y)) continue;
    const isSelected = f.id === p.selected?.id;
    const r = p.replay ? 7 : Math.max(4.5, Math.min(12, Math.log10((f.acres ?? 100) + 1) * 2.3));
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    if (!p.replay) {
      ctx.fillStyle = f.heat ? C.fire : C.paper;
      ctx.fill();
    }
    ctx.strokeStyle = C.paper;
    ctx.lineWidth = isSelected ? 6 : 4;
    ctx.stroke();
    ctx.strokeStyle = isSelected ? C.ink : C.fire;
    ctx.lineWidth = isSelected ? 2.5 : 1.8;
    ctx.stroke();
    taken.push([x - r, y - r, x + r, y + r]);
  }
  if (!p.replay) {
    for (const f of ordered) {
      const [x, y] = to(f.lat, f.lon);
      const isSelected = f.id === p.selected?.id;
      if (visible(x, y) && (isSelected || zoom > 5.5)) {
        label(f.name, x + 16, y + 4, `${isSelected ? 700 : 600} 13px ${LABEL_FONT}`, C.ink);
      }
    }
  }

  if (zoom > 5) {
    const today = p.replay?.days[p.dayIndex].date;
    for (const t of LOOKOUTS) {
      const [x, y] = to(t.latitude, t.longitude);
      if (!visible(x, y)) continue;
      ctx.beginPath();
      ctx.moveTo(x, y - 8);
      ctx.lineTo(x + 7, y + 5);
      ctx.lineTo(x - 7, y + 5);
      ctx.closePath();
      ctx.strokeStyle = C.paper;
      ctx.lineWidth = 3;
      ctx.stroke();
      const burned = t.burned && today && today >= t.burned;
      ctx.fillStyle = burned ? C.scar : C.forest;
      ctx.fill();
      if (zoom > 6.5) label(t.name, x + 11, y + 4, `600 12px ${LABEL_FONT}`, burned ? C.scar : C.forest);
    }
  }

  for (const [name, lat, lon, from] of p.basemap?.places ?? []) {
    if (zoom < from) continue;
    const [x, y] = to(lat, lon);
    if (!visible(x, y)) continue;
    if (label(name, x + 7, y + 4, `500 12px ${LABEL_FONT}`, C.ink, 11)) {
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, 2 * Math.PI);
      ctx.fillStyle = C.paper;
      ctx.fill();
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
  }
}
