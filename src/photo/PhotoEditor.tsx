import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import {
  Brush, ChevronDown, ChevronUp, Copy, Crop, Download, Eye, EyeOff, FlipHorizontal2, FlipVertical2, Frame, Image as ImageIcon, Lock,
  MousePointer2, RotateCcw, RotateCw, Shapes, Smile, SplitSquareHorizontal, Trash2, Type, Unlock, Upload, ZoomIn, ZoomOut, Loader2,
} from 'lucide-react';
import { Button, Dropzone, Field, IconBtn, Modal, Progress, Slider, cx, inputCls, useToast } from '../components/ui';
import { MediaPanel, PanelTitle, RecoveryBanner, TopBar } from '../components/EditorChrome';
import { useLocalWorkspace } from '../lib/localWorkspace';
import { getMedia, logActivity, putExport, uid } from '../lib/db';
import { useProject } from '../lib/useProject';
import { downloadBlob, fmtBytes, importFiles } from '../lib/media';
import { FILTERS, FONTS, SOCIAL_SIZES, STICKERS } from '../lib/presets';
import { imageLayerFor, textLayer } from '../lib/projects';
import { navigate } from '../lib/router';
import {
  hitTest, loadBitmap, measureText, prepareImages, processLayer, releaseBitmaps, renderDoc, terminateWorkers, toLocal,
} from './render';
import type { Adjustments, DrawLayer, ImageLayer, Layer, MediaRecord, PhotoDoc, ShapeLayer, StickerLayer, TextLayer } from '../lib/types';
import { zeroAdjustments } from '../lib/types';

type LeftPanel = 'media' | 'text' | 'shapes' | 'stickers' | 'draw' | 'canvas';
type Tool = 'select' | 'crop' | 'draw';
type Drag =
  | { kind: 'move'; id: string; ox: number; oy: number; lx: number; ly: number }
  | { kind: 'scale'; id: string; start: Layer; d0: number }
  | { kind: 'edge'; id: string; start: Layer; axis: 'x' | 'y' }
  | { kind: 'rotate'; id: string }
  | { kind: 'draw'; id: string }
  | { kind: 'split' }
  | null;

