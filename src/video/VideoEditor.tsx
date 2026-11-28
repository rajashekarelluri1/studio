import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronFirst, ChevronLast, Copy, Download, Film, Image as ImageIcon, Loader2, Pause, Play, Scissors, SkipBack, SkipForward,
  Sparkles, Trash2, Type, Wand2, ZoomIn, ZoomOut, ClipboardPaste, Subtitles, Settings2,
} from 'lucide-react';
import { Button, Field, IconBtn, Slider, cx, inputCls, useToast } from '../components/ui';
import { MediaPanel, PanelTitle, RecoveryBanner, TopBar } from '../components/EditorChrome';
import { useLocalWorkspace } from '../lib/localWorkspace';
import { getMedia, listMedia, uid } from '../lib/db';
import { useProject } from '../lib/useProject';
import { fmtTime, thumbFrom } from '../lib/media';
import { FILTERS, FONTS, VIDEO_ASPECTS } from '../lib/presets';
import { navigate } from '../lib/router';
import { VideoEngine, canvasFilterSupported, clipEnd, docDuration } from './engine';
import Timeline from './Timeline';
import ExportDialog from './ExportDialog';
import { createTimeStore, useTime } from './timeStore';
import type { Clip, MediaClip, MediaRecord, TextClip, Track, TransitionType, VideoDoc } from '../lib/types';
import { defaultTransform, zeroVideoAdjust } from '../lib/types';

type Left = 'media' | 'text' | 'transitions' | 'filters';

const TRANSITIONS: { id: TransitionType; label: string }[] = [
  { id: 'none', label: 'None (cut)' }, { id: 'crossfade', label: 'Cross dissolve' }, { id: 'fadeblack', label: 'Dip to black' },
  { id: 'wipeleft', label: 'Wipe' }, { id: 'slideleft', label: 'Slide' }, { id: 'zoom', label: 'Zoom in' },
];

const TEXT_PRESETS: { label: string; p: Partial<TextClip> }[] = [
  { label: 'Big title', p: { text: 'Your Title', size: 110, bold: true, font: 'Fraunces', y: 0.5, animation: 'pop' } },
  { label: 'Cinematic title', p: { text: 'THE JOURNEY', size: 70, font: 'Fraunces', y: 0.5, animation: 'fade', color: '#f5f0e6' } },
  { label: 'Lower third', p: { text: 'Elluri Rajashekar\nCreator', size: 42, bold: true, x: 0.06, y: 0.8, align: 'left', bg: 'rgba(124,58,237,0.85)', animation: 'slideup' } },
  { label: 'Subtitle', p: { text: 'Subtitle text', size: 44, y: 0.88, bg: 'rgba(0,0,0,0.6)', animation: 'none', subtitle: true } },
  { label: 'Typewriter', p: { text: 'Once upon a time…', size: 60, font: 'Courier New', y: 0.5, animation: 'typewriter' } },
  { label: 'Outlined caption', p: { text: 'WOW!', size: 120, bold: true, font: 'Impact', y: 0.3, stroke: '#000000', animation: 'pop', color: '#facc15' } },
];

