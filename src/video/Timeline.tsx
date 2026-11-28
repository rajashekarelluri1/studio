import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import { Eye, EyeOff, Film, Music, Plus, Trash2, Type, Volume2, VolumeX, Sparkles } from 'lucide-react';
import { IconBtn, cx } from '../components/ui';
import { clipEnd, getPeaks } from './engine';
import { useTime, type TimeStore } from './timeStore';
import type { Clip, MediaRecord, Track, VideoDoc } from '../lib/types';

const HEAD = 148;
const ROW = { video: 56, audio: 48, text: 36 } as const;
const RULER = 26;

interface Props {
  doc: VideoDoc;
  set: (u: (d: VideoDoc) => VideoDoc, o?: { merge?: string }) => void;
  time: TimeStore;
  onSeek: (t: number) => void;
  selected: string | null;
  onSelect: (id: string | null) => void;
  pps: number;
  media: Map<string, MediaRecord>;
  onDropMedia: (mediaId: string, trackId: string, at: number) => void;
  onAddTrack: (type: Track['type']) => void;
  onDeleteTrack: (id: string) => void;
  onReject: (msg: string) => void;
}

const compatible = (c: Clip, t: Track) => (t.type === 'video' ? c.kind === 'video' || c.kind === 'image' : t.type === 'audio' ? c.kind === 'audio' : c.kind === 'text');

function overlaps(doc: VideoDoc, c: Clip) {
  const e = clipEnd(c);
  return doc.clips.find((o) => o.id !== c.id && o.trackId === c.trackId && o.start < e - 0.001 && clipEnd(o) > c.start + 0.001);
}

