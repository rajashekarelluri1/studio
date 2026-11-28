// ---------- Shared domain types ----------

export interface User {
  id: string;
  name: string;
  email: string;
  salt: string; // base64
  hash: string; // base64 PBKDF2-SHA256
  createdAt: number;
  settings: UserSettings;
}

export interface UserSettings {
  autosave: boolean;
  defaultPhotoFormat: 'image/png' | 'image/jpeg' | 'image/webp';
  defaultVideoResolution: number; // short-side px
  reduceMotion: boolean;
}

export const defaultSettings: UserSettings = {
  autosave: true,
  defaultPhotoFormat: 'image/png',
  defaultVideoResolution: 1080,
  reduceMotion: false,
};

export type ProjectKind = 'photo' | 'video';

export interface ProjectMeta {
  id: string;
  userId: string;
  kind: ProjectKind;
  name: string;
  thumbnail?: string; // small JPEG data URL
  width: number;
  height: number;
  createdAt: number;
  updatedAt: number;
  template?: string;
}

export interface ProjectRecord extends ProjectMeta {
  data: PhotoDoc | VideoDoc;
}

export interface MediaRecord {
  id: string;
  userId: string;
  name: string;
  type: string; // MIME
  kind: 'video' | 'audio' | 'image';
  size: number;
  duration?: number;
  width?: number;
  height?: number;
  thumbnail?: string;
  blob: Blob;
  createdAt: number;
}

export interface ExportRecord {
  id: string;
  userId: string;
  projectId: string;
  name: string;
  type: string;
  size: number;
  width: number;
  height: number;
  blob: Blob;
  createdAt: number;
}

export interface ActivityRecord {
  id: string;
  userId: string;
  text: string;
  at: number;
}

// ---------- Photo ----------

export interface Adjustments {
  brightness: number; // -100..100
  contrast: number;
  saturation: number;
  exposure: number;
  highlights: number;
  shadows: number;
  temperature: number;
  tint: number;
  sharpness: number; // 0..100
  blur: number; // 0..20 px
  vignette: number; // 0..100
}

export const zeroAdjustments: Adjustments = {
  brightness: 0, contrast: 0, saturation: 0, exposure: 0, highlights: 0, shadows: 0,
  temperature: 0, tint: 0, sharpness: 0, blur: 0, vignette: 0,
};

interface LayerBase {
  id: string;
  name: string;
  x: number; // centre, canvas px
  y: number;
  w: number;
  h: number;
  rotation: number; // degrees
  opacity: number; // 0..1
  visible: boolean;
  locked?: boolean;
}

export interface ImageLayer extends LayerBase {
  type: 'image';
  mediaId: string;
  crop: { x: number; y: number; w: number; h: number }; // fraction of source 0..1
  flipH: boolean;
  flipV: boolean;
  adjust: Adjustments;
  filter: string; // preset id
}

export interface TextLayer extends LayerBase {
  type: 'text';
  text: string;
  font: string;
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  stroke?: string;
  shadow?: boolean;
  bg?: string;
}

export interface ShapeLayer extends LayerBase {
  type: 'shape';
  shape: 'rect' | 'ellipse' | 'triangle' | 'line' | 'star';
  fill: string;
  stroke: string;
  strokeWidth: number;
  radius: number;
}

export interface StickerLayer extends LayerBase {
  type: 'sticker';
  emoji: string;
}

export interface DrawLayer extends LayerBase {
  type: 'draw';
  strokes: { color: string; width: number; points: number[] }[]; // canvas-space points
}

export type Layer = ImageLayer | TextLayer | ShapeLayer | StickerLayer | DrawLayer;

export interface PhotoDoc {
  width: number;
  height: number;
  background: string; // css colour or 'transparent'
  frame: { style: 'none' | 'solid' | 'polaroid' | 'double' | 'film'; color: string; size: number };
  layers: Layer[];
}

// ---------- Video ----------

export interface VideoAdjust {
  brightness: number; // -100..100
  contrast: number;
  saturation: number;
  exposure: number;
  temperature: number;
  blur: number; // px
  vignette: number; // 0..100
  filter: string;
}

export const zeroVideoAdjust: VideoAdjust = {
  brightness: 0, contrast: 0, saturation: 0, exposure: 0, temperature: 0, blur: 0, vignette: 0, filter: 'none',
};

export interface ClipTransform {
  x: number; // offset as fraction of output width (0 = centred)
  y: number;
  scale: number;
  rotation: number; // degrees
  flipH: boolean;
  flipV: boolean;
  crop: { l: number; t: number; r: number; b: number }; // fraction trimmed from each edge
  fit: 'contain' | 'cover';
  opacity: number;
}

export const defaultTransform: ClipTransform = {
  x: 0, y: 0, scale: 1, rotation: 0, flipH: false, flipV: false,
  crop: { l: 0, t: 0, r: 0, b: 0 }, fit: 'contain', opacity: 1,
};

export type TransitionType = 'none' | 'crossfade' | 'fadeblack' | 'wipeleft' | 'slideleft' | 'zoom';

export interface MediaClip {
  id: string;
  trackId: string;
  kind: 'video' | 'audio' | 'image';
  mediaId: string;
  name: string;
  start: number; // timeline seconds
  in: number; // source seconds
  out: number; // source seconds (for images: duration)
  speed: number;
  volume: number; // 0..2
  muted: boolean;
  fadeIn: number; // seconds (video: opacity+audio, audio: gain)
  fadeOut: number;
  adjust: VideoAdjust;
  transform: ClipTransform;
  transition: { type: TransitionType; duration: number }; // into this clip
}

export interface TextClip {
  id: string;
  trackId: string;
  kind: 'text';
  name: string;
  start: number;
  duration: number;
  text: string;
  font: string;
  size: number; // fraction of output height *1000
  color: string;
  bold: boolean;
  italic: boolean;
  x: number; // 0..1
  y: number; // 0..1
  align: 'left' | 'center' | 'right';
  bg: string; // '' none
  stroke: string;
  animation: 'none' | 'fade' | 'slideup' | 'pop' | 'typewriter';
  subtitle?: boolean;
}

export type Clip = MediaClip | TextClip;

export interface Track {
  id: string;
  type: 'video' | 'audio' | 'text';
  name: string;
  muted: boolean;
  hidden: boolean;
}

export interface VideoDoc {
  width: number;
  height: number;
  fps: number;
  background: string;
  tracks: Track[];
  clips: Clip[];
}
