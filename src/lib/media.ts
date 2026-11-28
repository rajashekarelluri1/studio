import { putMedia, uid } from './db';
import type { MediaRecord } from './types';

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE = 60 * 1024 * 1024;
const MAX_VIDEO = 2 * 1024 * 1024 * 1024;

export function classify(file: File): MediaRecord['kind'] | null {
  const t = file.type;
  if (IMAGE_TYPES.includes(t) || /\.(jpe?g|png|webp)$/i.test(file.name)) return 'image';
  if (t.startsWith('video/')) return 'video';
  if (t.startsWith('audio/')) return 'audio';
  return null;
}

// Real validation: the browser must actually be able to decode the file.
export async function probe(file: File, kind: MediaRecord['kind']): Promise<Partial<MediaRecord>> {
  const url = URL.createObjectURL(file);
  try {
    if (kind === 'image') {
      const bmp = await createImageBitmap(file).catch(() => { throw new Error(`"${file.name}" is not a readable image.`); });
      const thumb = thumbFrom(bmp, bmp.width, bmp.height);
      const r = { width: bmp.width, height: bmp.height, thumbnail: thumb };
      bmp.close();
      return r;
    }
    const el = document.createElement(kind === 'video' ? 'video' : 'audio') as HTMLVideoElement;
    el.preload = 'auto';
    el.muted = true;
    el.src = url;
    await new Promise<void>((res, rej) => {
      el.onloadedmetadata = () => res();
      el.onerror = () => rej(new Error(`"${file.name}" uses a format or codec this browser can't play.`));
      setTimeout(() => rej(new Error(`Timed out reading "${file.name}".`)), 20000);
    });
    let duration = el.duration;
    if (!isFinite(duration)) {
      // Some WebM files report Infinity until seeked to the end.
      el.currentTime = 1e9;
      await new Promise((r) => (el.ondurationchange = r));
      duration = el.duration;
    }
    const out: Partial<MediaRecord> = { duration };
    if (kind === 'video') {
      if (!el.videoWidth) throw new Error(`"${file.name}" has no decodable video track in this browser.`);
      out.width = el.videoWidth;
      out.height = el.videoHeight;
      el.currentTime = Math.min(1, duration / 3);
      await new Promise<void>((r) => { el.onseeked = () => r(); setTimeout(r, 3000); });
      out.thumbnail = thumbFrom(el, el.videoWidth, el.videoHeight);
    }
    el.removeAttribute('src');
    el.load();
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function thumbFrom(src: CanvasImageSource, w: number, h: number, max = 320) {
  const s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(h * s));
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75);
}

export async function importFiles(
  userId: string,
  files: FileList | File[],
  allowed: MediaRecord['kind'][],
  onError: (msg: string) => void,
): Promise<MediaRecord[]> {
  const out: MediaRecord[] = [];
  for (const file of Array.from(files)) {
    const kind = classify(file);
    if (!kind || !allowed.includes(kind)) {
      onError(`"${file.name}" isn't supported here. Allowed: ${allowed.join(', ')} files${allowed.includes('image') ? ' (JPG, PNG, WebP)' : ''}.`);
      continue;
    }
    if ((kind === 'image' && file.size > MAX_IMAGE) || file.size > MAX_VIDEO) {
      onError(`"${file.name}" is too large (${fmtBytes(file.size)}).`);
      continue;
    }
    try {
      const info = await probe(file, kind);
      const rec: MediaRecord = {
        id: uid(), userId, name: file.name, type: file.type || (kind === 'image' ? 'image/png' : ''), kind,
        size: file.size, blob: file, createdAt: Date.now(), ...info,
      };
      await putMedia(rec);
      out.push(rec);
    } catch (e) {
      onError((e as Error).message);
    }
  }
  return out;
}

export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function fmtTime(t: number, frames = false, fps = 30) {
  if (!isFinite(t)) t = 0;
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const base = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return frames ? `${base}:${String(Math.floor((t % 1) * fps)).padStart(2, '0')}` : `${base}.${Math.floor((t % 1) * 10)}`;
}

export function timeAgo(t: number) {
  const d = (Date.now() - t) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// Inside the hosted Claude artifact frame, page-initiated downloads are blocked,
// so we use the platform's `downloads` capability there and a normal link elsewhere.
type DL = { save: (r: { filename: string; data: Blob }) => Promise<unknown> } | null;
let dlNs: Promise<DL> | null = null;
function downloadsNs(): Promise<DL> {
  const c = (window as unknown as { claude?: { use?: (n: string) => Promise<DL> } }).claude;
  if (!c?.use) return Promise.resolve(null);
  if (!dlNs) dlNs = Promise.race([c.use('downloads'), new Promise<DL>((r) => setTimeout(() => r(null), 10000))]).catch(() => null);
  return dlNs;
}

export const notify = (text: string, kind: 'info' | 'error' | 'success' = 'info') =>
  dispatchEvent(new CustomEvent('er-toast', { detail: { text, kind } }));

export async function downloadBlob(blob: Blob, name: string): Promise<boolean> {
  const ns = await downloadsNs();
  if (ns) {
    try {
      await ns.save({ filename: name, data: blob });
      notify(`Saved ${name}`, 'success');
      return true;
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'declined') notify('Download cancelled.');
      else if (code === 'rate_limited') notify('Another save is already open — try again in a moment.', 'error');
      else notify(`This view can't save files (${code || 'unavailable'}). Your export is kept in Exported Files — open the app in a browser to download it.`, 'error');
      return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}

// Object URL cache with explicit release so editors don't leak blob URLs.
export class UrlCache {
  private map = new Map<string, string>();
  get(id: string, blob: Blob) {
    let u = this.map.get(id);
    if (!u) { u = URL.createObjectURL(blob); this.map.set(id, u); }
    return u;
  }
  release() {
    this.map.forEach((u) => URL.revokeObjectURL(u));
    this.map.clear();
  }
}