export default function Timeline(p: Props) {
  const { doc, pps } = p;
  const scroller = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: 'move' | 'l' | 'r'; id: string; x0: number; orig: Clip; snapshot: VideoDoc } | null>(null);
  const [guide, setGuide] = useState<number | null>(null);
  const duration = useMemo(() => doc.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0), [doc.clips]);
  const width = Math.max(duration + 10, 30) * pps;

  const rowTops = useMemo(() => {
    let y = 0;
    return doc.tracks.map((t) => { const top = y; y += ROW[t.type]; return { id: t.id, top, h: ROW[t.type] }; });
  }, [doc.tracks]);

  const tAt = (clientX: number) => {
    const r = scroller.current!.getBoundingClientRect();
    return Math.max(0, (clientX - r.left - HEAD + scroller.current!.scrollLeft) / pps);
  };
  const trackAt = (clientY: number) => {
    const r = rowsRef.current!.getBoundingClientRect();
    const y = clientY - r.top;
    return rowTops.find((rt) => y >= rt.top && y < rt.top + rt.h)?.id;
  };

  const snapPoints = (exclude: string) => {
    const pts = [0, p.time.get()];
    doc.clips.forEach((c) => { if (c.id !== exclude) pts.push(c.start, clipEnd(c)); });
    return pts;
  };
  const snap = (v: number, pts: number[]) => {
    const tol = 8 / pps;
    let best = v;
    let bd = tol;
    for (const s of pts) { const d = Math.abs(s - v); if (d < bd) { bd = d; best = s; } }
    return { v: best, snapped: best !== v || bd < tol };
  };

  const onClipDown = (e: RPE, c: Clip, mode: 'move' | 'l' | 'r') => {
    e.stopPropagation();
    if (e.button !== 0) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    p.onSelect(c.id);
    drag.current = { mode, id: c.id, x0: e.clientX, orig: c, snapshot: doc };
  };

  const onMove = (e: RPE) => {
    const d = drag.current;
    if (!d) return;
    if (Math.abs(e.clientX - d.x0) < 3 && (d.mode !== 'move' || trackAt(e.clientY) === d.orig.trackId)) return;
    const dt = (e.clientX - d.x0) / pps;
    const o = d.orig;
    const pts = snapPoints(o.id);
    let next: Clip = o;
    if (d.mode === 'move') {
      let start = Math.max(0, o.start + dt);
      const len = clipEnd(o) - o.start;
      const a = snap(start, pts);
      const b = snap(start + len, pts);
      if (a.v !== start && Math.abs(a.v - start) <= Math.abs(b.v - (start + len))) { start = a.v; setGuide(a.v); }
      else if (b.v !== start + len) { start = b.v - len; setGuide(b.v); }
      else setGuide(null);
      const tid = trackAt(e.clientY);
      const track = doc.tracks.find((t) => t.id === tid);
      next = { ...o, start: Math.max(0, start), trackId: track && compatible(o, track) ? track.id : o.trackId };
    } else if (o.kind === 'text') {
      if (d.mode === 'l') {
        const s = snap(Math.min(o.start + o.duration - 0.1, Math.max(0, o.start + dt)), pts);
        setGuide(s.v);
        next = { ...o, start: s.v, duration: o.duration + (o.start - s.v) };
      } else {
        const s = snap(Math.max(o.start + 0.1, o.start + o.duration + dt), pts);
        setGuide(s.v);
        next = { ...o, duration: s.v - o.start };
      }
    } else {
      const m = p.media.get(o.mediaId);
      const maxOut = o.kind === 'image' ? Infinity : m?.duration ?? o.out;
      if (d.mode === 'l') {
        let start = snap(o.start + dt, pts).v;
        let inP = o.in + (start - o.start) * o.speed;
        if (o.kind === 'image') { inP = 0; }
        if (o.kind !== 'image' && inP < 0) { inP = 0; start = o.start - o.in / o.speed; }
        if (start < 0) { inP += -start * o.speed; start = 0; }
        const outP = o.kind === 'image' ? o.out - (start - o.start) : o.out;
        if ((outP - inP) / o.speed < 0.1) return;
        setGuide(start);
        next = { ...o, start, in: inP, out: outP };
      } else {
        const endT = snap(clipEnd(o) + dt, pts).v;
        let outP = o.in + (endT - o.start) * o.speed;
        outP = Math.min(maxOut, outP);
        if ((outP - o.in) / o.speed < 0.1) return;
        setGuide(o.start + (outP - o.in) / o.speed);
        next = { ...o, out: outP };
      }
    }
    p.set((doc0) => ({ ...doc0, clips: doc0.clips.map((c) => (c.id === o.id ? next : c)) }), { merge: 'tl-' + o.id + d.mode });
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    setGuide(null);
    if (!d) return;
    // resolve overlaps on drop: try placing right after the clip we landed on
    p.set((doc0) => {
      const c = doc0.clips.find((x) => x.id === d.id);
      if (!c) return doc0;
      const hit = overlaps(doc0, c);
      if (!hit) return doc0;
      if (d.mode === 'move') {
        const moved = { ...c, start: clipEnd(hit) };
        if (!overlaps(doc0, moved)) return { ...doc0, clips: doc0.clips.map((x) => (x.id === c.id ? moved : x)) };
      }
      p.onReject('Clips can’t overlap on the same track — move it to another track or a free spot.');
      return { ...doc0, clips: doc0.clips.map((x) => (x.id === c.id ? d.orig : x)) };
    }, { merge: 'tl-' + d.id + d.mode });
  };

  // ruler ticks
  const ticks = useMemo(() => {
    const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    const step = steps.find((s) => s * pps >= 70) ?? 600;
    const out: number[] = [];
    for (let t = 0; t <= width / pps; t += step) out.push(+t.toFixed(3));
    return { step, out };
  }, [pps, width]);

  const startScrub = (e: RPE) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    p.onSeek(tAt(e.clientX));
    const mv = (ev: PointerEvent) => p.onSeek(tAt(ev.clientX));
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
  };

  return (
    <div ref={scroller} className="relative h-full overflow-auto bg-ink-900 select-none" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div style={{ width: width + HEAD }} className="relative min-h-full">
        {/* Ruler */}
        <div className="sticky top-0 z-20 flex" style={{ height: RULER }}>
          <div className="sticky left-0 z-10 flex items-center gap-0.5 border-b border-r border-white/5 bg-ink-850 px-1" style={{ width: HEAD }}>
            <IconBtn title="Add video track" className="h-6 w-6" onClick={() => p.onAddTrack('video')}><Film size={12} /></IconBtn>
            <IconBtn title="Add audio track" className="h-6 w-6" onClick={() => p.onAddTrack('audio')}><Music size={12} /></IconBtn>
            <IconBtn title="Add text track" className="h-6 w-6" onClick={() => p.onAddTrack('text')}><Type size={12} /></IconBtn>
            <Plus size={11} className="text-zinc-600" />
          </div>
          <div className="relative flex-1 cursor-ew-resize border-b border-white/5 bg-ink-850" onPointerDown={startScrub}>
            {ticks.out.map((t) => (
              <div key={t} className="absolute top-0 h-full border-l border-white/10" style={{ left: t * pps }}>
                <span className="absolute left-1 top-1 text-[10px] tabular-nums text-zinc-500">{t >= 60 ? `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}` : ticks.step < 1 ? t.toFixed(1) + 's' : t + 's'}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Rows */}
        <div ref={rowsRef} className="relative">
          {doc.tracks.map((tr) => (
            <div key={tr.id} className="flex border-b border-white/5" style={{ height: ROW[tr.type] }}
              onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-er-media')) e.preventDefault(); }}
              onDrop={(e) => { const id = e.dataTransfer.getData('application/x-er-media'); if (id) { e.preventDefault(); p.onDropMedia(id, tr.id, tAt(e.clientX)); } }}>
              <div className="group sticky left-0 z-10 flex items-center gap-1 border-r border-white/5 bg-ink-850 px-2" style={{ width: HEAD }}>
                <span className={cx('grid h-5 w-5 place-items-center rounded', tr.type === 'video' ? 'text-accent-300' : tr.type === 'audio' ? 'text-azure-400' : 'text-amber-300')}>
                  {tr.type === 'video' ? <Film size={12} /> : tr.type === 'audio' ? <Music size={12} /> : <Type size={12} />}
                </span>
                <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-300">{tr.name}</span>
                {tr.type !== 'text' && <IconBtn title={tr.muted ? 'Unmute track' : 'Mute track'} className="h-6 w-6" onClick={() => p.set((d) => ({ ...d, tracks: d.tracks.map((t) => (t.id === tr.id ? { ...t, muted: !t.muted } : t)) }))}>{tr.muted ? <VolumeX size={12} className="text-red-300" /> : <Volume2 size={12} />}</IconBtn>}
                {tr.type !== 'audio' && <IconBtn title={tr.hidden ? 'Show track' : 'Hide track'} className="h-6 w-6" onClick={() => p.set((d) => ({ ...d, tracks: d.tracks.map((t) => (t.id === tr.id ? { ...t, hidden: !t.hidden } : t)) }))}>{tr.hidden ? <EyeOff size={12} className="text-red-300" /> : <Eye size={12} />}</IconBtn>}
                <IconBtn title="Delete track" className="hidden h-6 w-6 group-hover:grid" onClick={() => p.onDeleteTrack(tr.id)}><Trash2 size={11} /></IconBtn>
              </div>
              <div className="relative flex-1" onPointerDown={(e) => { if (e.target === e.currentTarget) { p.onSelect(null); p.onSeek(tAt(e.clientX)); } }}>
                {doc.clips.filter((c) => c.trackId === tr.id).map((c) => (
                  <ClipView key={c.id} c={c} pps={pps} h={ROW[tr.type]} selected={p.selected === c.id} media={c.kind !== 'text' ? p.media.get(c.mediaId) : undefined} onDown={onClipDown} dim={tr.hidden || (tr.muted && tr.type === 'audio')} />
                ))}
              </div>
            </div>
          ))}
          {!doc.clips.length && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center text-xs text-zinc-500" style={{ left: HEAD }}>
              Drag media here from the left panel, or press + on a media file
            </div>
          )}
        </div>

        {guide != null && <div className="pointer-events-none absolute bottom-0 top-0 z-20 w-px bg-amber-300" style={{ left: HEAD + guide * pps }} />}
        <Playhead time={p.time} pps={pps} scroller={scroller} />
      </div>
    </div>
  );
}

