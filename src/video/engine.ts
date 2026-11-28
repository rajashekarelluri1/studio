import { filterById } from '../lib/presets';
import type { Clip, MediaClip, TextClip, VideoAdjust, VideoDoc } from '../lib/types';

// ---------------------------------------------------------------------------
// Playback + compositing engine. One <video>/<audio> element per media clip
// (so transitions can show two clips at once), all audio routed through a
// Web Audio graph for per-clip gain, fades and export capture. Frames are
// composited on a canvas with GPU-accelerated 2D drawing and CSS filters.
// ---------------------------------------------------------------------------

export const clipEnd = (c: Clip) => (c.kind === 'text' ? c.start + c.duration : c.start + (c.out - c.in) / c.speed);
export const clipLen = (c: Clip) => clipEnd(c) - c.start;
export const docDuration = (d: VideoDoc) => d.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);

export const canvasFilterSupported = (() => {
  try {
    const c = document.createElement('canvas').getContext('2d')!;
    c.filter = 'blur(2px)';
    return c.filter === 'blur(2px)';
  } catch { return false; }
})();

export function cssFilter(a: VideoAdjust, scale = 1) {
  const f = filterById(a.filter);
  const fa = f.adjust;
  const b = (1 + (a.brightness + (fa.brightness ?? 0)) / 100) * Math.pow(2, (a.exposure + (fa.exposure ?? 0)) / 50);
  const c = 1 + (a.contrast + (fa.contrast ?? 0)) / 100;
  const s = 1 + (a.saturation + (fa.saturation ?? 0)) / 100;
  const parts = [`brightness(${b.toFixed(3)})`, `contrast(${Math.max(0, c).toFixed(3)})`, `saturate(${Math.max(0, s).toFixed(3)})`];
  if (f.grayscale) parts.push(`grayscale(${f.grayscale})`);
  if (f.sepia) parts.push(`sepia(${f.sepia})`);
  if (f.hue) parts.push(`hue-rotate(${f.hue}deg)`);
  if (a.blur > 0) parts.push(`blur(${(a.blur * scale).toFixed(2)}px)`);
  return parts.join(' ');
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

export type MediaGetter = (mediaId: string) => Promise<{ blob: Blob; kind: string } | undefined>;

interface ElEntry { el: HTMLMediaElement; url: string; gain: GainNode | null; src: MediaElementAudioSourceNode | null; mediaId: string; ready: boolean }

export class VideoEngine {
  doc: VideoDoc;
  time = 0;
  playing = false;
  onTime?: (t: number) => void;
  onEnded?: () => void;
  onFrame?: () => void;

  private els = new Map<string, ElEntry>();
  private images = new Map<string, ImageBitmap>();
  private loadingImages = new Set<string>();
  private actx: AudioContext | null = null;
  private master: GainNode | null = null;
  private exportDest: MediaStreamAudioDestinationNode | null = null;
  private raf = 0;
  private clockStart = 0;
  private timeStart = 0;
  private endAt = 0;
  private targets: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }[] = [];
  private dirty = true;
  private disposed = false;

  constructor(doc: VideoDoc, private getMedia: MediaGetter) {
    this.doc = doc;
  }

  // ---------- setup ----------
  attach(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false })!;
    this.targets = [{ canvas, ctx }];
    this.requestDraw();
  }

  private audio() {
    if (!this.actx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.actx = new AC();
      this.master = this.actx.createGain();
      this.master.connect(this.actx.destination);
      this.els.forEach((e) => this.wireAudio(e));
    }
    return this.actx;
  }

  private wireAudio(e: ElEntry) {
    if (!this.actx || e.src) return;
    try {
      e.src = this.actx.createMediaElementSource(e.el);
      e.gain = this.actx.createGain();
      e.gain.gain.value = 0;
      e.src.connect(e.gain).connect(this.master!);
    } catch (err) { console.warn('Audio routing failed', err); }
  }

  async resumeAudio() {
    const a = this.audio();
    if (a.state === 'suspended') await a.resume();
  }

  setDoc(doc: VideoDoc) {
    this.doc = doc;
    const live = new Set<string>();
    for (const c of doc.clips) {
      if (c.kind === 'text') continue;
      if (c.kind === 'image') { this.ensureImage(c.mediaId); continue; }
      live.add(c.id);
      const cur = this.els.get(c.id);
      if (cur && cur.mediaId === c.mediaId) continue;
      if (cur) this.dropEl(c.id);
      this.createEl(c);
    }
    for (const id of [...this.els.keys()]) if (!live.has(id)) this.dropEl(id);
    this.requestDraw();
  }

  private createEl(c: MediaClip) {
    const el = document.createElement(c.kind === 'audio' ? 'audio' : 'video') as HTMLMediaElement;
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    (el as HTMLVideoElement).playsInline = true;
    const entry: ElEntry = { el, url: '', gain: null, src: null, mediaId: c.mediaId, ready: false };
    this.els.set(c.id, entry);
    this.getMedia(c.mediaId).then((m) => {
      if (this.disposed || this.els.get(c.id) !== entry) return;
      if (!m) { console.warn('Missing media', c.mediaId); return; }
      entry.url = URL.createObjectURL(m.blob);
      el.src = entry.url;
      el.onloadeddata = () => { entry.ready = true; this.requestDraw(); };
      el.onseeked = () => this.requestDraw();
      if (this.actx) this.wireAudio(entry);
    });
  }

  private dropEl(id: string) {
    const e = this.els.get(id);
    if (!e) return;
    e.el.pause();
    try { e.src?.disconnect(); e.gain?.disconnect(); } catch { /* ignore */ }
    e.el.removeAttribute('src');
    e.el.load();
    if (e.url) URL.revokeObjectURL(e.url);
    this.els.delete(id);
  }

  private ensureImage(mediaId: string) {
    if (this.images.has(mediaId) || this.loadingImages.has(mediaId)) return;
    this.loadingImages.add(mediaId);
    this.getMedia(mediaId).then(async (m) => {
      if (!m || this.disposed) return;
      this.images.set(mediaId, await createImageBitmap(m.blob));
      this.requestDraw();
    }).finally(() => this.loadingImages.delete(mediaId));
  }

  dispose() {
    this.disposed = true;
    this.pause();
    cancelAnimationFrame(this.raf);
    [...this.els.keys()].forEach((id) => this.dropEl(id));
    this.images.forEach((b) => b.close());
    this.images.clear();
    this.actx?.close().catch(() => {});
  }

  // ---------- transport ----------
  get duration() { return docDuration(this.doc); }

  async play(until?: number) {
    if (this.playing) return;
    await this.resumeAudio();
    const dur = this.duration;
    if (dur <= 0) return;
    if (this.time >= dur - 0.02) this.time = 0;
    this.endAt = until ?? dur;
    this.playing = true;
    this.clockStart = performance.now();
    this.timeStart = this.time;
    this.loop();
  }

  pause() {
    this.playing = false;
    this.els.forEach((e) => { if (!e.el.paused) e.el.pause(); if (e.gain) e.gain.gain.value = 0; });
    this.requestDraw();
  }

  seek(t: number) {
    this.time = Math.max(0, Math.min(t, Math.max(0, this.duration)));
    if (this.playing) { this.clockStart = performance.now(); this.timeStart = this.time; }
    this.syncElements(false);
    this.onTime?.(this.time);
    this.requestDraw();
  }

  requestDraw() {
    this.dirty = true;
    if (!this.playing) {
      cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame(() => {
        if (this.playing) return;
        this.syncElements(false);
        this.drawAll();
      });
    }
  }

  private loop = () => {
    if (!this.playing) return;
    this.time = this.timeStart + (performance.now() - this.clockStart) / 1000;
    if (this.time >= this.endAt) {
      this.time = this.endAt;
      this.syncElements(true);
      this.drawAll();
      this.pause();
      this.onTime?.(this.time);
      this.onEnded?.();
      return;
    }
    this.syncElements(true);
    this.drawAll();
    this.onTime?.(this.time);
    this.raf = requestAnimationFrame(this.loop);
  };

  // Which media clips need their element at time t, and at what source time.
  private wanted(t: number) {
    const out = new Map<string, { src: number; active: boolean; gain: number }>();
    const fps = this.doc.fps || 30;
    for (const track of this.doc.tracks) {
      if (track.type === 'text') continue;
      const clips = this.doc.clips.filter((c): c is MediaClip => c.trackId === track.id && c.kind !== 'text').sort((a, b) => a.start - b.start);
      clips.forEach((c, i) => {
        const end = clipEnd(c);
        if (c.kind !== 'image' && t >= c.start && t < end) {
          const local = t - c.start;
          let g = track.muted || c.muted ? 0 : c.volume;
          if (c.fadeIn > 0 && local < c.fadeIn) g *= local / c.fadeIn;
          if (c.fadeOut > 0 && end - t < c.fadeOut) g *= (end - t) / c.fadeOut;
          // audio crossfade into this clip during its transition
          const prev = clips[i - 1];
          if (c.transition.type !== 'none' && prev && Math.abs(clipEnd(prev) - c.start) < 0.05 && local < c.transition.duration) g *= local / c.transition.duration;
          out.set(c.id, { src: c.in + local * c.speed, active: true, gain: g });
        }
        // hold the outgoing clip's last frame during the next clip's transition
        const next = clips[i + 1];
        if (c.kind === 'video' && next && next.transition.type !== 'none' && Math.abs(next.start - end) < 0.05 && t >= end && t < end + next.transition.duration) {
          out.set(c.id, { src: Math.max(c.in, c.out - 1 / fps), active: false, gain: 0 });
        }
        // pre-roll: park upcoming clips on their first frame
        if (this.playing && c.kind !== 'image' && t < c.start && c.start - t < 1.5 && !out.has(c.id)) out.set(c.id, { src: c.in, active: false, gain: 0 });
      });
    }
    return out;
  }

  private syncElements(playing: boolean) {
    const want = this.wanted(this.time);
    for (const [id, e] of this.els) {
      const w = want.get(id);
      const clip = this.doc.clips.find((c) => c.id === id) as MediaClip | undefined;
      if (!w || !clip) {
        if (!e.el.paused) e.el.pause();
        if (e.gain) e.gain.gain.value = 0;
        continue;
      }
      if (e.gain) e.gain.gain.value = playing ? w.gain : 0;
      if (playing && w.active) {
        if (e.el.playbackRate !== clip.speed) e.el.playbackRate = clip.speed;
        if (e.el.paused) {
          if (Math.abs(e.el.currentTime - w.src) > 0.05) e.el.currentTime = w.src;
          e.el.play().catch(() => {});
        } else if (Math.abs(e.el.currentTime - w.src) > 0.3) {
          e.el.currentTime = w.src;
        }
      } else {
        if (!e.el.paused) e.el.pause();
        if (Math.abs(e.el.currentTime - w.src) > 0.02 && !e.el.seeking) e.el.currentTime = w.src;
      }
    }
  }

  // ---------- drawing ----------
  private drawAll() {
    for (const t of this.targets) this.drawFrame(t.ctx, t.canvas.width, t.canvas.height, this.time);
    this.dirty = false;
    this.onFrame?.();
  }

  drawFrame(ctx: CanvasRenderingContext2D, W: number, H: number, t: number) {
    const d = this.doc;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.fillStyle = d.background || '#000';
    ctx.fillRect(0, 0, W, H);
    const scale = W / d.width;

    // bottom track first: tracks are listed top → bottom in the UI
    const tracks = [...d.tracks].reverse();
    for (const track of tracks) {
      if (track.hidden) continue;
      if (track.type === 'video') {
        const clips = d.clips.filter((c): c is MediaClip => c.trackId === track.id && c.kind !== 'text' && c.kind !== 'audio').sort((a, b) => a.start - b.start);
        clips.forEach((c, i) => {
          const end = clipEnd(c);
          if (t < c.start || t >= end) return;
          const local = t - c.start;
          const prev = clips[i - 1];
          const tr = c.transition;
          const inTransition = tr.type !== 'none' && local < tr.duration;
          const p = inTransition ? local / tr.duration : 1;
          const hasPrev = inTransition && prev && Math.abs(clipEnd(prev) - c.start) < 0.05;
          if (inTransition) this.drawTransition(ctx, W, H, scale, tr.type, p, hasPrev ? prev : null, c, t);
          else this.drawMedia(ctx, W, H, scale, c, t, 1);
        });
      } else if (track.type === 'text') {
        for (const c of d.clips) if (c.kind === 'text' && c.trackId === track.id && t >= c.start && t < clipEnd(c)) this.drawText(ctx, W, H, c, t);
      }
    }
    ctx.restore();
  }

  private drawTransition(ctx: CanvasRenderingContext2D, W: number, H: number, s: number, type: string, p: number, a: MediaClip | null, b: MediaClip, t: number) {
    const e = easeOut(p);
    const drawA = (alpha = 1) => { if (a) this.drawMedia(ctx, W, H, s, a, Math.min(t, clipEnd(a) - 0.001), alpha); };
    switch (type) {
      case 'crossfade':
        drawA(1);
        this.drawMedia(ctx, W, H, s, b, t, p);
        break;
      case 'fadeblack':
        if (p < 0.5) { drawA(1); ctx.fillStyle = `rgba(0,0,0,${p * 2})`; ctx.fillRect(0, 0, W, H); }
        else { this.drawMedia(ctx, W, H, s, b, t, 1); ctx.fillStyle = `rgba(0,0,0,${(1 - p) * 2})`; ctx.fillRect(0, 0, W, H); }
        break;
      case 'wipeleft':
        drawA(1);
        ctx.save(); ctx.beginPath(); ctx.rect(W * (1 - e), 0, W * e + 1, H); ctx.clip();
        ctx.fillStyle = this.doc.background; ctx.fillRect(0, 0, W, H);
        this.drawMedia(ctx, W, H, s, b, t, 1); ctx.restore();
        break;
      case 'slideleft':
        ctx.save(); ctx.translate(-W * e, 0); drawA(1); ctx.restore();
        ctx.save(); ctx.translate(W * (1 - e), 0);
        ctx.fillStyle = this.doc.background; ctx.fillRect(0, 0, W, H);
        this.drawMedia(ctx, W, H, s, b, t, 1); ctx.restore();
        break;
      case 'zoom':
        drawA(1 - p);
        ctx.save(); ctx.translate(W / 2, H / 2); const z = 0.6 + 0.4 * e; ctx.scale(z, z); ctx.translate(-W / 2, -H / 2);
        this.drawMedia(ctx, W, H, s, b, t, p); ctx.restore();
        break;
      default:
        this.drawMedia(ctx, W, H, s, b, t, 1);
    }
  }

  private drawMedia(ctx: CanvasRenderingContext2D, W: number, H: number, s: number, c: MediaClip, t: number, alphaMul: number) {
    let src: CanvasImageSource | null = null;
    let sw = 0;
    let sh = 0;
    if (c.kind === 'image') {
      const b = this.images.get(c.mediaId);
      if (!b) return;
      src = b; sw = b.width; sh = b.height;
    } else {
      const e = this.els.get(c.id);
      const v = e?.el as HTMLVideoElement | undefined;
      if (!v || v.readyState < 2 || !v.videoWidth) return;
      src = v; sw = v.videoWidth; sh = v.videoHeight;
    }
    const tf = c.transform;
    const cl = { l: tf.crop.l * sw, t: tf.crop.t * sh, w: sw * (1 - tf.crop.l - tf.crop.r), h: sh * (1 - tf.crop.t - tf.crop.b) };
    if (cl.w <= 1 || cl.h <= 1) return;
    const k = (tf.fit === 'cover' ? Math.max(W / cl.w, H / cl.h) : Math.min(W / cl.w, H / cl.h)) * tf.scale;
    const dw = cl.w * k;
    const dh = cl.h * k;
    const local = t - c.start;
    const end = clipLen(c);
    let alpha = tf.opacity * alphaMul;
    if (c.fadeIn > 0 && local < c.fadeIn) alpha *= local / c.fadeIn;
    if (c.fadeOut > 0 && end - local < c.fadeOut) alpha *= Math.max(0, (end - local) / c.fadeOut);
    if (alpha <= 0.001) return;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(W / 2 + tf.x * W, H / 2 + tf.y * H);
    ctx.rotate((tf.rotation * Math.PI) / 180);
    ctx.scale(tf.flipH ? -1 : 1, tf.flipV ? -1 : 1);
    ctx.filter = cssFilter(c.adjust, s);
    ctx.drawImage(src, cl.l, cl.t, cl.w, cl.h, -dw / 2, -dh / 2, dw, dh);
    ctx.filter = 'none';
    const f = filterById(c.adjust.filter);
    const temp = c.adjust.temperature + (f.adjust.temperature ?? 0);
    if (temp) {
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = alpha * Math.min(1, Math.abs(temp) / 100) * 0.85;
      ctx.fillStyle = temp > 0 ? '#ff8a1f' : '#1f8bff';
      ctx.fillRect(-dw / 2, -dh / 2, dw, dh);
      ctx.globalCompositeOperation = 'source-over';
    }
    const vig = c.adjust.vignette + (f.adjust.vignette ?? 0);
    if (vig > 0) {
      ctx.globalAlpha = alpha * Math.min(1, vig / 100);
      const r = Math.hypot(dw, dh) / 2;
      const g = ctx.createRadialGradient(0, 0, r * 0.35, 0, 0, r);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.9)');
      ctx.fillStyle = g;
      ctx.fillRect(-dw / 2, -dh / 2, dw, dh);
    }
    ctx.restore();
  }

  private drawText(ctx: CanvasRenderingContext2D, W: number, H: number, c: TextClip, t: number) {
    const local = t - c.start;
    const remain = c.duration - local;
    const size = (c.size / 1000) * H;
    let alpha = 1;
    let dy = 0;
    let sc = 1;
    let text = c.text;
    const inT = Math.min(0.5, c.duration / 3);
    switch (c.animation) {
      case 'fade': alpha = Math.min(1, local / inT, remain / inT); break;
      case 'slideup': { const p = Math.min(1, local / inT); alpha = Math.min(p, remain / inT); dy = (1 - easeOut(p)) * size * 1.2; break; }
      case 'pop': { const p = Math.min(1, local / (inT * 0.8)); sc = p < 1 ? 0.5 + 0.5 * easeOut(p) + Math.sin(p * Math.PI) * 0.12 : 1; alpha = Math.min(1, p * 2, remain / inT); break; }
      case 'typewriter': { const n = Math.ceil(text.length * Math.min(1, local / Math.min(c.duration * 0.6, text.length * 0.06))); text = text.slice(0, n); break; }
    }
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.font = `${c.italic ? 'italic ' : ''}${c.bold ? '700' : '400'} ${size}px "${c.font}", sans-serif`;
    ctx.textAlign = c.align;
    ctx.textBaseline = 'middle';
    const lines = text.split('\n');
    const lh = size * 1.22;
    const x = c.x * W;
    const y = c.y * H + dy;
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    if (c.bg) {
      const widths = c.text.split('\n').map((l) => ctx.measureText(l).width);
      const bw = Math.max(...widths) + size * 0.8;
      const bh = lines.length * lh + size * 0.4;
      const bx = c.align === 'left' ? -size * 0.4 : c.align === 'right' ? -bw + size * 0.4 : -bw / 2;
      ctx.fillStyle = c.bg;
      ctx.beginPath();
      ctx.roundRect?.(bx, -bh / 2, bw, bh, size * 0.2);
      if (!ctx.roundRect) ctx.rect(bx, -bh / 2, bw, bh);
      ctx.fill();
    }
    lines.forEach((ln, i) => {
      const ly = (i - (lines.length - 1) / 2) * lh;
      if (c.stroke) { ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(2, size * 0.12); ctx.strokeStyle = c.stroke; ctx.strokeText(ln, 0, ly); }
      else if (!c.bg) { ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = size * 0.2; ctx.shadowOffsetY = size * 0.04; }
      ctx.fillStyle = c.color;
      ctx.fillText(ln, 0, ly);
      ctx.shadowColor = 'transparent';
    });
    ctx.restore();
  }

  // ---------- export ----------
  // Real-time render of the whole timeline into a MediaRecorder stream.
  async record(opts: {
    canvas: HTMLCanvasElement; fps: number; mime: string; videoBitsPerSecond: number;
    onProgress: (p: number) => void; signal: AbortSignal;
  }): Promise<Blob> {
    const { canvas, fps, mime } = opts;
    this.pause();
    await this.resumeAudio();
    const actx = this.audio();
    this.exportDest = actx.createMediaStreamDestination();
    this.master!.disconnect();
    this.master!.connect(this.exportDest);

    const ctx = canvas.getContext('2d', { alpha: false })!;
    const prevTargets = this.targets;
    this.targets = [{ canvas, ctx }];
    // draw first frame before capture starts
    this.time = 0;
    this.syncElements(false);
    await this.waitForSeeks(4000);
    this.drawAll();

    const vStream = canvas.captureStream(fps);
    const tracks = [...vStream.getVideoTracks(), ...this.exportDest.stream.getAudioTracks()];
    const stream = new MediaStream(tracks);
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: opts.videoBitsPerSecond, audioBitsPerSecond: 192_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise<void>((res, rej) => {
      rec.onstop = () => res();
      rec.onerror = (e) => rej(new Error('Recorder error: ' + ((e as unknown as { error?: Error }).error?.message ?? 'unknown')));
    });

    const restore = () => {
      this.targets = prevTargets;
      try { this.master!.disconnect(); this.master!.connect(actx.destination); } catch { /* ignore */ }
      tracks.forEach((t) => t.stop());
      this.exportDest = null;
      this.onEnded = undefined;
    };

    const dur = this.duration;
    const prevTime = this.onTime;
    try {
      rec.start(500);
      const done = new Promise<void>((res) => { this.onEnded = () => res(); });
      this.onTime = (t) => { opts.onProgress(Math.min(1, t / dur)); prevTime?.(t); };
      const aborted = new Promise<void>((_, rej) => opts.signal.addEventListener('abort', () => rej(new DOMException('Export cancelled', 'AbortError'))));
      await this.play(dur);
      await Promise.race([done, aborted]);
      // let the encoder flush the final frames
      await new Promise((r) => setTimeout(r, 250));
      rec.stop();
      await stopped;
    } catch (e) {
      this.pause();
      if (rec.state !== 'inactive') rec.stop();
      throw e;
    } finally {
      this.onTime = prevTime;
      restore();
      this.seek(0);
    }
    return new Blob(chunks, { type: mime.split(';')[0] });
  }

  private waitForSeeks(timeout: number) {
    const start = performance.now();
    return new Promise<void>((res) => {
      const check = () => {
        const busy = [...this.els.values()].some((e) => e.el.seeking || (e.url && e.el.readyState < 2));
        if (!busy || performance.now() - start > timeout) res(); else setTimeout(check, 50);
      };
      check();
    });
  }
}