export default function VideoEditor({ projectId }: { projectId: string }) {
  const { workspace } = useLocalWorkspace();
  const toast = useToast();
  const previewRef = useRef<HTMLCanvasElement>(null);
  const makeThumb = useCallback(async () => {
    const c = previewRef.current;
    if (!c || !c.width) return undefined;
    return thumbFrom(c, c.width, c.height, 360);
  }, []);
  const P = useProject<VideoDoc>(projectId, makeThumb);
  const doc = P.doc;
  const set = P.set;

  const [media, setMedia] = useState<Map<string, MediaRecord>>(new Map());
  const refreshMedia = useCallback(async () => { setMedia(new Map((await listMedia(workspace.id)).map((m) => [m.id, m]))); }, [workspace.id]);
  useEffect(() => { refreshMedia(); }, [refreshMedia]);

  const timeStore = useMemo(() => createTimeStore(), []);
  const engine = useRef<VideoEngine | null>(null);
  const [playing, setPlaying] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [left, setLeft] = useState<Left>('media');
  const [pps, setPps] = useState(60);
  const [exportOpen, setExportOpen] = useState(false);
  const clipboard = useRef<Clip | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState({ w: 640, h: 360 });

  // engine lifecycle
  useEffect(() => {
    if (!P.ready || engine.current) return;
    const e = new VideoEngine(doc, async (id) => {
      const m = await getMedia(workspace.id, id);
      return m ? { blob: m.blob, kind: m.kind } : undefined;
    });
    e.onTime = (t) => timeStore.set(t);
    engine.current = e;
    if (previewRef.current) e.attach(previewRef.current);
    e.setDoc(doc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [P.ready, workspace.id]);
  useEffect(() => () => { engine.current?.dispose(); engine.current = null; }, []);
  useEffect(() => { if (doc && engine.current) engine.current.setDoc(doc); }, [doc]);

  // preview canvas sizing
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [P.ready]);
  const fit = doc ? Math.min((stage.w - 24) / doc.width, (stage.h - 24) / doc.height) : 1;
  const dispW = doc ? Math.max(1, Math.floor(doc.width * fit)) : 1;
  const dispH = doc ? Math.max(1, Math.floor(doc.height * fit)) : 1;
  useEffect(() => {
    const c = previewRef.current;
    if (!c || !doc) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.min(doc.width, Math.round(dispW * dpr));
    const h = Math.round((w * doc.height) / doc.width);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; engine.current?.attach(c); }
  }, [dispW, dispH, doc?.width, doc?.height]); // eslint-disable-line react-hooks/exhaustive-deps

  const duration = doc ? docDuration(doc) : 0;
  const fps = doc?.fps || 30;
  const selected = doc?.clips.find((c) => c.id === sel) ?? null;

  // ---- transport ----
  const togglePlay = useCallback(async () => {
    const e = engine.current;
    if (!e) return;
    if (e.playing) { e.pause(); setPlaying(false); return; }
    e.onEnded = () => setPlaying(false);
    setPlaying(true);
    await e.play();
    if (!e.playing) setPlaying(false);
  }, []);
  const seek = useCallback((t: number) => engine.current?.seek(t), []);
  const step = (n: number) => seek(Math.round((timeStore.get() + n / fps) * fps) / fps);

  // ---- edit helpers ----
  const findTrack = (type: Track['type'], prefer?: string) => {
    const tracks = doc!.tracks.filter((t) => t.type === type);
    return tracks.find((t) => t.name === prefer) ?? tracks[tracks.length - 1] ?? tracks[0];
  };
  const trackEnd = (trackId: string) => doc!.clips.filter((c) => c.trackId === trackId).reduce((m, c) => Math.max(m, clipEnd(c)), 0);
  const firstFree = (trackId: string, at: number, len: number, d: VideoDoc) => {
    let s = at;
    for (let i = 0; i < 50; i++) {
      const hit = d.clips.find((o) => o.trackId === trackId && o.start < s + len - 0.001 && clipEnd(o) > s + 0.001);
      if (!hit) return s;
      s = clipEnd(hit);
    }
    return s;
  };

  const makeClip = (m: MediaRecord, trackId: string, start: number): MediaClip => ({
    id: uid(), trackId, kind: m.kind, mediaId: m.id, name: m.name, start, in: 0, out: m.kind === 'image' ? 5 : m.duration || 5,
    speed: 1, volume: 1, muted: false, fadeIn: 0, fadeOut: 0, adjust: { ...zeroVideoAdjust }, transform: structuredClone(defaultTransform),
    transition: { type: 'none', duration: 0.8 },
  });

  const addMedia = (m: MediaRecord, trackId?: string, at?: number) => {
    if (!doc) return;
    setMedia((mm) => new Map(mm).set(m.id, m));
    let track = trackId ? doc.tracks.find((t) => t.id === trackId) : undefined;
    const needType: Track['type'] = m.kind === 'audio' ? 'audio' : 'video';
    if (!track || track.type !== needType) track = findTrack(needType, needType === 'video' ? 'Main' : 'Music');
    if (!track) {
      const nt: Track = { id: uid(), type: needType, name: needType === 'video' ? 'Video' : 'Audio', muted: false, hidden: false };
      set((d) => ({ ...d, tracks: needType === 'audio' ? [...d.tracks, nt] : [nt, ...d.tracks] }));
      track = nt;
    }
    const clip = makeClip(m, track.id, 0);
    const len = (clip.out - clip.in) / clip.speed;
    set((d) => ({ ...d, clips: [...d.clips, { ...clip, start: firstFree(track!.id, at ?? trackEnd(track!.id), len, d) }] }));
    setSel(clip.id);
  };

  const onDropMedia = async (id: string, trackId: string, at: number) => {
    const m = media.get(id) ?? await getMedia(workspace.id, id);
    if (m) addMedia(m, trackId, at);
  };

  const addText = (p: Partial<TextClip>) => {
    if (!doc) return;
    let track = findTrack('text', p.subtitle ? 'Subtitles' : 'Titles');
    let tracks = doc.tracks;
    if (!track || (p.subtitle && track.name !== 'Subtitles')) {
      track = { id: uid(), type: 'text', name: p.subtitle ? 'Subtitles' : 'Titles', muted: false, hidden: false };
      tracks = [track, ...doc.tracks];
    }
    const c: TextClip = {
      id: uid(), trackId: track.id, kind: 'text', name: 'Text', start: 0, duration: 3, text: 'Text', font: 'Inter', size: 60, color: '#ffffff',
      bold: false, italic: false, x: 0.5, y: 0.5, align: 'center', bg: '', stroke: '', animation: 'fade', ...p,
    };
    set((d) => ({ ...d, tracks, clips: [...d.clips, { ...c, start: firstFree(track!.id, timeStore.get(), c.duration, { ...d, tracks }) }] }));
    setSel(c.id);
  };

  const updateClip = useCallback((id: string, patch: Partial<MediaClip> | Partial<TextClip>, merge?: string) => {
    set((d) => ({ ...d, clips: d.clips.map((c) => (c.id === id ? ({ ...c, ...patch } as Clip) : c)) }), merge ? { merge } : undefined);
  }, [set]);

  const splitAt = () => {
    if (!doc) return;
    const t = timeStore.get();
    const targets = (selected ? [selected] : doc.clips).filter((c) => t > c.start + 0.05 && t < clipEnd(c) - 0.05);
    if (!targets.length) { toast('Move the playhead over a clip to split it.'); return; }
    set((d) => {
      let clips = d.clips;
      for (const c of targets) {
        const local = t - c.start;
        let a: Clip, b: Clip;
        if (c.kind === 'text') {
          a = { ...c, duration: local };
          b = { ...c, id: uid(), start: t, duration: c.duration - local };
        } else {
          const cut = c.in + local * c.speed;
          a = { ...c, out: c.kind === 'image' ? local : cut, fadeOut: 0 };
          b = { ...c, id: uid(), start: t, in: c.kind === 'image' ? 0 : cut, out: c.kind === 'image' ? c.out - local : c.out, fadeIn: 0, transition: { ...c.transition, type: 'none' } };
        }
        clips = clips.flatMap((x) => (x.id === c.id ? [a, b] : [x]));
      }
      return { ...d, clips };
    });
  };

  const removeClip = (id: string, ripple = false) => {
    set((d) => {
      const c = d.clips.find((x) => x.id === id);
      if (!c) return d;
      const len = clipEnd(c) - c.start;
      return {
        ...d,
        clips: d.clips.filter((x) => x.id !== id).map((x) => (ripple && x.trackId === c.trackId && x.start >= clipEnd(c) - 0.001 ? { ...x, start: x.start - len } : x)),
      };
    });
    setSel(null);
  };
  const duplicateClip = (c: Clip) => {
    const n = { ...structuredClone(c), id: uid() } as Clip;
    set((d) => ({ ...d, clips: [...d.clips, { ...n, start: firstFree(c.trackId, clipEnd(c), clipEnd(c) - c.start, d) }] }));
    setSel(n.id);
  };
  const paste = () => {
    const c = clipboard.current;
    if (!c || !doc) return;
    const n = { ...structuredClone(c), id: uid() } as Clip;
    const trackOk = doc.tracks.some((t) => t.id === c.trackId);
    if (!trackOk) return toast('The original track no longer exists.', 'error');
    set((d) => ({ ...d, clips: [...d.clips, { ...n, start: firstFree(c.trackId, timeStore.get(), clipEnd(c) - c.start, d) }] }));
    setSel(n.id);
  };

  const addTrack = (type: Track['type']) => set((d) => {
    const n = d.tracks.filter((t) => t.type === type).length + 1;
    const t: Track = { id: uid(), type, name: `${type === 'video' ? 'Video' : type === 'audio' ? 'Audio' : 'Text'} ${n}`, muted: false, hidden: false };
    const tracks = [...d.tracks];
    const idx = type === 'audio' ? tracks.length : type === 'text' ? 0 : tracks.findIndex((x) => x.type === 'video');
    tracks.splice(Math.max(0, idx), 0, t);
    return { ...d, tracks };
  });
  const deleteTrack = (id: string) => {
    const n = doc!.clips.filter((c) => c.trackId === id).length;
    if (n) toast(`Track deleted with ${n} clip${n > 1 ? 's' : ''} — press Undo to restore.`);
    set((d) => ({ ...d, tracks: d.tracks.filter((t) => t.id !== id), clips: d.clips.filter((c) => c.trackId !== id) }));
  };

  const importSrt = async (file: File) => {
    const txt = await file.text();
    const toSec = (s: string) => { const m = s.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000 : NaN; };
    const blocks = txt.replace(/\r/g, '').split(/\n\n+/);
    const trackId = uid();
    const clips: TextClip[] = [];
    for (const b of blocks) {
      const lines = b.split('\n').filter(Boolean);
      const ti = lines.findIndex((l) => l.includes('-->'));
      if (ti < 0) continue;
      const [a, z] = lines[ti].split('-->').map(toSec);
      if (!isFinite(a) || !isFinite(z) || z <= a) continue;
      clips.push({ id: uid(), trackId, kind: 'text', name: 'Subtitle', start: a, duration: z - a, text: lines.slice(ti + 1).join('\n').replace(/<[^>]+>/g, ''), font: 'Inter', size: 44, color: '#ffffff', bold: false, italic: false, x: 0.5, y: 0.88, align: 'center', bg: 'rgba(0,0,0,0.6)', stroke: '', animation: 'none', subtitle: true });
    }
    if (!clips.length) return toast('No subtitles found in that file. Use the .srt format.', 'error');
    set((d) => ({ ...d, tracks: [{ id: trackId, type: 'text', name: 'Subtitles', muted: false, hidden: false }, ...d.tracks], clips: [...d.clips, ...clips] }));
    toast(`Imported ${clips.length} subtitles`, 'success');
  };

  // ---- keyboard ----
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || exportOpen) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (e.key === ' ') { e.preventDefault(); togglePlay(); }
      else if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) P.redo(); else P.undo(); }
      else if (mod && k === 'y') { e.preventDefault(); P.redo(); }
      else if (mod && k === 's') { e.preventDefault(); P.save(); }
      else if (mod && k === 'c' && selected) { clipboard.current = selected; toast('Clip copied'); }
      else if (mod && k === 'x' && selected) { clipboard.current = selected; removeClip(selected.id); toast('Clip cut — paste with Ctrl+V'); }
      else if (mod && k === 'v') { paste(); }
      else if (mod && k === 'd' && selected) { e.preventDefault(); duplicateClip(selected); }
      else if (k === 's' && !mod) splitAt();
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) { e.preventDefault(); removeClip(selected.id, e.shiftKey); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(e.shiftKey ? -fps : -1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(e.shiftKey ? fps : 1); }
      else if (e.key === 'Home') seek(0);
      else if (e.key === 'End') seek(duration);
      else if (e.key === '+' || e.key === '=') setPps((p) => Math.min(400, p * 1.25));
      else if (e.key === '-') setPps((p) => Math.max(5, p / 1.25));
    };
    addEventListener('keydown', h);
    return () => removeEventListener('keydown', h);
  });

  if (P.error) return <div className="grid h-full place-items-center p-6 text-center text-zinc-400"><div><p>{P.error}</p><Button className="mt-4" onClick={() => navigate('/app/video')}>Back to dashboard</Button></div></div>;
  if (!P.ready || !doc) return <div className="grid h-full place-items-center"><Loader2 className="animate-spin text-accent-400" /></div>;

  return (
    <div className="flex h-full flex-col bg-ink-950 text-zinc-200">
      <TopBar name={P.meta!.name} onRename={P.rename} back="/app/video" saveState={P.saveState} onSave={() => P.save()} canUndo={P.canUndo} canRedo={P.canRedo} undo={P.undo} redo={P.redo}>
        <Button size="sm" variant="primary" className="px-2 sm:px-3" aria-label="Export video" disabled={!duration} onClick={() => { engine.current?.pause(); setPlaying(false); setExportOpen(true); }}><Download size={14} /><span className="hidden sm:inline">Export</span></Button>
      </TopBar>
      {P.recovery && <RecoveryBanner at={P.recovery.at} onRestore={P.restoreRecovery} onDiscard={P.discardRecovery} />}
      {!canvasFilterSupported && <div className="border-b border-amber-500/20 bg-amber-950/40 px-4 py-1.5 text-xs text-amber-100">This browser doesn't support canvas filters, so brightness, contrast, saturation, blur and filter looks won't render. Use Chrome, Edge or Firefox for full colour tools.</div>}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* left */}
        <div className="flex shrink-0 border-b border-white/5 lg:w-[300px] lg:border-b-0 lg:border-r">
          <div className="flex flex-col gap-1 border-r border-white/5 bg-ink-900 p-2">
            {([['media', Film, 'Media'], ['text', Type, 'Text & subtitles'], ['transitions', Sparkles, 'Transitions'], ['filters', Wand2, 'Filters']] as const).map(([id, I, t]) => (
              <IconBtn key={id} title={t} active={left === id} onClick={() => setLeft(id)}><I size={18} /></IconBtn>
            ))}
          </div>
          <div className="panel-scroll max-h-56 flex-1 bg-ink-900/70 p-3 lg:max-h-none">
            {left === 'media' && (<><PanelTitle>Media</PanelTitle><MediaPanel kinds={['video', 'audio', 'image']} accept="video/*,audio/*,image/jpeg,image/png,image/webp" onAdd={(m) => addMedia(m)} /><p className="mt-3 text-[11px] text-zinc-500">Drag files onto a track, or press + to append. Audio goes to the Music track.</p></>)}
            {left === 'text' && (
              <div className="space-y-2">
                <PanelTitle>Titles</PanelTitle>
                {TEXT_PRESETS.map((t) => (
                  <button key={t.label} onClick={() => addText(t.p)} className="block w-full rounded-lg border border-white/5 bg-ink-800 px-3 py-2.5 text-left text-sm text-white hover:border-accent-500/40" style={{ fontFamily: t.p.font, fontWeight: t.p.bold ? 700 : 400 }}>{t.label}</button>
                ))}
                <PanelTitle>Subtitles</PanelTitle>
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-white/15 px-3 py-3 text-xs text-zinc-300 hover:border-accent-400">
                  <Subtitles size={15} /> Import .srt subtitles
                  <input type="file" accept=".srt,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importSrt(f); e.target.value = ''; }} />
                </label>
              </div>
            )}
            {left === 'transitions' && (
              <div className="space-y-2"><PanelTitle>Transitions</PanelTitle>
                <p className="text-[11px] text-zinc-500">Select a clip, then pick how it transitions in from the clip before it on the same track.</p>
                {TRANSITIONS.map((t) => (
                  <button key={t.id} disabled={!selected || selected.kind === 'text' || selected.kind === 'audio'} onClick={() => selected && updateClip(selected.id, { transition: { type: t.id, duration: (selected as MediaClip).transition.duration || 0.8 } })}
                    className={cx('block w-full rounded-lg border px-3 py-2 text-left text-sm disabled:opacity-40', selected && selected.kind !== 'text' && (selected as MediaClip).transition.type === t.id ? 'border-accent-400 bg-accent-500/10 text-white' : 'border-white/5 bg-ink-800')}>{t.label}</button>
                ))}
              </div>
            )}
            {left === 'filters' && (
              <div className="space-y-2"><PanelTitle>Filters & looks</PanelTitle>
                <div className="grid grid-cols-2 gap-2">
                  {FILTERS.map((f) => (
                    <button key={f.id} disabled={!selected || selected.kind === 'text' || selected.kind === 'audio'} onClick={() => selected && selected.kind !== 'text' && updateClip(selected.id, { adjust: { ...selected.adjust, filter: f.id } })}
                      className={cx('rounded-lg border px-2 py-2 text-xs disabled:opacity-40', selected && selected.kind !== 'text' && selected.adjust.filter === f.id ? 'border-accent-400 bg-accent-500/10 text-white' : 'border-white/5 bg-ink-800 text-zinc-300')}>{f.label}</button>
                  ))}
                </div>
                {!selected && <p className="text-[11px] text-zinc-500">Select a video or image clip first.</p>}
              </div>
            )}
          </div>
        </div>

        {/* preview */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div ref={stageRef} className="relative grid min-h-[200px] flex-1 place-items-center bg-[radial-gradient(circle_at_center,#14141c,#08080c)]">
            <canvas ref={previewRef} style={{ width: dispW, height: dispH }} className="rounded-sm bg-black shadow-2xl" aria-label="Video preview" />
            {!duration && <div className="pointer-events-none absolute text-center text-sm text-zinc-500">Add video, images or titles to start</div>}
          </div>
          <Transport time={timeStore} duration={duration} fps={fps} playing={playing} onPlay={togglePlay} seek={seek} step={step} />
        </div>

        {/* inspector */}
        <aside className="panel-scroll max-h-[40vh] shrink-0 border-t border-white/5 bg-ink-900 p-4 lg:max-h-none lg:w-80 lg:border-l lg:border-t-0">
          {selected ? (
            <ClipInspector c={selected} doc={doc} media={selected.kind !== 'text' ? media.get(selected.mediaId) : undefined} update={updateClip}
              onDelete={() => removeClip(selected.id)} onDuplicate={() => duplicateClip(selected)} />
          ) : <ProjectSettings doc={doc} set={set} />}
        </aside>
      </div>

      {/* timeline */}
      <div className="flex h-[38vh] min-h-[220px] shrink-0 flex-col border-t border-white/5">
        <div className="flex items-center gap-1 border-b border-white/5 bg-ink-850 px-2 py-1">
          <Button size="sm" variant="ghost" onClick={splitAt} title="Split at playhead (S)"><Scissors size={14} /> Split</Button>
          <Button size="sm" variant="ghost" disabled={!selected} onClick={() => { if (selected) { clipboard.current = selected; removeClip(selected.id); toast('Clip cut — paste with Ctrl+V'); } }} title="Cut (Ctrl+X)"><Scissors size={14} className="rotate-90" /> Cut</Button>
          <Button size="sm" variant="ghost" disabled={!clipboard.current} onClick={paste} title="Paste at playhead (Ctrl+V)"><ClipboardPaste size={14} /> Paste</Button>
          <Button size="sm" variant="ghost" disabled={!selected} onClick={() => selected && duplicateClip(selected)} title="Duplicate (Ctrl+D)"><Copy size={14} /> Duplicate</Button>
          <Button size="sm" variant="ghost" disabled={!selected} onClick={() => selected && removeClip(selected.id)} title="Delete (Del) · Shift+Del ripple delete"><Trash2 size={14} /> Delete</Button>
          <div className="ml-auto flex items-center gap-1">
            <IconBtn title="Zoom out timeline (-)" className="h-7 w-7" onClick={() => setPps((p) => Math.max(5, p / 1.25))}><ZoomOut size={15} /></IconBtn>
            <input type="range" min={5} max={400} value={pps} onChange={(e) => setPps(+e.target.value)} className="er-range w-24" aria-label="Timeline zoom" />
            <IconBtn title="Zoom in timeline (+)" className="h-7 w-7" onClick={() => setPps((p) => Math.min(400, p * 1.25))}><ZoomIn size={15} /></IconBtn>
          </div>
        </div>
        <div className="min-h-0 flex-1">
          <Timeline doc={doc} set={set} time={timeStore} onSeek={seek} selected={sel} onSelect={setSel} pps={pps} media={media}
            onDropMedia={onDropMedia} onAddTrack={addTrack} onDeleteTrack={deleteTrack} onReject={(m) => toast(m, 'error')} />
        </div>
      </div>

      {exportOpen && engine.current && <ExportDialog onClose={() => setExportOpen(false)} engine={engine.current} doc={doc} name={P.meta!.name} projectId={projectId} />}
    </div>
  );
}