const ADJ: { key: keyof Adjustments; label: string; min: number; max: number }[] = [
  { key: 'exposure', label: 'Exposure', min: -100, max: 100 },
  { key: 'brightness', label: 'Brightness', min: -100, max: 100 },
  { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
  { key: 'highlights', label: 'Highlights', min: -100, max: 100 },
  { key: 'shadows', label: 'Shadows', min: -100, max: 100 },
  { key: 'saturation', label: 'Saturation', min: -100, max: 100 },
  { key: 'temperature', label: 'Temperature', min: -100, max: 100 },
  { key: 'tint', label: 'Tint', min: -100, max: 100 },
  { key: 'sharpness', label: 'Sharpness', min: 0, max: 100 },
  { key: 'blur', label: 'Blur', min: 0, max: 20 },
  { key: 'vignette', label: 'Vignette', min: 0, max: 100 },
];

const CROP_ASPECTS: [string, number | null][] = [['Free', null], ['Original', -1], ['1:1', 1], ['4:5', 4 / 5], ['16:9', 16 / 9], ['9:16', 9 / 16], ['3:2', 3 / 2]];

export default function PhotoEditor({ projectId }: { projectId: string }) {
  const { workspace } = useLocalWorkspace();
  const toast = useToast();
  const blobCache = useRef(new Map<string, Blob>());
  const getBlob = useCallback(async (id: string) => {
    let b = blobCache.current.get(id);
    if (!b) { b = (await getMedia(workspace.id, id))?.blob; if (b) blobCache.current.set(id, b); }
    return b;
  }, [workspace.id]);

  const docRef = useRef<PhotoDoc | null>(null);
  const makeThumb = useCallback(async () => {
    const d = docRef.current;
    if (!d) return undefined;
    const s = Math.min(1, 360 / Math.max(d.width, d.height));
    const imgs = await prepareImages(d, s, getBlob);
    const c = document.createElement('canvas');
    c.width = Math.round(d.width * s); c.height = Math.round(d.height * s);
    renderDoc(c.getContext('2d')!, d, { scale: s, images: imgs });
    return c.toDataURL('image/jpeg', 0.8);
  }, [getBlob]);

  const P = useProject<PhotoDoc>(projectId, makeThumb);
  const doc = P.doc;
  docRef.current = doc;
  const set = P.set;

  const [sel, setSel] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [left, setLeft] = useState<LeftPanel>('media');
  const [right, setRight] = useState<'props' | 'adjust' | 'filters' | 'layers'>('layers');
  const [compare, setCompare] = useState(false);
  const [split, setSplit] = useState(0.5);
  const [zoom, setZoom] = useState(0); // 0 = fit
  const [brush, setBrush] = useState({ color: '#a78bfa', width: 8 });
  const [exportOpen, setExportOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cropRect, setCropRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [cropAspect, setCropAspect] = useState<number | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 800, h: 600 });
  const drag = useRef<Drag>(null);

  const selected = doc?.layers.find((l) => l.id === sel) ?? null;
  const selImage = selected?.type === 'image' ? selected : null;

  useEffect(() => () => { releaseBitmaps(); terminateWorkers(); }, []);

  // Fit stage
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [P.ready]);
  const fit = doc ? Math.min((box.w - 48) / doc.width, (box.h - 48) / doc.height) : 1;
  const view = zoom || fit;

  // ---- helpers ----
  const updateLayer = useCallback((id: string, patch: Partial<Layer> | ((l: Layer) => Partial<Layer>), merge?: string) => {
    set((d) => ({ ...d, layers: d.layers.map((l) => (l.id === id ? ({ ...l, ...(typeof patch === 'function' ? patch(l) : patch) } as Layer) : l)) }), merge ? { merge } : undefined);
  }, [set]);
  const updateText = (id: string, patch: Partial<TextLayer>, merge?: string) =>
    updateLayer(id, (l) => { const n = { ...(l as TextLayer), ...patch }; return { ...patch, ...measureText(n) }; }, merge);
  const addLayer = (l: Layer) => { set((d) => ({ ...d, layers: [...d.layers, l] })); setSel(l.id); setTool('select'); };
  const removeLayer = (id: string) => { set((d) => ({ ...d, layers: d.layers.filter((l) => l.id !== id) })); setSel(null); };
  const duplicate = (id: string) => {
    const l = doc!.layers.find((x) => x.id === id);
    if (!l) return;
    addLayer({ ...structuredClone(l), id: uid(), name: `${l.name} copy`, x: l.x + 24, y: l.y + 24 });
  };
  const move = (id: string, dir: 1 | -1) => set((d) => {
    const i = d.layers.findIndex((l) => l.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= d.layers.length) return d;
    const layers = [...d.layers];
    [layers[i], layers[j]] = [layers[j], layers[i]];
    return { ...d, layers };
  });

  const addMedia = useCallback((m: MediaRecord) => {
    if (!doc) return;
    blobCache.current.set(m.id, m.blob);
    const empty = !doc.layers.length && !P.meta?.template;
    if (empty && m.width && m.height) {
      const l = imageLayerFor(m, m.width, m.height, true);
      set((d) => ({ ...d, width: m.width!, height: m.height!, layers: [l] }));
      setSel(l.id);
    } else {
      // place photos beneath existing text so template titles stay readable
      const l = imageLayerFor(m, doc.width, doc.height, !doc.layers.length);
      set((d) => {
        const i = d.layers.findIndex((x) => x.type === 'text');
        const layers = [...d.layers];
        layers.splice(i < 0 ? layers.length : i, 0, l);
        return { ...d, layers };
      });
      setSel(l.id);
      setTool('select');
    }
    setRight('adjust');
  }, [doc, P.meta, set]); // eslint-disable-line react-hooks/exhaustive-deps

  const onDropFiles = async (f: FileList) => {
    setBusy(true);
    const added = await importFiles(workspace.id, f, ['image'], (m) => toast(m, 'error'));
    setBusy(false);
    added.forEach((m, i) => setTimeout(() => addMedia(m), i * 30));
  };

  // ---- rendering ----
  const renderDocForView = useMemo(() => {
    if (!doc) return null;
    if (tool === 'crop' && selImage) {
      const fw = selImage.w / selImage.crop.w;
      const fh = selImage.h / selImage.crop.h;
      const a = (selImage.rotation * Math.PI) / 180;
      const lx = (0.5 - (selImage.crop.x + selImage.crop.w / 2)) * fw;
      const ly = (0.5 - (selImage.crop.y + selImage.crop.h / 2)) * fh;
      const full: ImageLayer = { ...selImage, crop: { x: 0, y: 0, w: 1, h: 1 }, w: fw, h: fh, x: selImage.x + lx * Math.cos(a) - ly * Math.sin(a), y: selImage.y + lx * Math.sin(a) + ly * Math.cos(a) };
      return { ...doc, layers: doc.layers.map((l) => (l.id === selImage.id ? full : l)) };
    }
    return doc;
  }, [doc, tool, selImage]);

  const renderToken = useRef(0);
  useEffect(() => {
    const d = renderDocForView;
    const c = canvasRef.current;
    if (!d || !c) return;
    const token = ++renderToken.current;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const s = view * dpr;
    let raf = 0;
    (async () => {
      const [imgs, orig] = await Promise.all([
        prepareImages(d, s, getBlob),
        compare ? prepareImages(d, s, getBlob, true) : Promise.resolve(null),
      ]);
      if (token !== renderToken.current) return;
      raf = requestAnimationFrame(() => {
        const W = Math.round(d.width * s);
        const H = Math.round(d.height * s);
        if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
        const ctx = c.getContext('2d')!;
        renderDoc(ctx, d, { scale: s, images: imgs });
        if (orig) {
          ctx.save();
          ctx.beginPath(); ctx.rect(0, 0, W * split, H); ctx.clip();
          renderDoc(ctx, d, { scale: s, images: orig });
          ctx.restore();
        }
      });
    })().catch((e) => { if (String(e).includes('cancelled')) return; console.error(e); toast('Could not render an image layer: ' + (e as Error).message, 'error'); });
    return () => cancelAnimationFrame(raf);
  }, [renderDocForView, view, compare, split, getBlob, toast]);

  // ---- pointer interaction ----
  const toDoc = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / view, y: (e.clientY - r.top) / view };
  };
  const handlesOf = (l: Layer) => {
    const a = (l.rotation * Math.PI) / 180;
    const pt = (lx: number, ly: number) => ({ x: l.x + lx * Math.cos(a) - ly * Math.sin(a), y: l.y + lx * Math.sin(a) + ly * Math.cos(a) });
    return {
      corners: [pt(-l.w / 2, -l.h / 2), pt(l.w / 2, -l.h / 2), pt(l.w / 2, l.h / 2), pt(-l.w / 2, l.h / 2)],
      right: pt(l.w / 2, 0), bottom: pt(0, l.h / 2), rot: pt(0, -l.h / 2 - 28 / view),
    };
  };

  const onDown = (e: RPE<HTMLDivElement>) => {
    if (!doc || tool === 'crop') return;
    if (e.button !== 0) return;
    const p = toDoc(e);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const near = (q: { x: number; y: number }) => Math.hypot(q.x - p.x, q.y - p.y) < 10 / view;

    if (compare && Math.abs(p.x - doc.width * split) < 12 / view) { drag.current = { kind: 'split' }; return; }

    if (tool === 'draw') {
      let target = selected?.type === 'draw' ? selected : null;
      const stroke = { color: brush.color, width: 0, points: [] as number[] };
      if (!target) {
        target = { id: uid(), type: 'draw', name: 'Drawing', x: doc.width / 2, y: doc.height / 2, w: doc.width, h: doc.height, rotation: 0, opacity: 1, visible: true, strokes: [] } as DrawLayer;
        const loc = toLocal(target, p.x, p.y);
        stroke.width = brush.width / target.w;
        stroke.points = [loc.x / target.w + 0.5, loc.y / target.h + 0.5];
        const nl = { ...target, strokes: [stroke] };
        set((d) => ({ ...d, layers: [...d.layers, nl] }));
        setSel(nl.id);
        drag.current = { kind: 'draw', id: nl.id };
      } else {
        const loc = toLocal(target, p.x, p.y);
        stroke.width = brush.width / target.w;
        stroke.points = [loc.x / target.w + 0.5, loc.y / target.h + 0.5];
        updateLayer(target.id, (l) => ({ strokes: [...(l as DrawLayer).strokes, stroke] }));
        drag.current = { kind: 'draw', id: target.id };
      }
      return;
    }

    if (selected && !selected.locked) {
      const h = handlesOf(selected);
      if (near(h.rot)) { drag.current = { kind: 'rotate', id: selected.id }; return; }
      if (h.corners.some(near)) { drag.current = { kind: 'scale', id: selected.id, start: selected, d0: Math.hypot(p.x - selected.x, p.y - selected.y) || 1 }; return; }
      if (selected.type !== 'text' && selected.type !== 'sticker') {
        if (near(h.right)) { drag.current = { kind: 'edge', id: selected.id, start: selected, axis: 'x' }; return; }
        if (near(h.bottom)) { drag.current = { kind: 'edge', id: selected.id, start: selected, axis: 'y' }; return; }
      }
    }
    const hit = [...doc.layers].reverse().find((l) => l.visible && !l.locked && hitTest(l, p.x, p.y, 4 / view));
    setSel(hit?.id ?? null);
    if (hit) {
      if (hit.type === 'image') setRight((r) => (r === 'layers' || r === 'props' ? 'adjust' : r));
      else setRight('props');
      drag.current = { kind: 'move', id: hit.id, ox: hit.x, oy: hit.y, lx: p.x, ly: p.y };
    }
  };

  const onMove = (e: RPE<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !doc) return;
    const p = toDoc(e);
    if (d.kind === 'split') { setSplit(Math.min(1, Math.max(0, p.x / doc.width))); return; }
    if (d.kind === 'move') {
      let nx = d.ox + p.x - d.lx;
      let ny = d.oy + p.y - d.ly;
      // snap to canvas centre
      if (Math.abs(nx - doc.width / 2) < 6 / view) nx = doc.width / 2;
      if (Math.abs(ny - doc.height / 2) < 6 / view) ny = doc.height / 2;
      updateLayer(d.id, { x: nx, y: ny }, 'drag-' + d.id);
    } else if (d.kind === 'rotate') {
      const l = doc.layers.find((x) => x.id === d.id)!;
      let ang = (Math.atan2(p.y - l.y, p.x - l.x) * 180) / Math.PI + 90;
      if (e.shiftKey) ang = Math.round(ang / 15) * 15;
      updateLayer(d.id, { rotation: Math.round(((ang + 540) % 360) - 180) }, 'rot-' + d.id);
    } else if (d.kind === 'scale') {
      const k = Math.max(0.02, Math.hypot(p.x - d.start.x, p.y - d.start.y) / d.d0);
      if (d.start.type === 'text') {
        const size = Math.max(4, Math.round(d.start.size * k));
        updateText(d.id, { size }, 'scale-' + d.id);
      } else updateLayer(d.id, { w: Math.max(4, d.start.w * k), h: Math.max(4, d.start.h * k) }, 'scale-' + d.id);
    } else if (d.kind === 'edge') {
      const loc = toLocal(d.start, p.x, p.y);
      const v = Math.max(4, Math.abs(d.axis === 'x' ? loc.x : loc.y) * 2);
      updateLayer(d.id, d.axis === 'x' ? { w: v } : { h: v }, 'edge-' + d.id);
    } else if (d.kind === 'draw') {
      updateLayer(d.id, (l) => {
        const dl = l as DrawLayer;
        const loc = toLocal(dl, p.x, p.y);
        const strokes = dl.strokes.slice();
        const last = { ...strokes[strokes.length - 1] };
        last.points = [...last.points, loc.x / dl.w + 0.5, loc.y / dl.h + 0.5];
        strokes[strokes.length - 1] = last;
        return { strokes };
      }, 'draw-' + d.id);
    }
  };
  const onUp = () => { drag.current = null; };

  // ---- keyboard ----
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) P.redo(); else P.undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); P.redo(); }
      else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); P.save(); }
      else if (mod && e.key.toLowerCase() === 'd' && sel) { e.preventDefault(); duplicate(sel); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); removeLayer(sel); }
      else if (e.key === 'Escape') { setSel(null); setTool('select'); }
      else if (sel && e.key.startsWith('Arrow')) {
        e.preventDefault();
        const n = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -n : e.key === 'ArrowRight' ? n : 0;
        const dy = e.key === 'ArrowUp' ? -n : e.key === 'ArrowDown' ? n : 0;
        updateLayer(sel, (l) => ({ x: l.x + dx, y: l.y + dy }), 'nudge');
      }
    };
    addEventListener('keydown', h);
    return () => removeEventListener('keydown', h);
  });

  // ---- crop ----
  const startCrop = () => {
    if (!selImage) { toast('Select a photo layer to crop.', 'info'); return; }
    setCropRect({ ...selImage.crop });
    setCropAspect(null);
    setTool('crop');
  };
  const applyCrop = () => {
    if (!selImage || !cropRect) return;
    const fw = selImage.w / selImage.crop.w;
    const fh = selImage.h / selImage.crop.h;
    const a = (selImage.rotation * Math.PI) / 180;
    // centre of full frame
    const flx = (0.5 - (selImage.crop.x + selImage.crop.w / 2)) * fw;
    const fly = (0.5 - (selImage.crop.y + selImage.crop.h / 2)) * fh;
    const fcx = selImage.x + flx * Math.cos(a) - fly * Math.sin(a);
    const fcy = selImage.y + flx * Math.sin(a) + fly * Math.cos(a);
    const nlx = (cropRect.x + cropRect.w / 2 - 0.5) * fw;
    const nly = (cropRect.y + cropRect.h / 2 - 0.5) * fh;
    updateLayer(selImage.id, {
      crop: cropRect, w: fw * cropRect.w, h: fh * cropRect.h,
      x: fcx + nlx * Math.cos(a) - nly * Math.sin(a), y: fcy + nlx * Math.sin(a) + nly * Math.cos(a),
    });
    setTool('select');
    setCropRect(null);
  };
  const setAspect = (ar: number | null) => {
    setCropAspect(ar);
    if (!selImage || !cropRect || ar == null) return;
    const fw = selImage.w / selImage.crop.w;
    const fh = selImage.h / selImage.crop.h;
    const target = ar === -1 ? fw / fh : ar;
    let w = cropRect.w;
    let h = (w * fw) / target / fh;
    if (h > 1) { h = 1; w = (h * fh * target) / fw; }
    setCropRect({ x: Math.min(1 - w, Math.max(0, cropRect.x)), y: Math.min(1 - h, Math.max(0, cropRect.y)), w, h });
  };

  if (P.error) return <div className="grid h-full place-items-center p-6 text-center text-zinc-400"><div><p>{P.error}</p><Button className="mt-4" onClick={() => navigate('/app/photo')}>Back to dashboard</Button></div></div>;
  if (!P.ready || !doc) return <div className="grid h-full place-items-center"><Loader2 className="animate-spin text-accent-400" /></div>;

  const cropFrame = tool === 'crop' && selImage && renderDocForView ? renderDocForView.layers.find((l) => l.id === selImage.id)! : null;

  return (
    <div className="flex h-full flex-col bg-ink-950 text-zinc-200">
      <TopBar name={P.meta!.name} onRename={P.rename} back="/app/photo" saveState={P.saveState} onSave={() => P.save()} canUndo={P.canUndo} canRedo={P.canRedo} undo={P.undo} redo={P.redo}>
        <Button size="sm" variant={compare ? 'primary' : 'ghost'} onClick={() => setCompare((c) => !c)} title="Before / after"><SplitSquareHorizontal size={14} /> <span className="hidden md:inline">Compare</span></Button>
        <Button size="sm" variant="primary" className="px-2 sm:px-3" aria-label="Export image" onClick={() => setExportOpen(true)} disabled={!doc.layers.length}><Download size={14} /><span className="hidden sm:inline">Export</span></Button>
      </TopBar>
      {P.recovery && <RecoveryBanner at={P.recovery.at} onRestore={P.restoreRecovery} onDiscard={P.discardRecovery} />}

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Tool rail */}
        <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-white/5 bg-ink-900 p-2 md:w-16 md:flex-col md:border-b-0 md:border-r">
          <IconBtn title="Select & move (V)" active={tool === 'select'} onClick={() => setTool('select')}><MousePointer2 size={18} /></IconBtn>
          <IconBtn title="Crop selected photo" active={tool === 'crop'} onClick={startCrop}><Crop size={18} /></IconBtn>
          <div className="mx-1 my-1 border-white/10 md:border-t" />
          {([['media', ImageIcon, 'Photos'], ['text', Type, 'Text'], ['shapes', Shapes, 'Shapes'], ['stickers', Smile, 'Stickers'], ['draw', Brush, 'Draw'], ['canvas', Frame, 'Canvas & frames']] as const).map(([id, Icon, t]) => (
            <IconBtn key={id} title={t} active={left === id && (id !== 'draw' || tool === 'draw')} onClick={() => { setLeft(id); setTool(id === 'draw' ? 'draw' : tool === 'draw' ? 'select' : tool); }}><Icon size={18} /></IconBtn>
          ))}
        </div>

        {/* Left panel */}
        <aside className="panel-scroll max-h-56 shrink-0 border-b border-white/5 bg-ink-900/70 p-4 md:max-h-none md:w-64 md:border-b-0 md:border-r">
          {left === 'media' && (<><PanelTitle>Photos</PanelTitle><MediaPanel kinds={['image']} accept="image/jpeg,image/png,image/webp" onAdd={addMedia} /></>)}
          {left === 'text' && (
            <div className="space-y-2">
              <PanelTitle>Add text</PanelTitle>
              {[['Heading', 0.09, true, 'Fraunces'], ['Subheading', 0.055, true, 'Inter'], ['Body text', 0.035, false, 'Inter'], ['IMPACT TITLE', 0.1, false, 'Impact']].map(([label, k, bold, font]) => (
                <button key={label as string} onClick={() => addLayer(textLayer({ text: label as string, x: doc.width / 2, y: doc.height / 2, size: Math.round(Math.min(doc.width, doc.height) * (k as number)), bold: bold as boolean, font: font as string, color: doc.background === '#ffffff' || doc.background === '#f4f1ea' ? '#111111' : '#ffffff', shadow: true }))}
                  className="block w-full rounded-lg border border-white/5 bg-ink-800 px-3 py-3 text-left text-white hover:border-accent-500/40" style={{ fontFamily: font as string, fontWeight: bold ? 700 : 400, fontSize: 12 + (k as number) * 90 }}>{label}</button>
              ))}
            </div>
          )}
          {left === 'shapes' && (
            <div><PanelTitle>Shapes</PanelTitle>
              <div className="grid grid-cols-3 gap-2">
                {(['rect', 'ellipse', 'triangle', 'star', 'line'] as const).map((s) => (
                  <button key={s} onClick={() => { const u = Math.min(doc.width, doc.height) * 0.3; addLayer({ id: uid(), type: 'shape', name: s, shape: s, x: doc.width / 2, y: doc.height / 2, w: u, h: s === 'line' ? 8 : u, rotation: 0, opacity: 1, visible: true, fill: s === 'line' ? 'transparent' : '#8b5cf6', stroke: s === 'line' ? '#ffffff' : '#ffffff', strokeWidth: s === 'line' ? 6 : 0, radius: s === 'rect' ? u * 0.08 : 0 } as ShapeLayer); }}
                    className="grid aspect-square place-items-center rounded-lg border border-white/5 bg-ink-800 text-xs capitalize text-zinc-300 hover:border-accent-500/40">
                    <svg viewBox="0 0 40 40" className="h-8 w-8" fill="#8b5cf6" stroke="#fff">
                      {s === 'rect' && <rect x="6" y="6" width="28" height="28" rx="4" />}{s === 'ellipse' && <circle cx="20" cy="20" r="14" />}
                      {s === 'triangle' && <polygon points="20,6 34,34 6,34" />}{s === 'star' && <polygon points="20,4 24.5,15 36,15 27,22.5 30.5,34 20,27 9.5,34 13,22.5 4,15 15.5,15" />}
                      {s === 'line' && <line x1="5" y1="20" x2="35" y2="20" strokeWidth="3" />}
                    </svg>
                  </button>
                ))}
              </div>
            </div>
          )}
          {left === 'stickers' && (
            <div><PanelTitle>Stickers</PanelTitle>
              <div className="grid grid-cols-4 gap-2">
                {STICKERS.map((s) => (
                  <button key={s} onClick={() => { const u = Math.min(doc.width, doc.height) * 0.2; addLayer({ id: uid(), type: 'sticker', name: `Sticker ${s}`, emoji: s, x: doc.width / 2, y: doc.height / 2, w: u, h: u, rotation: 0, opacity: 1, visible: true } as StickerLayer); }}
                    className="grid aspect-square place-items-center rounded-lg bg-ink-800 text-2xl hover:bg-ink-700" aria-label={`Sticker ${s}`}>{s}</button>
                ))}
              </div>
            </div>
          )}
          {left === 'draw' && (
            <div className="space-y-4"><PanelTitle>Draw & annotate</PanelTitle>
              <p className="text-xs text-zinc-500">Drag on the canvas to draw. Strokes go into the selected drawing layer, or a new one.</p>
              <Field label="Colour"><div className="flex flex-wrap gap-2">{['#a78bfa', '#ffffff', '#000000', '#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ec4899'].map((c) => (
                <button key={c} onClick={() => setBrush((b) => ({ ...b, color: c }))} className={cx('h-7 w-7 rounded-full border-2', brush.color === c ? 'border-white' : 'border-transparent')} style={{ background: c }} aria-label={`Colour ${c}`} />))}
                <input type="color" value={brush.color} onChange={(e) => setBrush((b) => ({ ...b, color: e.target.value }))} className="h-7 w-7 cursor-pointer rounded-full bg-transparent" aria-label="Custom colour" /></div></Field>
              <Slider label="Brush size" value={brush.width} min={1} max={80} onChange={(v) => setBrush((b) => ({ ...b, width: v }))} suffix="px" />
              <Button size="sm" className="w-full" onClick={() => setSel(null)}>Start a new drawing layer</Button>
              {selected?.type === 'draw' && <Button size="sm" variant="ghost" className="w-full" onClick={() => updateLayer(selected.id, (l) => ({ strokes: (l as DrawLayer).strokes.slice(0, -1) }))}>Remove last stroke</Button>}
            </div>
          )}
          {left === 'canvas' && <CanvasPanel doc={doc} set={set} />}
        </aside>

        {/* Stage */}
        <div className="relative flex min-w-0 flex-1 flex-col">
          {tool === 'crop' && (
            <div className="flex flex-wrap items-center gap-2 border-b border-white/5 bg-ink-900 px-3 py-2 text-xs">
              <span className="text-zinc-400">Crop ratio</span>
              {CROP_ASPECTS.map(([l, v]) => <button key={l} onClick={() => setAspect(v)} className={cx('rounded-md px-2 py-1', cropAspect === v ? 'bg-accent-500/25 text-white' : 'text-zinc-400 hover:bg-white/5')}>{l}</button>)}
              <div className="ml-auto flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => setCropRect({ x: 0, y: 0, w: 1, h: 1 })}>Reset</Button>
                <Button size="sm" variant="ghost" onClick={() => { setTool('select'); setCropRect(null); }}>Cancel</Button>
                <Button size="sm" variant="primary" onClick={applyCrop}>Apply crop</Button>
              </div>
            </div>
          )}
          <div ref={stageRef} className="relative min-h-[320px] flex-1 overflow-auto bg-[radial-gradient(circle_at_center,#15151f,#0a0a0f)]"
            onDragOver={(e) => e.preventDefault()}
            onDrop={async (e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData('application/x-er-media');
              if (id) { const m = await getMedia(workspace.id, id); if (m) addMedia(m); }
              else if (e.dataTransfer.files.length) onDropFiles(e.dataTransfer.files);
            }}>
            <div className="grid min-h-full min-w-full place-items-center p-6" style={{ width: doc.width * view + 48, height: doc.height * view + 48 }}>
              <div className={cx('relative shadow-[0_30px_80px_-20px_rgba(0,0,0,.8)]', doc.background === 'transparent' && 'checker')}
                style={{ width: doc.width * view, height: doc.height * view, cursor: tool === 'draw' ? 'crosshair' : 'default', touchAction: 'none' }}
                onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
                <canvas ref={canvasRef} className="block h-full w-full" aria-label="Photo canvas" />
                <svg className="pointer-events-none absolute inset-0 overflow-visible" width={doc.width * view} height={doc.height * view}>
                  {selected && tool === 'select' && <Selection l={selected} view={view} />}
                  {compare && (
                    <g>
                      <line x1={doc.width * view * split} x2={doc.width * view * split} y1={0} y2={doc.height * view} stroke="#fff" strokeWidth={2} />
                      <circle cx={doc.width * view * split} cy={doc.height * view / 2} r={12} fill="#fff" />
                      <text x={8} y={20} fill="#fff" fontSize={12} style={{ paintOrder: 'stroke', stroke: '#000', strokeWidth: 3 }}>Before</text>
                      <text x={doc.width * view - 40} y={20} fill="#fff" fontSize={12} style={{ paintOrder: 'stroke', stroke: '#000', strokeWidth: 3 }}>After</text>
                    </g>
                  )}
                </svg>
                {cropFrame && cropRect && <CropOverlay frame={cropFrame} view={view} rect={cropRect} aspect={cropAspect} onChange={setCropRect} />}
              </div>
            </div>
            {!doc.layers.length && (
              <div className="absolute inset-0 grid place-items-center p-6">
                <Dropzone accept="image/jpeg,image/png,image/webp" onFiles={onDropFiles} className="w-full max-w-md bg-ink-900/90 px-8 py-12 text-center backdrop-blur">
                  {busy ? <Loader2 className="mx-auto animate-spin text-accent-300" /> : <Upload className="mx-auto text-accent-300" size={28} />}
                  <p className="mt-3 text-white">Drop photos to start editing</p>
                  <p className="mt-1 text-xs text-zinc-500">JPG, PNG or WebP · multiple files supported · or add text and shapes from the left</p>
                </Dropzone>
              </div>
            )}
          </div>
          <div className="flex items-center gap-1 border-t border-white/5 bg-ink-900 px-3 py-1.5 text-xs text-zinc-400">
            <span>{doc.width}×{doc.height}px</span>
            <div className="ml-auto flex items-center gap-1">
              <IconBtn title="Zoom out" className="h-7 w-7" onClick={() => setZoom(Math.max(0.05, view / 1.25))}><ZoomOut size={15} /></IconBtn>
              <button className="w-14 tabular-nums" onClick={() => setZoom(0)} title="Fit to screen">{Math.round(view * 100)}%</button>
              <IconBtn title="Zoom in" className="h-7 w-7" onClick={() => setZoom(Math.min(8, view * 1.25))}><ZoomIn size={15} /></IconBtn>
              <Button size="sm" variant="ghost" onClick={() => setZoom(1)}>100%</Button>
            </div>
          </div>
        </div>

        {/* Right panel */}
        <aside className="flex max-h-[45vh] shrink-0 flex-col border-t border-white/5 bg-ink-900 md:max-h-none md:w-80 md:border-l md:border-t-0">
          <div className="grid grid-cols-4 gap-1 border-b border-white/5 p-2 text-xs">
            {(['adjust', 'filters', 'props', 'layers'] as const).map((t) => (
              <button key={t} onClick={() => setRight(t)} className={cx('rounded-md py-1.5 capitalize', right === t ? 'bg-ink-600 text-white' : 'text-zinc-400 hover:text-white')}>{t === 'props' ? 'Edit' : t}</button>
            ))}
          </div>
          <div className="panel-scroll flex-1 p-4">
            {right === 'adjust' && (selImage ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between"><PanelTitle>Adjust · {selImage.name}</PanelTitle>
                  <Button size="sm" variant="ghost" onClick={() => updateLayer(selImage.id, { adjust: { ...zeroAdjustments } })}><RotateCcw size={13} /> Reset</Button></div>
                {ADJ.map((a) => (
                  <Slider key={a.key} label={a.label} min={a.min} max={a.max} value={selImage.adjust[a.key]}
                    onReset={() => updateLayer(selImage.id, { adjust: { ...selImage.adjust, [a.key]: 0 } })}
                    onChange={(v) => updateLayer(selImage.id, (l) => ({ adjust: { ...(l as ImageLayer).adjust, [a.key]: v } }), 'adj-' + a.key)} />
                ))}
              </div>
            ) : <Hint text="Select a photo layer to adjust exposure, colour and detail." />)}
            {right === 'filters' && (selImage ? <FilterGrid layer={selImage} getBlob={getBlob} onPick={(f) => updateLayer(selImage.id, { filter: f })} /> : <Hint text="Select a photo layer to apply a filter." />)}
            {right === 'props' && (selected ? (
              <LayerProps l={selected} doc={doc} update={updateLayer} updateText={updateText} onCrop={startCrop} />
            ) : <Hint text="Select a layer on the canvas to edit it." />)}
            {right === 'layers' && (
              <div className="space-y-1">
                <PanelTitle>Layers (top first)</PanelTitle>
                {[...doc.layers].reverse().map((l) => (
                  <div key={l.id} onClick={() => setSel(l.id)} className={cx('group flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1.5 text-sm', sel === l.id ? 'bg-accent-500/15 text-white' : 'hover:bg-white/5')}>
                    <span className="w-5 text-zinc-500">{l.type === 'image' ? <ImageIcon size={14} /> : l.type === 'text' ? <Type size={14} /> : l.type === 'draw' ? <Brush size={14} /> : l.type === 'sticker' ? <Smile size={14} /> : <Shapes size={14} />}</span>
                    <span className="min-w-0 flex-1 truncate">{l.name}</span>
                    <IconBtn title="Move up" className="h-6 w-6" onClick={(e) => { e.stopPropagation(); move(l.id, 1); }}><ChevronUp size={13} /></IconBtn>
                    <IconBtn title="Move down" className="h-6 w-6" onClick={(e) => { e.stopPropagation(); move(l.id, -1); }}><ChevronDown size={13} /></IconBtn>
                    <IconBtn title={l.visible ? 'Hide' : 'Show'} className="h-6 w-6" onClick={(e) => { e.stopPropagation(); updateLayer(l.id, { visible: !l.visible }); }}>{l.visible ? <Eye size={13} /> : <EyeOff size={13} />}</IconBtn>
                    <IconBtn title={l.locked ? 'Unlock' : 'Lock'} className="h-6 w-6" onClick={(e) => { e.stopPropagation(); updateLayer(l.id, { locked: !l.locked }); }}>{l.locked ? <Lock size={13} /> : <Unlock size={13} />}</IconBtn>
                  </div>
                ))}
                {!doc.layers.length && <Hint text="No layers yet." />}
              </div>
            )}
          </div>
          {selected && (
            <div className="flex gap-1 border-t border-white/5 p-2">
              <Button size="sm" variant="ghost" className="flex-1" onClick={() => duplicate(selected.id)}><Copy size={13} /> Duplicate</Button>
              <Button size="sm" variant="danger" className="flex-1" onClick={() => removeLayer(selected.id)}><Trash2 size={13} /> Delete</Button>
            </div>
          )}
        </aside>
      </div>

      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} doc={doc} name={P.meta!.name} projectId={projectId} getBlob={getBlob} />
    </div>
  );
}