export function pickRecorderMimes() {
  const aac = 'Plays everywhere, including QuickTime, iPhone and Windows.';
  const opus = 'Plays in Chrome, Edge, Firefox, VLC and uploads to YouTube/Instagram; some Apple apps can\'t play Opus audio.';
  const cands = [
    { mime: 'video/mp4;codecs=avc1.640028,mp4a.40.2', label: 'MP4 · H.264 + AAC', ext: 'mp4', note: aac },
    { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', label: 'MP4 · H.264 + AAC', ext: 'mp4', note: aac },
    { mime: 'video/mp4;codecs=avc1,mp4a.40.2', label: 'MP4 · H.264 + AAC', ext: 'mp4', note: aac },
    { mime: 'video/mp4;codecs=avc1.640028,opus', label: 'MP4 · H.264 + Opus', ext: 'mp4', note: opus },
    { mime: 'video/mp4;codecs=avc1,opus', label: 'MP4 · H.264 + Opus', ext: 'mp4', note: opus },
    { mime: 'video/webm;codecs=vp9,opus', label: 'WebM · VP9 + Opus', ext: 'webm', note: 'Open web format. Plays in Chrome, Firefox, Edge and VLC; not in QuickTime.' },
    { mime: 'video/webm;codecs=vp8,opus', label: 'WebM · VP8 + Opus', ext: 'webm', note: 'Open web format. Plays in Chrome, Firefox, Edge and VLC; not in QuickTime.' },
  ];
  if (typeof MediaRecorder === 'undefined') return [];
  const ok = cands.filter((c) => { try { return MediaRecorder.isTypeSupported(c.mime); } catch { return false; } });
  const mp4 = ok.find((c) => c.ext === 'mp4');
  const webm = ok.find((c) => c.ext === 'webm');
  return [mp4, webm].filter(Boolean) as typeof cands;
}

// ---------- waveform peaks (for audio clips on the timeline) ----------
const peakCache = new Map<string, Promise<Float32Array | null>>();
export function getPeaks(mediaId: string, blob: Blob, buckets = 1200) {
  let p = peakCache.get(mediaId);
  if (!p) {
    p = (async () => {
      if (blob.size > 80 * 1024 * 1024) return null;
      const AC = window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
      const ac = new AC(1, 44100, 44100);
      const buf = await ac.decodeAudioData(await blob.arrayBuffer());
      const data = buf.getChannelData(0);
      const out = new Float32Array(buckets);
      const step = Math.max(1, Math.floor(data.length / buckets));
      for (let i = 0; i < buckets; i++) {
        let m = 0;
        for (let j = i * step; j < Math.min(data.length, (i + 1) * step); j += 8) m = Math.max(m, Math.abs(data[j]));
        out[i] = m;
      }
      return out;
    })().catch(() => null);
    peakCache.set(mediaId, p);
  }
  return p;
}
