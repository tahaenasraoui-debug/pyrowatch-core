import { unmercY } from './projection';

/**
 * Terrain tiles drawn in the browser: hillshade and contours from open elevation data
 * (Terrain Tiles on AWS), over forest from Global Forest Watch (30% or more tree cover in 2000).
 */
const SIZE = 256;
export const MAX_TILE_ZOOM = 13;
const DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const FOREST_URL = 'https://tiles.globalforestwatch.org/umd_tree_cover_density_2000/v1.8/tcd_30';

const OPEN = [238, 229, 201];
const FOREST = [178, 194, 146];
const CONTOUR = [142, 96, 54];
const WATER = [197, 216, 211];
const SHORE = [111, 148, 146];
/** From this zoom, lakes come from the elevation data instead of the simplified base map. */
export const WATER_FROM_ZOOM = 9;
const MIN_LAKE_PX = 140;

/** Meters between contour lines, or 0 where they would only be noise. */
export const contourInterval = (z: number) =>
  z < 9 ? 0 : z === 9 ? 400 : z === 10 ? 200 : z === 11 ? 100 : z === 12 ? 50 : 40;

export function decodeElevation(rgba: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) {
    out[i] = rgba[i * 4] * 256 + rgba[i * 4 + 1] + rgba[i * 4 + 2] / 256 - 32768;
  }
  return out;
}

/**
 * Finds lakes: elevation data stores a water surface as one exact height. Small level patches
 * also occur in flat farmland, so only large connected areas count.
 */
export function findWater(dem: Float32Array): Uint8Array {
  const water = new Uint8Array(dem.length);
  const seen = new Uint8Array(dem.length);
  const queue = new Int32Array(dem.length);
  for (let start = 0; start < dem.length; start++) {
    if (seen[start]) continue;
    const level = dem[start];
    let size = 1;
    let onEdge = false;
    queue[0] = start;
    seen[start] = 1;
    for (let q = 0; q < size; q++) {
      const i = queue[q];
      const c = i % SIZE;
      const r = (i - c) / SIZE;
      if (c === 0 || r === 0 || c === SIZE - 1 || r === SIZE - 1) onEdge = true;
      const visit = (j: number) => {
        if (!seen[j] && Math.abs(dem[j] - level) < 0.004) {
          seen[j] = 1;
          queue[size++] = j;
        }
      };
      if (c > 0) visit(i - 1);
      if (c < SIZE - 1) visit(i + 1);
      if (r > 0) visit(i - SIZE);
      if (r < SIZE - 1) visit(i + SIZE);
    }
    // A lake cut by the tile border shows only part of its size here.
    if (size < (onEdge ? MIN_LAKE_PX / 4 : MIN_LAKE_PX)) continue;
    // Level spots on a plain can link up into lace. A lake is solid: most of it is interior.
    let interior = 0;
    for (let q = 0; q < size; q++) {
      const i = queue[q];
      const c = i % SIZE;
      const same = (j: number) => Math.abs(dem[j] - level) < 0.004;
      if (
        (c === 0 || same(i - 1)) && (c === SIZE - 1 || same(i + 1)) &&
        (i < SIZE || same(i - SIZE)) && (i >= dem.length - SIZE || same(i + SIZE))
      ) {
        interior++;
      }
    }
    if (interior > size * 0.55) {
      for (let q = 0; q < size; q++) water[queue[q]] = 1;
    }
  }
  return water;
}

