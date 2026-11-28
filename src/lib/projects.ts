import { getProject, logActivity, saveProject, uid } from './db';
import { measureText } from '../photo/render';
import type { Layer, MediaRecord, PhotoDoc, ProjectRecord, TextLayer, Track, VideoDoc } from './types';
import { zeroAdjustments } from './types';

export function textLayer(p: Partial<TextLayer> & { text: string; x: number; y: number; size: number }): TextLayer {
  const l: TextLayer = {
    id: uid(), type: 'text', name: p.text.slice(0, 18) || 'Text', w: 10, h: 10, rotation: 0, opacity: 1, visible: true,
    font: 'Inter', color: '#ffffff', bold: false, italic: false, align: 'center', ...p,
  };
  return { ...l, ...measureText(l) };
}

export type TemplateStyle = 'blank' | 'bold' | 'minimal' | 'quote';

export function templateLayers(style: TemplateStyle, W: number, H: number): { background: string; layers: Layer[] } {
  const u = Math.min(W, H);
  if (style === 'bold') {
    return {
      background: '#0d0b1a',
      layers: [
        { id: uid(), type: 'shape', name: 'Glow', shape: 'ellipse', x: W * 0.78, y: H * 0.3, w: u * 0.9, h: u * 0.9, rotation: 0, opacity: 0.55, visible: true, fill: '#7c3aed', stroke: 'transparent', strokeWidth: 0, radius: 0 },
        { id: uid(), type: 'shape', name: 'Accent bar', shape: 'rect', x: W * 0.5, y: H * 0.72, w: W * 0.36, h: u * 0.018, rotation: 0, opacity: 1, visible: true, fill: '#60a5fa', stroke: 'transparent', strokeWidth: 0, radius: u * 0.01 },
        textLayer({ text: 'YOUR BIG TITLE', x: W / 2, y: H * 0.52, size: Math.round(u * 0.13), bold: true, font: 'Impact', stroke: '#000000', shadow: true }),
        textLayer({ text: 'Subtitle goes here', x: W / 2, y: H * 0.81, size: Math.round(u * 0.05), color: '#c4b5fd' }),
      ],
    };
  }
  if (style === 'minimal') {
    return {
      background: '#f4f1ea',
      layers: [
        { id: uid(), type: 'shape', name: 'Line', shape: 'rect', x: W / 2, y: H * 0.6, w: u * 0.18, h: Math.max(2, u * 0.004), rotation: 0, opacity: 1, visible: true, fill: '#1a1a1a', stroke: 'transparent', strokeWidth: 0, radius: 0 },
        textLayer({ text: 'Simple & elegant', x: W / 2, y: H * 0.5, size: Math.round(u * 0.1), font: 'Fraunces', color: '#151515' }),
        textLayer({ text: 'ELLURI STUDIO', x: W / 2, y: H * 0.68, size: Math.round(u * 0.032), color: '#555555', bold: true }),
      ],
    };
  }
  if (style === 'quote') {
    return {
      background: '#1e3a5f',
      layers: [
        { id: uid(), type: 'shape', name: 'Card', shape: 'rect', x: W / 2, y: H / 2, w: W * 0.82, h: H * 0.62, rotation: 0, opacity: 0.18, visible: true, fill: '#ffffff', stroke: 'transparent', strokeWidth: 0, radius: u * 0.04 },
        textLayer({ text: '“', x: W / 2, y: H * 0.3, size: Math.round(u * 0.22), font: 'Georgia', color: '#93c5fd' }),
        textLayer({ text: 'Create something\nyou love today.', x: W / 2, y: H * 0.52, size: Math.round(u * 0.075), font: 'Fraunces', italic: true }),
        textLayer({ text: '— Elluri Rajashekar', x: W / 2, y: H * 0.7, size: Math.round(u * 0.035), color: '#bfdbfe' }),
      ],
    };
  }
  return { background: '#ffffff', layers: [] };
}

export function imageLayerFor(m: MediaRecord, W: number, H: number, fill = true) {
  const iw = m.width || W;
  const ih = m.height || H;
  const s = fill ? Math.min(W / iw, H / ih) : Math.min(W / iw, H / ih) * 0.6;
  return {
    id: uid(), type: 'image' as const, name: m.name, mediaId: m.id, x: W / 2, y: H / 2, w: iw * s, h: ih * s, rotation: 0, opacity: 1,
    visible: true, crop: { x: 0, y: 0, w: 1, h: 1 }, flipH: false, flipV: false, adjust: { ...zeroAdjustments }, filter: 'none',
  };
}

export async function createPhotoProject(userId: string, opts: { name: string; width: number; height: number; style?: TemplateStyle; media?: MediaRecord; template?: string }) {
  let { width, height } = opts;
  if (opts.media && !opts.template) { width = opts.media.width || width; height = opts.media.height || height; }
  const t = templateLayers(opts.style ?? 'blank', width, height);
  const doc: PhotoDoc = {
    width, height, background: opts.media && !opts.template ? '#ffffff' : t.background,
    frame: { style: 'none', color: '#ffffff', size: 30 },
    layers: opts.media ? [imageLayerFor(opts.media, width, height, true), ...t.layers] : t.layers,
  };
  const now = Date.now();
  const p: ProjectRecord = { id: uid(), userId, kind: 'photo', name: opts.name, width, height, createdAt: now, updatedAt: now, template: opts.template, data: doc, thumbnail: opts.media?.thumbnail };
  await saveProject(p);
  logActivity(userId, `Created photo project “${opts.name}”`);
  return p;
}

export function defaultTracks(): Track[] {
  return [
    { id: uid(), type: 'text', name: 'Titles', muted: false, hidden: false },
    { id: uid(), type: 'video', name: 'Overlay', muted: false, hidden: false },
    { id: uid(), type: 'video', name: 'Main', muted: false, hidden: false },
    { id: uid(), type: 'audio', name: 'Music', muted: false, hidden: false },
    { id: uid(), type: 'audio', name: 'Voice / SFX', muted: false, hidden: false },
  ];
}

export async function createVideoProject(userId: string, opts: { name: string; width: number; height: number; template?: string }) {
  const doc: VideoDoc = { width: opts.width, height: opts.height, fps: 30, background: '#000000', tracks: defaultTracks(), clips: [] };
  const now = Date.now();
  const p: ProjectRecord = { id: uid(), userId, kind: 'video', name: opts.name, width: opts.width, height: opts.height, createdAt: now, updatedAt: now, template: opts.template, data: doc };
  await saveProject(p);
  logActivity(userId, `Created video project “${opts.name}”`);
  return p;
}

export async function duplicateProject(userId: string, id: string) {
  const p = await getProject(userId, id);
  if (!p) throw new Error('Project not found');
  const now = Date.now();
  const copy: ProjectRecord = { ...structuredClone(p), id: uid(), name: `${p.name} (copy)`, createdAt: now, updatedAt: now };
  await saveProject(copy);
  logActivity(userId, `Duplicated “${p.name}”`);
  return copy;
}

export async function renameProject(userId: string, id: string, name: string) {
  const p = await getProject(userId, id);
  if (!p) throw new Error('Project not found');
  await saveProject({ ...p, name, updatedAt: Date.now() });
}