function Hint({ text }: { text: string }) {
  return <p className="rounded-lg border border-dashed border-white/10 p-4 text-center text-xs text-zinc-500">{text}</p>;
}

function Selection({ l, view }: { l: Layer; view: number }) {
  const w = l.w * view;
  const h = l.h * view;
  const hs = 9;
  return (
    <g transform={`translate(${l.x * view} ${l.y * view}) rotate(${l.rotation})`}>
      <rect x={-w / 2} y={-h / 2} width={w} height={h} fill="none" stroke="#a78bfa" strokeWidth={1.5} strokeDasharray={l.locked ? '4 3' : undefined} />
      {!l.locked && (
        <>
          {[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => <rect key={`${sx}${sy}`} x={(sx * w) / 2 - hs / 2} y={(sy * h) / 2 - hs / 2} width={hs} height={hs} rx={2} fill="#fff" stroke="#7c3aed" />)}
          {l.type !== 'text' && l.type !== 'sticker' && <>
            <rect x={w / 2 - 4} y={-8} width={8} height={16} rx={3} fill="#fff" stroke="#7c3aed" />
            <rect x={-8} y={h / 2 - 4} width={16} height={8} rx={3} fill="#fff" stroke="#7c3aed" />
          </>}
          <line x1={0} y1={-h / 2} x2={0} y2={-h / 2 - 28} stroke="#a78bfa" />
          <circle cx={0} cy={-h / 2 - 28} r={6} fill="#a78bfa" stroke="#fff" />
        </>
      )}
    </g>
  );
}

