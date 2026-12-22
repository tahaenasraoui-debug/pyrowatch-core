export interface Camera {
  lat: number;
  lon: number;
  zoom: number; // web map zoom: the world is 256 * 2^zoom pixels wide
}

export const MIN_ZOOM = 1.5;
export const MAX_ZOOM = 13;

export const mercY = (lat: number) => {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};
export const unmercY = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
export const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;

export function projector(c: Camera, w: number, h: number) {
  const world = 256 * 2 ** c.zoom;
  const left = (c.lon / 360 + 0.5) * world - w / 2;
  const top = mercY(c.lat) * world - h / 2;
  return {
    world,
    left,
    top,
    to: (lat: number, lon: number): [number, number] => [
      (lon / 360 + 0.5) * world - left,
      mercY(lat) * world - top
    ],
    from: (x: number, y: number) => ({
      lon: ((x + left) / world - 0.5) * 360,
      lat: unmercY((y + top) / world)
    })
  };
}

/** Camera that shows a box inside the part of the view not covered by panels. */
export function fit(
  box: { west: number; east: number; south: number; north: number },
  w: number,
  h: number,
  pad: { left: number; right: number; top: number; bottom: number }
): Camera {
  const bw = (box.east - box.west) / 360;
  const bh = mercY(box.south) - mercY(box.north);
  const freeW = Math.max(80, w - pad.left - pad.right);
  const freeH = Math.max(80, h - pad.top - pad.bottom);
  const zoom = Math.max(
    MIN_ZOOM,
    Math.min(MAX_ZOOM, Math.log2(Math.min(freeW / bw, freeH / bh) / 256))
  );
  const world = 256 * 2 ** zoom;
  return {
    lon: (box.west + box.east) / 2 + (((pad.right - pad.left) / 2) * 360) / world,
    lat: unmercY((mercY(box.north) + mercY(box.south)) / 2 + (pad.bottom - pad.top) / 2 / world),
    zoom
  };
}

const NICE = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];

/** Largest round distance that fits in the given width. */
export function scaleBar(c: Camera, maxPx: number): { km: number; px: number } {
  const kmPerPx = (40075 * Math.cos((c.lat * Math.PI) / 180)) / (256 * 2 ** c.zoom);
  const km = [...NICE].reverse().find((n) => n / kmPerPx <= maxPx) ?? NICE[0];
  return { km, px: km / kmPerPx };
}