/** Paints one tile. `forest` is the RGBA mask tile, or null while it loads. */
export function paintTile(
  dem: Float32Array,
  forest: Uint8ClampedArray | null,
  z: number,
  y: number,
  out: Uint8ClampedArray
) {
  const lat = unmercY((y + 0.5) / 2 ** z);
  const metersPerPx = (40075016 * Math.cos((lat * Math.PI) / 180)) / (SIZE * 2 ** z);
  // Coarse tiles average slopes away, so relief is exaggerated when zoomed out.
  const relief = (z >= 11 ? 1.3 : 1.3 + (11 - z) * 0.55) / (2 * metersPerPx);
  const step = contourInterval(z);
  const water = z >= WATER_FROM_ZOOM ? findWater(dem) : null;

  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const i = r * SIZE + c;
      if (water?.[i]) {
        const inside =
          (c === 0 || water[i - 1]) && (c === SIZE - 1 || water[i + 1]) &&
          (r === 0 || water[i - SIZE]) && (r === SIZE - 1 || water[i + SIZE]);
        const color = inside ? WATER : SHORE;
        for (let ch = 0; ch < 3; ch++) out[i * 4 + ch] = color[ch];
        out[i * 4 + 3] = 255;
        continue;
      }
      const e = dem[i];
      const right = c < SIZE - 1 ? dem[i + 1] : e;
      const left = c > 0 ? dem[i - 1] : e;
      const down = r < SIZE - 1 ? dem[i + SIZE] : e;
      const up = r > 0 ? dem[i - SIZE] : e;
      const gx = (right - left) * relief * (c === 0 || c === SIZE - 1 ? 2 : 1);
      const gy = (down - up) * relief * (r === 0 || r === SIZE - 1 ? 2 : 1);
      // Light from the northwest at 45 degrees; 0 on flat ground.
      const light = (gx * 0.5 + gy * 0.5 + 0.7071) / Math.sqrt(1 + gx * gx + gy * gy) - 0.7071;

      const base = forest && forest[i * 4 + 3] > 127 ? FOREST : OPEN;
      const k = light < 0 ? 1 + light * 0.62 : 1;
      const glow = light > 0 ? Math.min(0.55, light * 1.3) : 0;
      let ink = 0;
      if (step > 0) {
        const level = Math.floor(e / step);
        const other = Math.max(level, Math.floor(right / step), Math.floor(down / step));
        if (other !== level || Math.floor(right / step) !== level || Math.floor(down / step) !== level) {
          ink = other % 5 === 0 ? 0.42 : 0.2;
        }
      }
      for (let ch = 0; ch < 3; ch++) {
        const shaded = base[ch] * k;
        const lit = shaded + (252 - shaded) * glow;
        out[i * 4 + ch] = lit + (CONTOUR[ch] - lit) * ink;
      }
      out[i * 4 + 3] = 255;
    }
  }
}

async function loadPixels(url: string, signal: AbortSignal): Promise<Uint8ClampedArray> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  // Elevation is stored in raw color values, so no color management may touch them.
  const bitmap = await createImageBitmap(await res.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none'
  });
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return ctx.getImageData(0, 0, SIZE, SIZE).data;
}

interface Tile {
  canvas: OffscreenCanvas | null;
  loading: AbortController | null;
  retryAt: number;
}

const CACHE_LIMIT = 220;
const COARSER = 2;
const RETRY_MS = 5_000;

export const tileZoom = (world: number, dpr: number) =>
  Math.max(0, Math.min(MAX_TILE_ZOOM, Math.ceil(Math.log2((world / SIZE) * dpr) - 0.35)));

export class TerrainTiles {
  private tiles = new Map<string, Tile>();
  private onReady: () => void;

  constructor(onReady: () => void) {
    this.onReady = onReady;
  }