function CropOverlay({ frame, view, rect, aspect, onChange }: {
  frame: Layer; view: number; rect: { x: number; y: number; w: number; h: number }; aspect: number | null; onChange: (r: typeof rect) => void;
}) {
  const W = frame.w * view;
  const H = frame.h * view;
  const ref = useRef<{ mode: string; sx: number; sy: number; r: typeof rect } | null>(null);
  const ar = aspect == null ? null : aspect === -1 ? frame.w / frame.h : aspect;
  const down = (mode: string) => (e: RPE) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    ref.current = { mode, sx: e.clientX, sy: e.clientY, r: rect };
  };
  const moveH = (e: RPE) => {
    const s = ref.current;
    if (!s) return;
    const a = (-frame.rotation * Math.PI) / 180;
    const dxs = e.clientX - s.sx;
    const dys = e.clientY - s.sy;
    const dx = (dxs * Math.cos(a) - dys * Math.sin(a)) / W;
    const dy = (dxs * Math.sin(a) + dys * Math.cos(a)) / H;
    let { x, y, w, h } = s.r;
    if (s.mode === 'move') { x = Math.min(1 - w, Math.max(0, x + dx)); y = Math.min(1 - h, Math.max(0, y + dy)); }
    else {
      if (s.mode.includes('l')) { const nx = Math.min(x + w - 0.02, Math.max(0, x + dx)); w += x - nx; x = nx; }
      if (s.mode.includes('r')) w = Math.min(1 - x, Math.max(0.02, w + dx));
      if (s.mode.includes('t')) { const ny = Math.min(y + h - 0.02, Math.max(0, y + dy)); h += y - ny; y = ny; }
      if (s.mode.includes('b')) h = Math.min(1 - y, Math.max(0.02, h + dy));
      if (ar) {
        const nh = (w * W) / ar / H;
        if (y + nh <= 1) h = nh; else { h = 1 - y; w = (h * H * ar) / W; }
      }
    }
    onChange({ x, y, w, h });
  };
  return (
    <div className="absolute" style={{ left: frame.x * view - W / 2, top: frame.y * view - H / 2, width: W, height: H, transform: `rotate(${frame.rotation}deg)` }}
      onPointerMove={moveH} onPointerUp={() => (ref.current = null)}>
      <svg width={W} height={H} className="absolute inset-0 overflow-visible">
        <path fillRule="evenodd" fill="rgba(0,0,0,.6)" d={`M0 0H${W}V${H}H0Z M${rect.x * W} ${rect.y * H}h${rect.w * W}v${rect.h * H}h${-rect.w * W}Z`} />
        <rect x={rect.x * W} y={rect.y * H} width={rect.w * W} height={rect.h * H} fill="none" stroke="#fff" strokeWidth={1.5} />
        {[1, 2].map((i) => <g key={i} stroke="rgba(255,255,255,.35)"><line x1={(rect.x + (rect.w * i) / 3) * W} x2={(rect.x + (rect.w * i) / 3) * W} y1={rect.y * H} y2={(rect.y + rect.h) * H} /><line y1={(rect.y + (rect.h * i) / 3) * H} y2={(rect.y + (rect.h * i) / 3) * H} x1={rect.x * W} x2={(rect.x + rect.w) * W} /></g>)}
      </svg>
      <div className="absolute cursor-move" style={{ left: rect.x * W, top: rect.y * H, width: rect.w * W, height: rect.h * H }} onPointerDown={down('move')} />
      {['tl', 'tr', 'bl', 'br', 't', 'b', 'l', 'r'].map((m) => {
        const cx2 = m.includes('l') ? rect.x : m.includes('r') ? rect.x + rect.w : rect.x + rect.w / 2;
        const cy2 = m.includes('t') ? rect.y : m.includes('b') ? rect.y + rect.h : rect.y + rect.h / 2;
        return <div key={m} onPointerDown={down(m)} className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-sm border-2 border-accent-500 bg-white" style={{ left: cx2 * W, top: cy2 * H, cursor: `${m.length === 2 ? (m === 'tl' || m === 'br' ? 'nwse' : 'nesw') : m === 't' || m === 'b' ? 'ns' : 'ew'}-resize` }} />;
      })}
    </div>
  );
}

