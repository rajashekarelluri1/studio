import PhotoWorker from './photo.worker?worker&inline';
import { processImage } from './adjust';
import { filterById } from '../lib/presets';
import type { Adjustments, ImageLayer, Layer, PhotoDoc, TextLayer } from '../lib/types';

// ---------- worker pool ----------
type Pending = { resolve: (d: ImageData) => void; reject: (e: Error) => void };
const pool: { w: Worker; busy: number }[] = [];
const pending = new Map<number, Pending>();
let jobId = 0;

let workersBroken = false;
function getWorker() {
  if (!pool.length) {
    const n = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
    for (let i = 0; i < n; i++) {
      let w: Worker;
      try { w = new PhotoWorker(); } catch { workersBroken = true; return null; }
      w.onmessage = (e: MessageEvent<{ id: number; image?: ImageData; error?: string }>) => {
        const p = pending.get(e.data.id);
        const slot = pool.find((s) => s.w === w);
        if (slot) slot.busy--;
        if (!p) return;
        pending.delete(e.data.id);
        if (e.data.error || !e.data.image) p.reject(new Error(e.data.error || 'Processing failed'));
        else p.resolve(e.data.image);
      };
      pool.push({ w, busy: 0 });
    }
  }
  if (!pool.length) return null;
  return pool.reduce((a, b) => (b.busy < a.busy ? b : a));
}

export function terminateWorkers() {
  pool.forEach((p) => p.w.terminate());
  pool.length = 0;
  pending.forEach((p) => p.reject(new Error('cancelled')));
  pending.clear();
}

function runAdjust(image: ImageData, adjust: Adjustments, grayscale: number, sepia: number, hue: number) {
  return new Promise<ImageData>((resolve, reject) => {
    const id = ++jobId;
    const slot = workersBroken ? null : getWorker();
    if (!slot) {
      // Fallback when Workers are unavailable: process on the main thread.
      try { resolve(processImage({ id, image, adjust, grayscale, sepia, hue })); } catch (e) { reject(e as Error); }
      return;
    }
    pending.set(id, { resolve, reject });
    slot.busy++;
    slot.w.postMessage({ id, image, adjust, grayscale, sepia, hue }, [image.data.buffer]);
  });
}

// ---------- bitmaps ----------
const bitmaps = new Map<string, Promise<ImageBitmap>>();
export function loadBitmap(mediaId: string, blob: Blob) {
  let p = bitmaps.get(mediaId);
  if (!p) { p = createImageBitmap(blob); bitmaps.set(mediaId, p); }
  return p;
}
export function releaseBitmaps() {
  bitmaps.forEach((p) => p.then((b) => b.close()).catch(() => {}));
  bitmaps.clear();
  processed.forEach((c) => { c.width = 0; });
  processed.clear();
}

export function effectiveAdjust(layer: ImageLayer) {
  const f = filterById(layer.filter);
  const a = { ...layer.adjust };
  for (const [k, v] of Object.entries(f.adjust)) (a as Record<string, number>)[k] += v as number;
  return { adjust: a, grayscale: f.grayscale ?? 0, sepia: f.sepia ?? 0, hue: f.hue ?? 0 };
}

const isNeutral = (layer: ImageLayer) => {
  const { adjust, grayscale, sepia, hue } = effectiveAdjust(layer);
  return !grayscale && !sepia && !hue && Object.entries(adjust).every(([k, v]) => k === 'blur' || v === 0);
};

// Processed layer cache: cropped + adjusted canvas at a given max resolution.
const processed = new Map<string, HTMLCanvasElement>();
const keyOf = (l: ImageLayer, maxSide: number, original: boolean) =>
  JSON.stringify([l.mediaId, l.crop, original ? 0 : l.adjust, original ? 0 : l.filter, maxSide]);

export async function processLayer(layer: ImageLayer, bmp: ImageBitmap, maxSide: number, original = false) {
  const key = keyOf(layer, maxSide, original);
  const hit = processed.get(key);
  if (hit) return hit;
  const sx = layer.crop.x * bmp.width;
  const sy = layer.crop.y * bmp.height;
  const sw = Math.max(1, layer.crop.w * bmp.width);
  const sh = Math.max(1, layer.crop.h * bmp.height);
  const s = Math.min(1, maxSide / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * s));
  c.height = Math.max(1, Math.round(sh * s));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  if (!original && !isNeutral(layer)) {
    const { adjust, grayscale, sepia, hue } = effectiveAdjust(layer);
    const out = await runAdjust(ctx.getImageData(0, 0, c.width, c.height), adjust, grayscale, sepia, hue);
    ctx.putImageData(out, 0, 0);
  }
  // keep the cache small
  if (processed.size > 24) {
    const first = processed.keys().next().value as string;
    processed.get(first)!.width = 0;
    processed.delete(first);
  }
  processed.set(key, c);
  return c;
}