function Transport({ time, duration, fps, playing, onPlay, seek, step }: {
  time: ReturnType<typeof createTimeStore>; duration: number; fps: number; playing: boolean; onPlay: () => void; seek: (t: number) => void; step: (n: number) => void;
}) {
  const t = useTime(time);
  return (
    <div className="flex items-center justify-center gap-1 border-t border-white/5 bg-ink-900 px-3 py-1.5">
      <span className="w-28 font-mono text-xs tabular-nums text-zinc-300">{fmtTime(t, true, fps)}</span>
      <IconBtn title="Go to start (Home)" onClick={() => seek(0)}><ChevronFirst size={18} /></IconBtn>
      <IconBtn title="Previous frame (←)" onClick={() => step(-1)}><SkipBack size={16} /></IconBtn>
      <button onClick={onPlay} disabled={!duration} className="mx-1 grid h-10 w-10 place-items-center rounded-full bg-white text-ink-950 transition hover:scale-105 disabled:opacity-30" aria-label={playing ? 'Pause (Space)' : 'Play (Space)'} title={playing ? 'Pause (Space)' : 'Play (Space)'}>
        {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="ml-0.5" />}
      </button>
      <IconBtn title="Next frame (→)" onClick={() => step(1)}><SkipForward size={16} /></IconBtn>
      <IconBtn title="Go to end (End)" onClick={() => seek(duration)}><ChevronLast size={18} /></IconBtn>
      <span className="w-28 text-right font-mono text-xs tabular-nums text-zinc-500">{fmtTime(duration, true, fps)}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="space-y-3 border-t border-white/5 pt-4 first:border-0 first:pt-0"><PanelTitle>{title}</PanelTitle>{children}</div>;
}

function ClipInspector({ c, doc, media, update, onDelete, onDuplicate }: {
  c: Clip; doc: VideoDoc; media?: MediaRecord; update: (id: string, p: Partial<MediaClip> | Partial<TextClip>, merge?: string) => void; onDelete: () => void; onDuplicate: () => void;
}) {
  const len = clipEnd(c) - c.start;
  if (c.kind === 'text') {
    const u = (p: Partial<TextClip>, m?: string) => update(c.id, p, m);
    return (
      <div className="space-y-5">
        <Section title={c.subtitle ? 'Subtitle' : 'Text'}>
          <textarea className={cx(inputCls, 'min-h-[70px]')} value={c.text} onChange={(e) => u({ text: e.target.value }, 'txt')} aria-label="Text" />
          <select className={inputCls} value={c.font} onChange={(e) => u({ font: e.target.value })} aria-label="Font">{FONTS.map((f) => <option key={f} style={{ fontFamily: f }}>{f}</option>)}</select>
          <Slider label="Size" min={10} max={300} value={c.size} onChange={(v) => u({ size: v }, 'size')} />
          <div className="flex flex-wrap items-center gap-1">
            <IconBtn title="Bold" active={c.bold} onClick={() => u({ bold: !c.bold })}><b>B</b></IconBtn>
            <IconBtn title="Italic" active={c.italic} onClick={() => u({ italic: !c.italic })}><i>I</i></IconBtn>
            {(['left', 'center', 'right'] as const).map((a) => <IconBtn key={a} title={`Align ${a}`} active={c.align === a} onClick={() => u({ align: a })}><span className="text-[10px] uppercase">{a[0]}</span></IconBtn>)}
            <input type="color" value={c.color} onChange={(e) => u({ color: e.target.value }, 'col')} className="ml-auto h-8 w-10 cursor-pointer bg-transparent" aria-label="Text colour" />
          </div>
          <div className="flex items-center justify-between text-xs text-zinc-400">Outline
            <div className="flex items-center gap-2"><button className="text-zinc-500" onClick={() => u({ stroke: c.stroke ? '' : '#000000' })}>{c.stroke ? 'On' : 'Off'}</button>{c.stroke && <input type="color" value={c.stroke} onChange={(e) => u({ stroke: e.target.value }, 'st')} className="h-7 w-9 bg-transparent" aria-label="Outline colour" />}</div>
          </div>
          <div className="flex items-center justify-between text-xs text-zinc-400">Background box
            <button className="text-zinc-500" onClick={() => u({ bg: c.bg ? '' : 'rgba(0,0,0,0.6)' })}>{c.bg ? 'On' : 'Off'}</button>
          </div>
        </Section>
        <Section title="Position & animation">
          <Slider label="Horizontal" min={0} max={1} step={0.01} value={c.x} onChange={(v) => u({ x: v }, 'x')} />
          <Slider label="Vertical" min={0} max={1} step={0.01} value={c.y} onChange={(v) => u({ y: v }, 'y')} />
          <select className={inputCls} value={c.animation} onChange={(e) => u({ animation: e.target.value as TextClip['animation'] })} aria-label="Animation">
            {['none', 'fade', 'slideup', 'pop', 'typewriter'].map((a) => <option key={a} value={a}>{a === 'slideup' ? 'Slide up' : a[0].toUpperCase() + a.slice(1)}</option>)}
          </select>
          <Slider label="Duration" min={0.2} max={60} step={0.1} value={c.duration} onChange={(v) => u({ duration: v }, 'dur')} suffix="s" />
          <Slider label="Start" min={0} max={Math.max(60, docDuration(doc))} step={0.05} value={c.start} onChange={(v) => u({ start: v }, 'start')} suffix="s" />
        </Section>
        <Actions onDelete={onDelete} onDuplicate={onDuplicate} />
      </div>
    );
  }
  const u = (p: Partial<MediaClip>, m?: string) => update(c.id, p, m);
  const tf = c.transform;
  const setTf = (p: Partial<typeof tf>, m?: string) => u({ transform: { ...tf, ...p } }, m);
  const ad = c.adjust;
  const setAd = (p: Partial<typeof ad>, m?: string) => u({ adjust: { ...ad, ...p } }, m);
  const maxSrc = c.kind === 'image' ? Infinity : media?.duration ?? c.out;
  return (
    <div className="space-y-5">
      <Section title={`${c.kind} clip`}>
        <div className="truncate text-sm text-white" title={c.name}>{c.name}</div>
        <div className="grid grid-cols-3 gap-2 text-[11px] text-zinc-500">
          <div>Start<div className="text-zinc-200 tabular-nums">{c.start.toFixed(2)}s</div></div>
          <div>Length<div className="text-zinc-200 tabular-nums">{len.toFixed(2)}s</div></div>
          <div>Source<div className="text-zinc-200 tabular-nums">{c.kind === 'image' ? '—' : `${c.in.toFixed(1)}–${c.out.toFixed(1)}`}</div></div>
        </div>
        {c.kind === 'image' ? (
          <Slider label="Duration" min={0.2} max={60} step={0.1} value={c.out} onChange={(v) => u({ out: v }, 'dur')} suffix="s" />
        ) : (
          <>
            <Slider label="Trim start (source)" min={0} max={Math.max(0, c.out - 0.1)} step={0.01} value={c.in} onChange={(v) => u({ in: v }, 'in')} suffix="s" />
            <Slider label="Trim end (source)" min={c.in + 0.1} max={maxSrc} step={0.01} value={c.out} onChange={(v) => u({ out: v }, 'out')} suffix="s" />
          </>
        )}
      </Section>
      {c.kind !== 'image' && (
        <Section title="Speed">
          <div className="grid grid-cols-6 gap-1">
            {[0.25, 0.5, 1, 1.5, 2, 4].map((s) => <button key={s} onClick={() => u({ speed: s })} className={cx('rounded-md py-1 text-[11px]', c.speed === s ? 'bg-accent-500/30 text-white' : 'bg-ink-800 text-zinc-400')}>{s}×</button>)}
          </div>
          <Slider label="Custom speed" min={0.25} max={4} step={0.05} value={c.speed} onChange={(v) => u({ speed: v }, 'speed')} suffix="×" />
          <p className="text-[11px] text-zinc-500">{c.speed < 1 ? 'Slow motion' : c.speed > 1 ? 'Fast motion' : 'Normal speed'} · pitch is preserved by the browser.</p>
        </Section>
      )}
      {c.kind !== 'image' && (
        <Section title="Audio">
          <div className="flex items-center justify-between text-xs text-zinc-400">Mute clip
            <button onClick={() => u({ muted: !c.muted })} className={cx('rounded px-2 py-0.5', c.muted ? 'bg-red-500/20 text-red-200' : 'bg-ink-700 text-zinc-300')}>{c.muted ? 'Muted' : 'On'}</button>
          </div>
          <Slider label="Volume" min={0} max={200} value={c.volume * 100} onChange={(v) => u({ volume: v / 100 }, 'vol')} suffix="%" />
        </Section>
      )}
      <Section title="Fades">
        <Slider label="Fade in" min={0} max={Math.min(5, len / 2)} step={0.05} value={c.fadeIn} onChange={(v) => u({ fadeIn: v }, 'fi')} suffix="s" />
        <Slider label="Fade out" min={0} max={Math.min(5, len / 2)} step={0.05} value={c.fadeOut} onChange={(v) => u({ fadeOut: v }, 'fo')} suffix="s" />
      </Section>
      {c.kind !== 'audio' && (
        <>
          <Section title="Transition in">
            <select className={inputCls} value={c.transition.type} onChange={(e) => u({ transition: { ...c.transition, type: e.target.value as TransitionType } })} aria-label="Transition">
              {TRANSITIONS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
            {c.transition.type !== 'none' && <Slider label="Duration" min={0.1} max={Math.min(3, len)} step={0.05} value={c.transition.duration} onChange={(v) => u({ transition: { ...c.transition, duration: v } }, 'trd')} suffix="s" />}
          </Section>
          <Section title="Transform">
            <div className="grid grid-cols-2 gap-1">
              {(['contain', 'cover'] as const).map((f) => <button key={f} onClick={() => setTf({ fit: f })} className={cx('rounded-md py-1 text-xs', tf.fit === f ? 'bg-accent-500/30 text-white' : 'bg-ink-800 text-zinc-400')}>{f === 'contain' ? 'Fit' : 'Fill frame'}</button>)}
            </div>
            <Slider label="Scale / resize" min={10} max={400} value={tf.scale * 100} onChange={(v) => setTf({ scale: v / 100 }, 'sc')} suffix="%" />
            <Slider label="Position X" min={-1} max={1} step={0.01} value={tf.x} onChange={(v) => setTf({ x: v }, 'px')} />
            <Slider label="Position Y" min={-1} max={1} step={0.01} value={tf.y} onChange={(v) => setTf({ y: v }, 'py')} />
            <Slider label="Rotate" min={-180} max={180} value={tf.rotation} onChange={(v) => setTf({ rotation: v }, 'rot')} suffix="°" />
            <div className="flex gap-1">
              <Button size="sm" variant={tf.flipH ? 'primary' : 'subtle'} className="flex-1" onClick={() => setTf({ flipH: !tf.flipH })}>Flip H</Button>
              <Button size="sm" variant={tf.flipV ? 'primary' : 'subtle'} className="flex-1" onClick={() => setTf({ flipV: !tf.flipV })}>Flip V</Button>
              <Button size="sm" variant="ghost" onClick={() => setTf({ ...structuredClone(defaultTransform) })}>Reset</Button>
            </div>
            <Slider label="Opacity" min={0} max={100} value={tf.opacity * 100} onChange={(v) => setTf({ opacity: v / 100 }, 'op')} suffix="%" />
          </Section>
          <Section title="Crop">
            {(['l', 't', 'r', 'b'] as const).map((k) => (
              <Slider key={k} label={{ l: 'Left', t: 'Top', r: 'Right', b: 'Bottom' }[k]} min={0} max={45} value={tf.crop[k] * 100} onChange={(v) => setTf({ crop: { ...tf.crop, [k]: v / 100 } }, 'crop' + k)} suffix="%" />
            ))}
          </Section>
          <Section title="Colour">
            <select className={inputCls} value={ad.filter} onChange={(e) => setAd({ filter: e.target.value })} aria-label="Filter">
              {FILTERS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
            {([['brightness', 'Brightness', -100, 100], ['contrast', 'Contrast', -100, 100], ['saturation', 'Saturation', -100, 100], ['exposure', 'Exposure', -100, 100], ['temperature', 'Temperature', -100, 100], ['blur', 'Blur', 0, 20], ['vignette', 'Vignette', 0, 100]] as const).map(([k, l, mn, mx]) => (
              <Slider key={k} label={l} min={mn} max={mx} value={ad[k]} onChange={(v) => setAd({ [k]: v }, 'ad' + k)} onReset={() => setAd({ [k]: 0 })} />
            ))}
            <Button size="sm" variant="ghost" className="w-full" onClick={() => setAd({ ...zeroVideoAdjust })}>Reset colour</Button>
          </Section>
        </>
      )}
      <Actions onDelete={onDelete} onDuplicate={onDuplicate} />
    </div>
  );
}

function Actions({ onDelete, onDuplicate }: { onDelete: () => void; onDuplicate: () => void }) {
  return (
    <div className="flex gap-2 border-t border-white/5 pt-4">
      <Button size="sm" variant="ghost" className="flex-1" onClick={onDuplicate}><Copy size={13} /> Duplicate</Button>
      <Button size="sm" variant="danger" className="flex-1" onClick={onDelete}><Trash2 size={13} /> Delete</Button>
    </div>
  );
}

function ProjectSettings({ doc, set }: { doc: VideoDoc; set: (u: (d: VideoDoc) => VideoDoc, o?: { merge?: string }) => void }) {
  const ar = doc.width / doc.height;
  const [cw, setCw] = useState(doc.width);
  const [ch, setCh] = useState(doc.height);
  useEffect(() => { setCw(doc.width); setCh(doc.height); }, [doc.width, doc.height]);
  return (
    <div className="space-y-5">
      <Section title="Project">
        <p className="flex items-center gap-2 text-xs text-zinc-400"><Settings2 size={14} /> Select a clip on the timeline to edit it.</p>
        <Field label="Aspect ratio">
          <div className="grid grid-cols-2 gap-1">
            {VIDEO_ASPECTS.map((a) => {
              const on = Math.abs(ar - a.w / a.h) < 0.01;
              return <button key={a.id} onClick={() => { const short = Math.min(doc.width, doc.height); const w = a.w >= a.h ? Math.round((short * a.w) / a.h / 2) * 2 : short; const h = a.w >= a.h ? short : Math.round((short * a.h) / a.w / 2) * 2; set((d) => ({ ...d, width: w, height: h })); }}
                className={cx('rounded-md py-1.5 text-xs', on ? 'bg-accent-500/30 text-white' : 'bg-ink-800 text-zinc-400')}>{a.label}</button>;
            })}
          </div>
        </Field>
        <Field label="Custom canvas size (px)">
          <div className="flex gap-2">
            <input type="number" className={cx(inputCls, 'py-1.5')} value={cw} onChange={(e) => setCw(+e.target.value)} aria-label="Width" />
            <input type="number" className={cx(inputCls, 'py-1.5')} value={ch} onChange={(e) => setCh(+e.target.value)} aria-label="Height" />
            <Button size="sm" disabled={cw < 64 || ch < 64 || cw > 7680 || ch > 4320 || (cw === doc.width && ch === doc.height)} onClick={() => set((d) => ({ ...d, width: Math.round(cw / 2) * 2, height: Math.round(ch / 2) * 2 }))}>Set</Button>
          </div>
        </Field>
        <Field label="Frame rate">
          <div className="grid grid-cols-3 gap-1">{[24, 30, 60].map((f) => <button key={f} onClick={() => set((d) => ({ ...d, fps: f }))} className={cx('rounded-md py-1.5 text-xs', doc.fps === f ? 'bg-accent-500/30 text-white' : 'bg-ink-800 text-zinc-400')}>{f} fps</button>)}</div>
        </Field>
        <div className="flex items-center justify-between text-xs text-zinc-400">Background colour
          <input type="color" value={doc.background} onChange={(e) => set((d) => ({ ...d, background: e.target.value }), { merge: 'bg' })} className="h-8 w-10 bg-transparent" aria-label="Background colour" />
        </div>
      </Section>
      <Section title="Shortcuts">
        <ul className="space-y-1 text-[11px] text-zinc-500">
          <li><b className="text-zinc-300">Space</b> play / pause · <b className="text-zinc-300">← →</b> frame step</li>
          <li><b className="text-zinc-300">S</b> split · <b className="text-zinc-300">Del</b> delete · <b className="text-zinc-300">Shift+Del</b> ripple delete</li>
          <li><b className="text-zinc-300">Ctrl+X / C / V</b> cut, copy, paste · <b className="text-zinc-300">Ctrl+D</b> duplicate</li>
          <li><b className="text-zinc-300">Ctrl+Z / Shift+Z</b> undo / redo · <b className="text-zinc-300">+ / −</b> timeline zoom</li>
        </ul>
      </Section>
      <p className="flex items-center gap-1 text-[11px] text-zinc-600"><ImageIcon size={11} /> Images on video tracks default to 5 seconds.</p>
    </div>
  );
}