function FilterGrid({ layer, getBlob, onPick }: { layer: ImageLayer; getBlob: (id: string) => Promise<Blob | undefined>; onPick: (id: string) => void }) {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    (async () => {
      const blob = await getBlob(layer.mediaId);
      if (!blob) return;
      const bmp = await loadBitmap(layer.mediaId, blob);
      for (const f of FILTERS) {
        const c = await processLayer({ ...layer, adjust: { ...zeroAdjustments }, filter: f.id }, bmp, 140);
        if (!alive) return;
        setThumbs((t) => ({ ...t, [f.id]: c.toDataURL('image/jpeg', 0.8) }));
      }
    })().catch(() => {});
    return () => { alive = false; };
  }, [layer.mediaId, JSON.stringify(layer.crop)]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div><PanelTitle>Filters</PanelTitle>
      <div className="grid grid-cols-3 gap-2">
        {FILTERS.map((f) => (
          <button key={f.id} onClick={() => onPick(f.id)} className={cx('overflow-hidden rounded-lg border text-left', layer.filter === f.id ? 'border-accent-400 ring-1 ring-accent-400' : 'border-white/5')}>
            <div className="checker aspect-square">{thumbs[f.id] && <img src={thumbs[f.id]} alt="" className="h-full w-full object-cover" />}</div>
            <div className="truncate px-1.5 py-1 text-[10px] text-zinc-300">{f.label}</div>
          </button>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-zinc-500">Filters stack with your manual adjustments.</p>
    </div>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="block text-[11px] text-zinc-500">{label}
      <input type="number" className={cx(inputCls, 'mt-1 px-2 py-1.5 text-xs')} value={Math.round(value)} onChange={(e) => { const v = Number(e.target.value); if (isFinite(v)) onChange(v); }} />
    </label>
  );
}

function ColorRow({ label, value, onChange, allowNone }: { label: string; value: string; onChange: (v: string) => void; allowNone?: boolean }) {
  const none = value === 'transparent' || value === '';
  return (
    <div className="flex items-center justify-between text-xs text-zinc-400">
      <span>{label}</span>
      <div className="flex items-center gap-2">
        {allowNone && <button onClick={() => onChange(none ? '#000000' : '')} className={cx('rounded px-2 py-0.5', none ? 'bg-ink-600 text-white' : 'text-zinc-500')}>{none ? 'None' : 'Off'}</button>}
        <input type="color" value={none ? '#000000' : value.slice(0, 7)} onChange={(e) => onChange(e.target.value)} className="h-7 w-10 cursor-pointer rounded bg-transparent" aria-label={label} />
      </div>
    </div>
  );
}

function LayerProps({ l, doc, update, updateText, onCrop }: {
  l: Layer; doc: PhotoDoc; update: (id: string, p: Partial<Layer> | ((l: Layer) => Partial<Layer>), merge?: string) => void;
  updateText: (id: string, p: Partial<TextLayer>, merge?: string) => void; onCrop: () => void;
}) {
  return (
    <div className="space-y-5">
      <PanelTitle>{l.type} · {l.name}</PanelTitle>
      {l.type === 'text' && (
        <div className="space-y-3">
          <textarea className={cx(inputCls, 'min-h-[72px]')} value={l.text} onChange={(e) => updateText(l.id, { text: e.target.value, name: e.target.value.slice(0, 18) || 'Text' }, 'text')} aria-label="Text content" />
          <select className={inputCls} value={l.font} onChange={(e) => updateText(l.id, { font: e.target.value })} aria-label="Font">
            {FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
          </select>
          <Slider label="Size" min={6} max={Math.round(Math.max(doc.width, doc.height) * 0.4)} value={l.size} onChange={(v) => updateText(l.id, { size: v }, 'size')} suffix="px" />
          <div className="flex gap-1">
            <IconBtn title="Bold" active={l.bold} onClick={() => updateText(l.id, { bold: !l.bold })}><b>B</b></IconBtn>
            <IconBtn title="Italic" active={l.italic} onClick={() => updateText(l.id, { italic: !l.italic })}><i>I</i></IconBtn>
            {(['left', 'center', 'right'] as const).map((a) => <IconBtn key={a} title={`Align ${a}`} active={l.align === a} onClick={() => updateText(l.id, { align: a })}><span className="text-[10px] uppercase">{a[0]}</span></IconBtn>)}
            <IconBtn title="Shadow" active={!!l.shadow} onClick={() => updateText(l.id, { shadow: !l.shadow })}><span className="text-[10px]">S</span></IconBtn>
          </div>
          <ColorRow label="Text colour" value={l.color} onChange={(v) => updateText(l.id, { color: v }, 'tc')} />
          <ColorRow label="Outline" value={l.stroke || ''} allowNone onChange={(v) => updateText(l.id, { stroke: v || undefined }, 'ts')} />
          <ColorRow label="Background" value={l.bg || ''} allowNone onChange={(v) => updateText(l.id, { bg: v || undefined }, 'tb')} />
        </div>
      )}
      {l.type === 'shape' && (
        <div className="space-y-3">
          <ColorRow label="Fill" value={l.fill} allowNone onChange={(v) => update(l.id, { fill: v || 'transparent' }, 'fill')} />
          <ColorRow label="Stroke" value={l.stroke} onChange={(v) => update(l.id, { stroke: v }, 'stroke')} />
          <Slider label="Stroke width" min={0} max={60} value={l.strokeWidth} onChange={(v) => update(l.id, { strokeWidth: v }, 'sw')} />
          {l.shape === 'rect' && <Slider label="Corner radius" min={0} max={Math.round(Math.min(l.w, l.h) / 2)} value={l.radius} onChange={(v) => update(l.id, { radius: v }, 'rad')} />}
        </div>
      )}
      {l.type === 'sticker' && (
        <div className="grid grid-cols-6 gap-1">{STICKERS.map((s) => <button key={s} onClick={() => update(l.id, { emoji: s, name: `Sticker ${s}` })} className={cx('rounded p-1 text-lg', l.emoji === s && 'bg-accent-500/25')}>{s}</button>)}</div>
      )}
      {l.type === 'image' && (
        <div className="flex flex-wrap gap-1">
          <Button size="sm" onClick={onCrop}><Crop size={13} /> Crop</Button>
          <IconBtn title="Flip horizontal" active={l.flipH} onClick={() => update(l.id, { flipH: !l.flipH })}><FlipHorizontal2 size={16} /></IconBtn>
          <IconBtn title="Flip vertical" active={l.flipV} onClick={() => update(l.id, { flipV: !l.flipV })}><FlipVertical2 size={16} /></IconBtn>
          <Button size="sm" variant="ghost" onClick={() => { const s = Math.min(doc.width / l.w, doc.height / l.h); update(l.id, { w: l.w * s, h: l.h * s, x: doc.width / 2, y: doc.height / 2, rotation: 0 }); }}>Fit</Button>
          <Button size="sm" variant="ghost" onClick={() => { const s = Math.max(doc.width / l.w, doc.height / l.h); update(l.id, { w: l.w * s, h: l.h * s, x: doc.width / 2, y: doc.height / 2, rotation: 0 }); }}>Fill</Button>
        </div>
      )}
      <div>
        <div className="mb-2 text-xs text-zinc-400">Position & size</div>
        <div className="grid grid-cols-2 gap-2">
          <NumberField label="X" value={l.x} onChange={(v) => update(l.id, { x: v })} />
          <NumberField label="Y" value={l.y} onChange={(v) => update(l.id, { y: v })} />
          {l.type !== 'text' && <>
            <NumberField label="Width" value={l.w} onChange={(v) => update(l.id, { w: Math.max(1, v) })} />
            <NumberField label="Height" value={l.h} onChange={(v) => update(l.id, { h: Math.max(1, v) })} />
          </>}
        </div>
      </div>
      <div className="space-y-3">
        <Slider label="Rotation" min={-180} max={180} value={l.rotation} onChange={(v) => update(l.id, { rotation: v }, 'rotation')} suffix="°" onReset={() => update(l.id, { rotation: 0 })} />
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => update(l.id, (x) => ({ rotation: ((x.rotation - 90 + 540) % 360) - 180 }))}><RotateCcw size={13} /> 90°</Button>
          <Button size="sm" variant="ghost" onClick={() => update(l.id, (x) => ({ rotation: ((x.rotation + 90 + 540) % 360) - 180 }))}><RotateCw size={13} /> 90°</Button>
          <Button size="sm" variant="ghost" onClick={() => update(l.id, { x: doc.width / 2, y: doc.height / 2 })}>Centre</Button>
        </div>
        <Slider label="Opacity / transparency" min={0} max={100} value={l.opacity * 100} onChange={(v) => update(l.id, { opacity: v / 100 }, 'opacity')} suffix="%" />
      </div>
    </div>
  );
}

function CanvasPanel({ doc, set }: { doc: PhotoDoc; set: (u: (d: PhotoDoc) => PhotoDoc, o?: { merge?: string }) => void }) {
  const [w, setW] = useState(doc.width);
  const [h, setH] = useState(doc.height);
  const [scaleContent, setScaleContent] = useState(true);
  const [lockRatio, setLockRatio] = useState(true);
  useEffect(() => { setW(doc.width); setH(doc.height); }, [doc.width, doc.height]);
  const resize = (nw: number, nh: number) => set((d) => {
    const sx = nw / d.width;
    const sy = nh / d.height;
    const k = Math.min(sx, sy);
    const layers = d.layers.map((l) => {
      if (!scaleContent) return { ...l, x: l.x + (nw - d.width) / 2, y: l.y + (nh - d.height) / 2 };
      const base = { ...l, x: l.x * sx, y: l.y * sy, w: l.w * k, h: l.h * k };
      if (l.type === 'text') return { ...base, size: Math.max(4, Math.round(l.size * k)) } as Layer;
      if (l.type === 'draw') return { ...l, x: l.x * sx, y: l.y * sy, w: l.w * sx, h: l.h * sy } as Layer;
      return base as Layer;
    });
    return { ...d, width: nw, height: nh, layers };
  });
  const rotateCanvas = (dir: 1 | -1) => set((d) => ({
    ...d, width: d.height, height: d.width,
    layers: d.layers.map((l) => ({ ...l, x: dir === 1 ? d.height - l.y : l.y, y: dir === 1 ? l.x : d.width - l.x, rotation: ((l.rotation + 90 * dir + 540) % 360) - 180 })),
  }));
  const flipCanvas = (axis: 'h' | 'v') => set((d) => ({
    ...d,
    layers: d.layers.map((l) => {
      const base = axis === 'h' ? { ...l, x: d.width - l.x, rotation: -l.rotation } : { ...l, y: d.height - l.y, rotation: -l.rotation };
      if (l.type === 'image') return { ...base, flipH: axis === 'h' ? !l.flipH : l.flipH, flipV: axis === 'v' ? !l.flipV : l.flipV } as Layer;
      if (l.type === 'draw') return { ...base, strokes: l.strokes.map((s) => ({ ...s, points: s.points.map((p, i) => ((i % 2 === 0) === (axis === 'h') ? 1 - p : p)) })) } as Layer;
      return base as Layer;
    }),
  }));
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <PanelTitle>Canvas size</PanelTitle>
        <div className="grid grid-cols-2 gap-2">
          <NumberField label="Width" value={w} onChange={(v) => { setW(v); if (lockRatio) setH(Math.round((v * doc.height) / doc.width)); }} />
          <NumberField label="Height" value={h} onChange={(v) => { setH(v); if (lockRatio) setW(Math.round((v * doc.width) / doc.height)); }} />
        </div>
        <label className="flex items-center gap-2 text-xs text-zinc-400"><input type="checkbox" checked={lockRatio} onChange={(e) => setLockRatio(e.target.checked)} /> Keep aspect ratio</label>
        <label className="flex items-center gap-2 text-xs text-zinc-400"><input type="checkbox" checked={scaleContent} onChange={(e) => setScaleContent(e.target.checked)} /> Scale content with canvas</label>
        <Button size="sm" className="w-full" disabled={(w === doc.width && h === doc.height) || w < 16 || h < 16 || w > 8000 || h > 8000} onClick={() => resize(Math.round(w), Math.round(h))}>Apply size</Button>
        <select className={inputCls} value="" onChange={(e) => { const s = SOCIAL_SIZES.find((x) => x.id === e.target.value); if (s) resize(s.w, s.h); }} aria-label="Preset sizes">
          <option value="">Resize to preset…</option>
          {SOCIAL_SIZES.map((s) => <option key={s.id} value={s.id}>{s.label} ({s.w}×{s.h})</option>)}
        </select>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" onClick={() => rotateCanvas(-1)}><RotateCcw size={13} /> Rotate</Button>
          <Button size="sm" variant="ghost" onClick={() => rotateCanvas(1)}><RotateCw size={13} /> Rotate</Button>
          <Button size="sm" variant="ghost" onClick={() => flipCanvas('h')}><FlipHorizontal2 size={13} /> Flip</Button>
          <Button size="sm" variant="ghost" onClick={() => flipCanvas('v')}><FlipVertical2 size={13} /> Flip</Button>
        </div>
      </div>
      <div className="space-y-3">
        <PanelTitle>Background colour</PanelTitle>
        <div className="flex flex-wrap gap-2">
          {['#ffffff', '#000000', '#0d0b1a', '#f4f1ea', '#1e3a5f', '#7c3aed', '#ef4444', '#fbbf24', 'transparent'].map((c) => (
            <button key={c} onClick={() => set((d) => ({ ...d, background: c }))} className={cx('h-7 w-7 rounded-md border-2', c === 'transparent' && 'checker', doc.background === c ? 'border-accent-400' : 'border-white/10')} style={{ background: c === 'transparent' ? undefined : c }} aria-label={c === 'transparent' ? 'Transparent' : c} title={c} />
          ))}
          <input type="color" value={doc.background === 'transparent' ? '#ffffff' : doc.background} onChange={(e) => set((d) => ({ ...d, background: e.target.value }), { merge: 'bg' })} className="h-7 w-9 cursor-pointer bg-transparent" aria-label="Custom background" />
        </div>
      </div>
      <div className="space-y-3">
        <PanelTitle>Frame</PanelTitle>
        <div className="grid grid-cols-3 gap-1 text-xs">
          {(['none', 'solid', 'polaroid', 'double', 'film'] as const).map((s) => (
            <button key={s} onClick={() => set((d) => ({ ...d, frame: { ...d.frame, style: s, color: s === 'film' ? '#111111' : d.frame.color } }))} className={cx('rounded-md py-1.5 capitalize', doc.frame.style === s ? 'bg-accent-500/25 text-white' : 'bg-ink-800 text-zinc-400')}>{s}</button>
          ))}
        </div>
        {doc.frame.style !== 'none' && <>
          <ColorRow label="Frame colour" value={doc.frame.color} onChange={(v) => set((d) => ({ ...d, frame: { ...d.frame, color: v } }), { merge: 'fc' })} />
          <Slider label="Frame size" min={5} max={100} value={doc.frame.size} onChange={(v) => set((d) => ({ ...d, frame: { ...d.frame, size: v } }), { merge: 'fs' })} />
        </>}
      </div>
    </div>
  );
}