// ---------- text measurement ----------
const mctx = document.createElement('canvas').getContext('2d')!;
export const fontOf = (l: Pick<TextLayer, 'italic' | 'bold' | 'size' | 'font'>, scale = 1) =>
  `${l.italic ? 'italic ' : ''}${l.bold ? '700 ' : '400 '}${l.size * scale}px "${l.font}", sans-serif`;

export function measureText(l: TextLayer) {
  mctx.font = fontOf(l);
  const lines = l.text.split('\n');
  const w = Math.max(...lines.map((ln) => mctx.measureText(ln || ' ').width));
  const pad = l.bg ? l.size * 0.5 : 0;
  return { w: Math.ceil(w + pad * 2 + 4), h: Math.ceil(lines.length * l.size * 1.2 + pad * 2) };
}

// ---------- drawing ----------
export interface RenderOpts {
  scale: number; // output px per doc px
  images: Map<string, HTMLCanvasElement>; // layer.id -> processed canvas
  skipBackground?: boolean;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawLayer(ctx: CanvasRenderingContext2D, l: Layer, o: RenderOpts) {
  if (!l.visible) return;
  const s = o.scale;
  ctx.save();
  ctx.globalAlpha = l.opacity;
  ctx.translate(l.x * s, l.y * s);
  ctx.rotate((l.rotation * Math.PI) / 180);
  const w = l.w * s;
  const h = l.h * s;
  switch (l.type) {
    case 'image': {
      const img = o.images.get(l.id);
      if (img) {
        ctx.scale(l.flipH ? -1 : 1, l.flipV ? -1 : 1);
        if (l.adjust.blur > 0) ctx.filter = `blur(${l.adjust.blur * s * (Math.max(l.w, l.h) / 1000)}px)`;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, -w / 2, -h / 2, w, h);
        ctx.filter = 'none';
      }
      break;
    }
    case 'text': {
      ctx.font = fontOf(l, s);
      ctx.textBaseline = 'middle';
      ctx.textAlign = l.align;
      const lines = l.text.split('\n');
      const lh = l.size * 1.2 * s;
      if (l.bg) {
        ctx.fillStyle = l.bg;
        roundRect(ctx, -w / 2, -h / 2, w, h, l.size * 0.25 * s);
        ctx.fill();
      }
      const pad = l.bg ? l.size * 0.5 * s : 2 * s;
      const tx = l.align === 'left' ? -w / 2 + pad : l.align === 'right' ? w / 2 - pad : 0;
      lines.forEach((ln, i) => {
        const ty = (i - (lines.length - 1) / 2) * lh;
        if (l.shadow) { ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = l.size * 0.25 * s; ctx.shadowOffsetY = l.size * 0.06 * s; }
        if (l.stroke) { ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(1, l.size * 0.12 * s); ctx.strokeStyle = l.stroke; ctx.strokeText(ln, tx, ty); }
        ctx.fillStyle = l.color;
        ctx.fillText(ln, tx, ty);
        ctx.shadowColor = 'transparent';
      });
      break;
    }
    case 'shape': {
      ctx.fillStyle = l.fill;
      ctx.strokeStyle = l.stroke;
      ctx.lineWidth = l.strokeWidth * s;
      ctx.beginPath();
      if (l.shape === 'rect') roundRect(ctx, -w / 2, -h / 2, w, h, l.radius * s);
      else if (l.shape === 'ellipse') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
      else if (l.shape === 'triangle') { ctx.moveTo(0, -h / 2); ctx.lineTo(w / 2, h / 2); ctx.lineTo(-w / 2, h / 2); ctx.closePath(); }
      else if (l.shape === 'line') { ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); }
      else if (l.shape === 'star') {
        for (let i = 0; i < 10; i++) {
          const r = i % 2 ? 0.45 : 1;
          const a = (i * Math.PI) / 5 - Math.PI / 2;
          ctx.lineTo((Math.cos(a) * r * w) / 2, (Math.sin(a) * r * h) / 2);
        }
        ctx.closePath();
      }
      if (l.shape !== 'line' && l.fill !== 'transparent') ctx.fill();
      if (l.strokeWidth > 0 || l.shape === 'line') {
        if (l.shape === 'line' && !l.strokeWidth) ctx.lineWidth = 4 * s;
        ctx.stroke();
      }
      break;
    }
    case 'sticker': {
      ctx.font = `${h * 0.85}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(l.emoji, 0, h * 0.04);
      break;
    }
    case 'draw': {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const st of l.strokes) {
        ctx.strokeStyle = st.color;
        ctx.lineWidth = st.width * w;
        ctx.beginPath();
        for (let i = 0; i < st.points.length; i += 2) {
          const px = (st.points[i] - 0.5) * w;
          const py = (st.points[i + 1] - 0.5) * h;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        if (st.points.length === 2) ctx.lineTo((st.points[0] - 0.5) * w + 0.1, (st.points[1] - 0.5) * h);
        ctx.stroke();
      }
      break;
    }
  }
  ctx.restore();
}

export function drawFrame(ctx: CanvasRenderingContext2D, doc: PhotoDoc, s: number) {
  const { style, color, size } = doc.frame;
  if (style === 'none') return;
  const W = doc.width * s;
  const H = doc.height * s;
  const b = (size / 100) * Math.min(W, H) * 0.12;
  ctx.save();
  ctx.fillStyle = color;
  if (style === 'solid' || style === 'polaroid') {
    const bottom = style === 'polaroid' ? b * 3.2 : b;
    ctx.fillRect(0, 0, W, b);
    ctx.fillRect(0, H - bottom, W, bottom);
    ctx.fillRect(0, 0, b, H);
    ctx.fillRect(W - b, 0, b, H);
  } else if (style === 'double') {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, b * 0.25);
    ctx.strokeRect(b * 0.5, b * 0.5, W - b, H - b);
    ctx.lineWidth = Math.max(1, b * 0.1);
    ctx.strokeRect(b, b, W - b * 2, H - b * 2);
  } else if (style === 'film') {
    const bar = b * 1.4;
    ctx.fillRect(0, 0, W, bar);
    ctx.fillRect(0, H - bar, W, bar);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    const hole = bar * 0.38;
    for (let x = hole; x < W; x += hole * 2.4) {
      roundRect(ctx, x, bar * 0.31, hole, hole, hole * 0.2); ctx.fill();
      roundRect(ctx, x, H - bar * 0.69, hole, hole, hole * 0.2); ctx.fill();
    }
  }
  ctx.restore();
}

export function renderDoc(ctx: CanvasRenderingContext2D, doc: PhotoDoc, o: RenderOpts) {
  const W = doc.width * o.scale;
  const H = doc.height * o.scale;
  ctx.clearRect(0, 0, W, H);
  if (!o.skipBackground && doc.background !== 'transparent') {
    ctx.fillStyle = doc.background;
    ctx.fillRect(0, 0, W, H);
  }
  for (const l of doc.layers) drawLayer(ctx, l, o);
  drawFrame(ctx, doc, o.scale);
}

// Collect processed images for every image layer at the needed resolution.
export async function prepareImages(
  doc: PhotoDoc,
  scale: number,
  getBlob: (mediaId: string) => Promise<Blob | undefined>,
  original = false,
) {
  const map = new Map<string, HTMLCanvasElement>();
  await Promise.all(
    doc.layers.filter((l): l is ImageLayer => l.type === 'image').map(async (l) => {
      const blob = await getBlob(l.mediaId);
      if (!blob) return;
      const bmp = await loadBitmap(l.mediaId, blob);
      const need = Math.ceil(Math.max(l.w, l.h) * scale);
      const max = Math.max(64, Math.min(need, Math.max(bmp.width, bmp.height)));
      map.set(l.id, await processLayer(l, bmp, max, original));
    }),
  );
  return map;
}

// Hit test in doc coordinates.
export function hitTest(l: Layer, px: number, py: number, pad = 0) {
  const a = (-l.rotation * Math.PI) / 180;
  const dx = px - l.x;
  const dy = py - l.y;
  const lx = dx * Math.cos(a) - dy * Math.sin(a);
  const ly = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(lx) <= l.w / 2 + pad && Math.abs(ly) <= l.h / 2 + pad;
}

export function toLocal(l: Layer, px: number, py: number) {
  const a = (-l.rotation * Math.PI) / 180;
  const dx = px - l.x;
  const dy = py - l.y;
  return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) };
}
