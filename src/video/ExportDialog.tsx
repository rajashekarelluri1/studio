import { useEffect, useMemo, useRef, useState } from 'react';
import fixWebmDuration from 'fix-webm-duration';
import { AlertTriangle, CheckCircle2, Download } from 'lucide-react';
import { Button, Field, Modal, Progress, cx, inputCls, useToast } from '../components/ui';
import { useLocalWorkspace } from '../lib/localWorkspace';
import { logActivity, putExport, uid } from '../lib/db';
import { downloadBlob, fmtBytes, fmtTime } from '../lib/media';
import { pickRecorderMimes, type VideoEngine } from './engine';
import type { VideoDoc } from '../lib/types';

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

export default function ExportDialog({ onClose, engine, doc, name, projectId }: { onClose: () => void; engine: VideoEngine; doc: VideoDoc; name: string; projectId: string }) {
  const { workspace } = useLocalWorkspace();
  const toast = useToast();
  const formats = useMemo(() => pickRecorderMimes(), []);
  const [fmt, setFmt] = useState(formats[0]?.mime ?? '');
  const [res, setRes] = useState<number | 'custom'>(workspace.settings.defaultVideoResolution);
  const [aspect, setAspect] = useState<'project' | '16:9' | '9:16' | '1:1'>('project');
  const [custom, setCustom] = useState({ w: doc.width, h: doc.height });
  const [fps, setFps] = useState(doc.fps || 30);
  const [quality, setQuality] = useState<'standard' | 'high' | 'max'>('high');
  const [progress, setProgress] = useState<number | null>(null);
  const [done, setDone] = useState<{ blob: Blob; file: string; w: number; h: number; dur: number } | null>(null);
  const [err, setErr] = useState('');
  const abort = useRef<AbortController | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const duration = engine.duration;

  const ar = aspect === 'project' ? doc.width / doc.height : aspect === '16:9' ? 16 / 9 : aspect === '9:16' ? 9 / 16 : 1;
  const { W, H } = useMemo(() => {
    if (res === 'custom') return { W: even(custom.w), H: even(custom.h) };
    const short = res;
    return ar >= 1 ? { W: even(short * ar), H: even(short) } : { W: even(short), H: even(short / ar) };
  }, [res, ar, custom]);
  const bitrate = Math.round(W * H * fps * (quality === 'standard' ? 0.07 : quality === 'high' ? 0.12 : 0.2));
  const tooBig = W > 7680 || H > 7680 || W < 64 || H < 64;
  const selected = formats.find((f) => f.mime === fmt);

  useEffect(() => () => abort.current?.abort(), []);

  const start = async () => {
    if (!selected) return;
    setErr(''); setDone(null); setProgress(0);
    const c = canvasRef.current!;
    c.width = W; c.height = H;
    abort.current = new AbortController();
    try {
      let blob = await engine.record({ canvas: c, fps, mime: selected.mime, videoBitsPerSecond: bitrate, onProgress: setProgress, signal: abort.current.signal });
      if (!blob.size) throw new Error('The browser produced an empty file. Try a lower resolution or WebM.');
      if (selected.ext === 'webm') blob = await fixWebmDuration(blob, duration * 1000, { logger: false });
      // Verify the result actually decodes before calling it a success.
      await verify(blob);
      const file = `${name.replace(/[^\w\- ]+/g, '').trim() || 'video'}_${W}x${H}.${selected.ext}`;
      await putExport({ id: uid(), userId: workspace.id, projectId, name: file, type: blob.type, size: blob.size, width: W, height: H, blob, createdAt: Date.now() });
      logActivity(workspace.id, `Exported “${file}”`);
      setDone({ blob, file, w: W, h: H, dur: duration });
      downloadBlob(blob, file);
    } catch (e) {
      const msg = (e as Error).name === 'AbortError' ? 'Export cancelled.' : (e as Error).message || String(e);
      setErr(msg);
      if ((e as Error).name !== 'AbortError') toast(msg, 'error');
    } finally {
      setProgress(null);
      abort.current = null;
    }
  };

  return (
    <Modal open onClose={() => { if (progress == null) onClose(); }} title="Export video" wide>
      {!formats.length ? (
        <p className="flex gap-2 text-sm text-amber-200"><AlertTriangle size={18} /> This browser can't record video from a canvas (MediaRecorder is unavailable). Please use a recent Chrome, Edge or Firefox to export.</p>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-4">
            <Field label="Format">
              <div className="space-y-1">
                {formats.map((f) => (
                  <button key={f.mime} disabled={progress != null} onClick={() => setFmt(f.mime)} className={cx('block w-full rounded-lg border px-3 py-2 text-left text-sm', fmt === f.mime ? 'border-accent-400 bg-accent-500/10 text-white' : 'border-white/10 text-zinc-300')}>{f.label}</button>
                ))}
                {selected && <p className="text-[11px] text-zinc-500">{selected.note}</p>}
                {!formats.some((f) => f.ext === 'mp4') && <p className="text-[11px] text-amber-300">This browser can't encode H.264 MP4, so only WebM is offered. For MP4, export from a recent Chrome or Edge.</p>}
              </div>
            </Field>
            <Field label="Resolution">
              <div className="grid grid-cols-5 gap-1">
                {([480, 720, 1080, 2160, 'custom'] as const).map((r) => (
                  <button key={r} disabled={progress != null} onClick={() => setRes(r)} className={cx('rounded-md py-1.5 text-xs', res === r ? 'bg-accent-500/30 text-white' : 'bg-ink-800 text-zinc-400')}>{r === 2160 ? '4K' : r === 'custom' ? 'Custom' : `${r}p`}</button>
                ))}
              </div>
              {res === 'custom' && (
                <div className="mt-2 flex gap-2">
                  <input type="number" className={cx(inputCls, 'py-1.5')} value={custom.w} onChange={(e) => setCustom((c) => ({ ...c, w: +e.target.value }))} aria-label="Width" />
                  <input type="number" className={cx(inputCls, 'py-1.5')} value={custom.h} onChange={(e) => setCustom((c) => ({ ...c, h: +e.target.value }))} aria-label="Height" />
                </div>
              )}
            </Field>
            {res !== 'custom' && (
              <Field label="Aspect ratio">
                <div className="grid grid-cols-4 gap-1">
                  {(['project', '16:9', '9:16', '1:1'] as const).map((a) => (
                    <button key={a} disabled={progress != null} onClick={() => setAspect(a)} className={cx('rounded-md py-1.5 text-xs', aspect === a ? 'bg-accent-500/30 text-white' : 'bg-ink-800 text-zinc-400')}>{a === 'project' ? 'Project' : a}</button>
                  ))}
                </div>
                {aspect !== 'project' && Math.abs(ar - doc.width / doc.height) > 0.01 && <p className="mt-1 text-[11px] text-zinc-500">Clips are re-fitted to the new frame; check framing in the live preview.</p>}
              </Field>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Frame rate">
                <select className={inputCls} value={fps} disabled={progress != null} onChange={(e) => setFps(+e.target.value)}>{[24, 25, 30, 60].map((f) => <option key={f} value={f}>{f} fps</option>)}</select>
              </Field>
              <Field label="Quality">
                <select className={inputCls} value={quality} disabled={progress != null} onChange={(e) => setQuality(e.target.value as typeof quality)}>
                  <option value="standard">Standard</option><option value="high">High</option><option value="max">Maximum</option>
                </select>
              </Field>
            </div>
            <p className="text-xs text-zinc-500">Output: <span className="text-zinc-200">{W}×{H}</span> · {fps} fps · ~{(bitrate / 1e6).toFixed(1)} Mbps · {fmtTime(duration)} · est. {fmtBytes((bitrate / 8) * duration)}</p>
            {res === 2160 && <p className="flex gap-1.5 text-[11px] text-amber-300"><AlertTriangle size={13} className="shrink-0" /> 4K encoding is demanding; slower devices may drop frames. 1080p is recommended for most uses.</p>}
            {tooBig && <p className="text-[11px] text-red-300">Choose a size between 64 and 7680 px.</p>}
          </div>

          <div className="space-y-3">
            <div className="checker grid aspect-video place-items-center overflow-hidden rounded-lg">
              <canvas ref={canvasRef} className="max-h-full max-w-full" style={{ aspectRatio: `${W}/${H}` }} aria-label="Export render preview" />
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-500">Rendering happens on your device in real time ({fmtTime(duration)} of video takes about that long). Keep this tab open and visible until it finishes.</p>
            {progress != null && (<><Progress value={progress} /><p className="text-xs text-zinc-400 tabular-nums">Rendering… {Math.round(progress * 100)}%</p></>)}
            {err && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-200">{err}</p>}
            {done && (
              <div className="rounded-lg bg-emerald-500/10 px-3 py-3 text-sm text-emerald-100">
                <p className="flex items-center gap-2"><CheckCircle2 size={16} /> Export verified: {done.w}×{done.h}, {fmtTime(done.dur)}, {fmtBytes(done.blob.size)}.</p>
                <Button size="sm" className="mt-2" onClick={() => downloadBlob(done.blob, done.file)}><Download size={14} /> Download again</Button>
              </div>
            )}
            <div className="flex justify-end gap-2">
              {progress != null ? <Button variant="danger" onClick={() => abort.current?.abort()}>Cancel</Button> : <Button variant="ghost" onClick={onClose}>Close</Button>}
              <Button variant="primary" disabled={progress != null || tooBig || !duration} onClick={start}><Download size={15} /> {done ? 'Export again' : 'Start export'}</Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

function verify(blob: Blob) {
  return new Promise<void>((res, rej) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(blob);
    const done = (e?: Error) => { URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); if (e) rej(e); else res(); };
    v.muted = true;
    v.preload = 'metadata';
    v.onloadedmetadata = () => (v.videoWidth > 0 ? done() : done(new Error('The exported file has no video track.')));
    v.onerror = () => done(new Error('The exported file could not be decoded by this browser.'));
    setTimeout(() => done(new Error('Timed out verifying the exported file.')), 15000);
    v.src = url;
  });
}