function ExportDialog({ open, onClose, doc, name, projectId, getBlob }: {
  open: boolean; onClose: () => void; doc: PhotoDoc; name: string; projectId: string; getBlob: (id: string) => Promise<Blob | undefined>;
}) {
  const { workspace } = useLocalWorkspace();
  const toast = useToast();
  const [fmt, setFmt] = useState<'image/png' | 'image/jpeg' | 'image/webp'>(workspace.settings.defaultPhotoFormat);
  const [quality, setQuality] = useState(92);
  const [scale, setScale] = useState(1);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<{ size: number; w: number; h: number } | null>(null);
  useEffect(() => { if (open) setResult(null); }, [open]);
  const W = Math.round(doc.width * scale);
  const H = Math.round(doc.height * scale);
  const tooBig = W * H > 16384 * 16384 || W > 16384 || H > 16384;
  const webpOk = useMemo(() => { const c = document.createElement('canvas'); c.width = c.height = 1; return c.toDataURL('image/webp').startsWith('data:image/webp'); }, []);

  const run = async () => {
    setProgress(0.1);
    try {
      const imgs = await prepareImages(doc, scale, getBlob);
      setProgress(0.6);
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const ctx = c.getContext('2d')!;
      if (fmt === 'image/jpeg' && doc.background === 'transparent') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); }
      renderDoc(ctx, fmt === 'image/jpeg' && doc.background === 'transparent' ? { ...doc, background: '#ffffff' } : doc, { scale, images: imgs });
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, fmt, quality / 100));
      c.width = 0;
      if (!blob) throw new Error('The browser could not encode this image (it may be too large).');
      if (blob.type !== fmt) throw new Error(`This browser cannot encode ${fmt.split('/')[1].toUpperCase()}. Choose another format.`);
      setProgress(0.9);
      const ext = fmt === 'image/jpeg' ? 'jpg' : fmt.split('/')[1];
      const file = `${name.replace(/[^\w\- ]+/g, '').trim() || 'image'}_${W}x${H}.${ext}`;
      await putExport({ id: uid(), userId: workspace.id, projectId, name: file, type: fmt, size: blob.size, width: W, height: H, blob, createdAt: Date.now() });
      logActivity(workspace.id, `Exported “${file}”`);
      downloadBlob(blob, file);
      setResult({ size: blob.size, w: W, h: H });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally { setProgress(null); }
  };

  return (
    <Modal open={open} onClose={onClose} title="Export image">
      <div className="space-y-4">
        <Field label="Format">
          <div className="grid grid-cols-3 gap-2">
            {([['image/png', 'PNG'], ['image/jpeg', 'JPG'], ['image/webp', 'WebP']] as const).map(([v, l]) => (
              <button key={v} disabled={v === 'image/webp' && !webpOk} onClick={() => setFmt(v)} className={cx('rounded-lg border py-2 text-sm disabled:opacity-30', fmt === v ? 'border-accent-400 bg-accent-500/10 text-white' : 'border-white/10 text-zinc-300')}>{l}</button>
            ))}
          </div>
          {!webpOk && <p className="mt-1 text-xs text-amber-300">This browser can't encode WebP.</p>}
        </Field>
        {fmt !== 'image/png' && <Slider label="Quality" min={10} max={100} value={quality} onChange={setQuality} suffix="%" />}
        <Field label="Resolution">
          <div className="grid grid-cols-4 gap-2">
            {[0.25, 0.5, 1, 2].map((s) => <button key={s} onClick={() => setScale(s)} className={cx('rounded-lg border py-2 text-xs', scale === s ? 'border-accent-400 bg-accent-500/10 text-white' : 'border-white/10 text-zinc-300')}>{s * 100}%</button>)}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-zinc-400">
            Width <input type="number" className={cx(inputCls, 'w-24 py-1')} value={W} min={16} onChange={(e) => setScale(Math.max(16, +e.target.value) / doc.width)} /> → {W}×{H}px
          </div>
          {tooBig && <p className="mt-1 text-xs text-red-300">That size exceeds browser canvas limits.</p>}
          {scale > 1 && <p className="mt-1 text-xs text-zinc-500">Upscaling above 100% enlarges pixels; photos won't gain detail.</p>}
        </Field>
        {doc.background === 'transparent' && fmt === 'image/jpeg' && <p className="text-xs text-amber-300">JPG has no transparency; a white background will be used.</p>}
        {progress != null && <Progress value={progress} />}
        {result && <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">Exported {result.w}×{result.h} · {fmtBytes(result.size)}. The download started and a copy is in Exported Files.</p>}
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Close</Button><Button variant="primary" disabled={progress != null || tooBig} onClick={run}><Download size={15} /> Export & download</Button></div>
      </div>
    </Modal>
  );
}