  /** Draws the visible tiles, using coarser ones underneath until the right ones arrive. */
  draw(
    ctx: CanvasRenderingContext2D,
    view: { world: number; left: number; top: number },
    w: number,
    h: number,
    dpr: number
  ) {
    const z = tileZoom(view.world, dpr);
    const n = 2 ** z;
    const size = view.world / n;
    const wanted = new Set<string>();
    const x0 = Math.max(0, Math.floor(view.left / size));
    const x1 = Math.min(n - 1, Math.floor((view.left + w) / size));
    const y0 = Math.max(0, Math.floor(view.top / size));
    const y1 = Math.min(n - 1, Math.floor((view.top + h) / size));

    // A few coarse tiles go out first, so the whole view has terrain while detail loads.
    const coarse = Math.max(0, z - COARSER);
    for (let y = y0 >> (z - coarse); y <= y1 >> (z - coarse); y++) {
      for (let x = x0 >> (z - coarse); x <= x1 >> (z - coarse); x++) {
        const key = `${coarse}/${x}/${y}`;
        wanted.add(key);
        this.request(key, coarse, x, y);
      }
    }

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const key = `${z}/${x}/${y}`;
        wanted.add(key);
        const px = x * size - view.left;
        const py = y * size - view.top;
        const tile = this.request(key, z, x, y);
        if (tile.canvas) {
          // Overlap by a fraction of a pixel to hide seams between scaled tiles.
          ctx.drawImage(tile.canvas, px, py, size + 0.6, size + 0.6);
          continue;
        }
        for (let up = 1; up <= 5 && z - up >= 0; up++) {
          const parent = this.tiles.get(`${z - up}/${x >> up}/${y >> up}`);
          if (!parent?.canvas) continue;
          const part = SIZE / 2 ** up;
          const mask = 2 ** up - 1;
          ctx.drawImage(
            parent.canvas,
            (x & mask) * part, (y & mask) * part, part, part,
            px, py, size + 0.6, size + 0.6
          );
          break;
        }
      }
    }
    this.trim(wanted);
  }

  dispose() {
    for (const t of this.tiles.values()) t.loading?.abort();
    this.tiles.clear();
  }

  private request(key: string, z: number, x: number, y: number): Tile {
    const old = this.tiles.get(key);
    if (old && (old.canvas || old.loading || Date.now() < old.retryAt)) {
      this.tiles.delete(key); // re-insert, so the map stays ordered by last use
      this.tiles.set(key, old);
      return old;
    }
    const tile: Tile = { canvas: null, loading: new AbortController(), retryAt: 0 };
    this.tiles.set(key, tile);
    void this.load(tile, z, x, y);
    return tile;
  }

  private async load(tile: Tile, z: number, x: number, y: number) {
    const { signal } = tile.loading!;
    const forestLoad = loadPixels(`${FOREST_URL}/${z}/${x}/${y}.png`, signal).catch(() => null);
    try {
      const dem = decodeElevation(await loadPixels(`${DEM_URL}/${z}/${x}/${y}.png`, signal));
      const canvas = new OffscreenCanvas(SIZE, SIZE);
      const ctx = canvas.getContext('2d')!;
      const paint = (forest: Uint8ClampedArray | null) => {
        const image = ctx.createImageData(SIZE, SIZE);
        paintTile(dem, forest, z, y, image.data);
        ctx.putImageData(image, 0, 0);
        tile.canvas = canvas;
        this.onReady();
      };
      // Show relief first if the forest layer is slow, then add the trees.
      const quick = await Promise.race([forestLoad, new Promise<'slow'>((r) => setTimeout(r, 400, 'slow'))]);
      if (signal.aborted) return;
      paint(quick === 'slow' ? null : quick);
      if (quick === 'slow') {
        const forest = await forestLoad;
        if (forest && !signal.aborted) paint(forest);
      }
    } catch {
      if (signal.aborted) return;
      tile.retryAt = Date.now() + RETRY_MS;
      setTimeout(this.onReady, RETRY_MS + 50); // the next draw asks for it again
    } finally {
      tile.loading = null;
    }
  }

  private trim(wanted: Set<string>) {
    for (const [key, t] of this.tiles) {
      if (wanted.has(key)) continue;
      if (t.loading) {
        t.loading.abort();
        this.tiles.delete(key);
      } else if (this.tiles.size > CACHE_LIMIT) {
        this.tiles.delete(key);
      }
    }
  }
}