function Playhead({ time, pps, scroller }: { time: TimeStore; pps: number; scroller: React.RefObject<HTMLDivElement> }) {
  const t = useTime(time);
  const x = HEAD + t * pps;
  // keep the playhead visible during playback
  useEffect(() => {
    const s = scroller.current;
    if (!s) return;
    if (x > s.scrollLeft + s.clientWidth - 40) s.scrollLeft = x - HEAD - 40;
    else if (x < s.scrollLeft + HEAD) s.scrollLeft = Math.max(0, x - HEAD - 40);
  }, [x, scroller]);
  return (
    <div className="pointer-events-none absolute bottom-0 top-0 z-30" style={{ left: x }}>
      <div className="absolute -left-[5px] top-0 h-3 w-[11px] rounded-b bg-white" />
      <div className="absolute bottom-0 left-0 top-0 w-px bg-white" />
    </div>
  );
}

const ClipView = memo(function ClipView({ c, pps, h, selected, media, onDown, dim }: {
  c: Clip; pps: number; h: number; selected: boolean; media?: MediaRecord; onDown: (e: RPE, c: Clip, mode: 'move' | 'l' | 'r') => void; dim: boolean;
}) {
  const left = c.start * pps;
  const w = Math.max(6, (clipEnd(c) - c.start) * pps);
  const color = c.kind === 'video' ? 'from-violet-600/80 to-violet-800/80 border-violet-400/40'
    : c.kind === 'image' ? 'from-fuchsia-600/70 to-purple-800/80 border-fuchsia-400/40'
    : c.kind === 'audio' ? 'from-sky-600/70 to-blue-900/80 border-sky-400/40'
    : 'from-amber-500/80 to-orange-700/80 border-amber-300/40';
  return (
    <div
      className={cx('group absolute top-1 bottom-1 cursor-grab overflow-hidden rounded-md border bg-gradient-to-b active:cursor-grabbing', color, selected && 'ring-2 ring-white', dim && 'opacity-40')}
      style={{ left, width: w }}
      onPointerDown={(e) => onDown(e, c, 'move')}
      title={c.name}
    >
      {(c.kind === 'video' || c.kind === 'image') && media?.thumbnail && (
        <div className="absolute inset-0 opacity-50" style={{ backgroundImage: `url(${media.thumbnail})`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' }} />
      )}
      {c.kind === 'audio' && media && <Wave media={media} c={c} w={w} h={h - 8} />}
      <div className="relative flex items-center gap-1 px-1.5 pt-0.5 text-[10px] font-medium text-white drop-shadow">
        {c.kind !== 'text' && c.transition.type !== 'none' && <Sparkles size={10} className="shrink-0 text-amber-200" />}
        <span className="truncate">{c.kind === 'text' ? c.text.replace(/\n/g, ' ') : c.name}</span>
        {c.kind !== 'text' && c.speed !== 1 && <span className="shrink-0 rounded bg-black/40 px-1">{c.speed}×</span>}
        {c.kind !== 'text' && c.muted && <VolumeX size={10} className="shrink-0" />}
      </div>
      <div className="absolute bottom-0 left-0 top-0 w-2 cursor-ew-resize bg-white/0 hover:bg-white/30" onPointerDown={(e) => onDown(e, c, 'l')} aria-label="Trim start" />
      <div className="absolute bottom-0 right-0 top-0 w-2 cursor-ew-resize bg-white/0 hover:bg-white/30" onPointerDown={(e) => onDown(e, c, 'r')} aria-label="Trim end" />
    </div>
  );
});

function Wave({ media, c, w, h }: { media: MediaRecord; c: { in: number; out: number; volume: number }; w: number; h: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  useEffect(() => { getPeaks(media.id, media.blob).then(setPeaks); }, [media]);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !peaks || !media.duration) return;
    const W = Math.min(4000, Math.round(w));
    cv.width = W; cv.height = h;
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, W, h);
    ctx.fillStyle = 'rgba(186,230,253,.7)';
    const a = c.in / media.duration;
    const b = c.out / media.duration;
    for (let x = 0; x < W; x += 2) {
      const i = Math.floor((a + ((b - a) * x) / W) * peaks.length);
      const v = (peaks[Math.min(peaks.length - 1, i)] || 0) * c.volume;
      const bh = Math.max(1, Math.min(1, v) * h * 0.9);
      ctx.fillRect(x, (h - bh) / 2, 1.5, bh);
    }
  }, [peaks, w, h, c.in, c.out, c.volume, media.duration]);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" />;
}
