// Pixel-level photo adjustments (shared by the worker and the main-thread fallback).
import type { Adjustments } from '../lib/types';

export interface Job {
  id: number;
  image: ImageData;
  adjust: Adjustments;
  grayscale: number;
  sepia: number;
  hue: number;
}

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export function processImage(job: Job) {
  const { image, adjust: a } = job;
  const { width: w, height: h } = image;
  const d = image.data;

  // Sharpen first (unsharp mask with a 3x3 box) so later tone ops apply to the sharpened result.
  if (a.sharpness > 0) {
    const amt = (a.sharpness / 100) * 1.6;
    const src = new Uint8ClampedArray(d);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) {
          const k = i + c;
          const blur = (src[k - 4] + src[k + 4] + src[k - w * 4] + src[k + w * 4] + src[k - w * 4 - 4] + src[k - w * 4 + 4] + src[k + w * 4 - 4] + src[k + w * 4 + 4] + src[k]) / 9;
          d[k] = clamp(src[k] + (src[k] - blur) * amt);
        }
      }
    }
  }

  const exp = Math.pow(2, a.exposure / 50);
  const bright = a.brightness * 1.1;
  const c = a.contrast * 2.55;
  const cf = (259 * (c + 255)) / (255 * (259 - c));
  const sat = 1 + a.saturation / 100;
  const hi = a.highlights / 100;
  const sh = a.shadows / 100;
  const temp = a.temperature / 100;
  const tint = a.tint / 100;
  const g = job.grayscale;
  const sp = job.sepia;
  const vig = a.vignette / 100;
  const cx = w / 2;
  const cy = h / 2;
  const maxD = Math.sqrt(cx * cx + cy * cy);

  // Hue rotation matrix
  let hm: number[] | null = null;
  if (job.hue) {
    const rad = (job.hue * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    hm = [
      0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928,
      0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.14, 0.072 - cos * 0.072 - sin * 0.283,
      0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072,
    ];
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = d[i] * exp + bright;
      let gg = d[i + 1] * exp + bright;
      let b = d[i + 2] * exp + bright;

      if (hi || sh) {
        const l = (0.299 * r + 0.587 * gg + 0.114 * b) / 255;
        const delta = 255 * 0.4 * (hi * smooth(0.45, 1, l) + sh * (1 - smooth(0, 0.55, l)));
        r += delta; gg += delta; b += delta;
      }
      if (c) {
        r = cf * (r - 128) + 128; gg = cf * (gg - 128) + 128; b = cf * (b - 128) + 128;
      }
      if (temp) { r += 40 * temp; b -= 40 * temp; gg += 8 * temp; }
      if (tint) { gg -= 35 * tint; r += 12 * tint; b += 12 * tint; }
      if (sat !== 1) {
        const l = 0.299 * r + 0.587 * gg + 0.114 * b;
        r = l + (r - l) * sat; gg = l + (gg - l) * sat; b = l + (b - l) * sat;
      }
      if (hm) {
        const nr = hm[0] * r + hm[1] * gg + hm[2] * b;
        const ng = hm[3] * r + hm[4] * gg + hm[5] * b;
        const nb = hm[6] * r + hm[7] * gg + hm[8] * b;
        r = nr; gg = ng; b = nb;
      }
      if (sp) {
        const sr = 0.393 * r + 0.769 * gg + 0.189 * b;
        const sg = 0.349 * r + 0.686 * gg + 0.168 * b;
        const sb = 0.272 * r + 0.534 * gg + 0.131 * b;
        r += (sr - r) * sp; gg += (sg - gg) * sp; b += (sb - b) * sp;
      }
      if (g) {
        const l = 0.299 * r + 0.587 * gg + 0.114 * b;
        r += (l - r) * g; gg += (l - gg) * g; b += (l - b) * g;
      }
      if (vig) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.sqrt(dx * dx + dy * dy) / maxD;
        const f = 1 - vig * smooth(0.35, 1.05, dist) * 0.85;
        r *= f; gg *= f; b *= f;
      }
      d[i] = clamp(r); d[i + 1] = clamp(gg); d[i + 2] = clamp(b);
    }
  }
  return image;
}
