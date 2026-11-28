import type { Adjustments } from './types';

export interface FilterPreset {
  id: string;
  label: string;
  adjust: Partial<Adjustments>;
  grayscale?: number; // 0..1
  sepia?: number; // 0..1
  hue?: number; // degrees
}

// Shared by the photo and video editors so a "Cinematic" look matches across both.
export const FILTERS: FilterPreset[] = [
  { id: 'none', label: 'Original', adjust: {} },
  { id: 'natural', label: 'Natural', adjust: { contrast: 6, saturation: 8, shadows: 8 } },
  { id: 'cinematic', label: 'Cinematic', adjust: { contrast: 22, saturation: -18, temperature: -8, shadows: -10, highlights: -12, vignette: 35 } },
  { id: 'teal', label: 'Teal & Orange', adjust: { contrast: 18, saturation: 12, temperature: 14, tint: -10, vignette: 20 }, hue: -6 },
  { id: 'portrait', label: 'Portrait', adjust: { brightness: 6, contrast: -4, saturation: -6, temperature: 8, highlights: -10, shadows: 14 } },
  { id: 'vintage', label: 'Vintage', adjust: { contrast: -10, saturation: -25, temperature: 18, brightness: 4, vignette: 40 }, sepia: 0.35 },
  { id: 'bw', label: 'Black & White', adjust: { contrast: 18 }, grayscale: 1 },
  { id: 'noir', label: 'Noir', adjust: { contrast: 45, brightness: -8, vignette: 55 }, grayscale: 1 },
  { id: 'warm', label: 'Warm', adjust: { temperature: 30, saturation: 6 } },
  { id: 'cool', label: 'Cool', adjust: { temperature: -30, tint: 4 } },
  { id: 'pro', label: 'Professional', adjust: { contrast: 12, saturation: 4, sharpness: 30, highlights: -8, shadows: 6 } },
  { id: 'vivid', label: 'Vivid (Social)', adjust: { contrast: 14, saturation: 38, brightness: 4 } },
  { id: 'fade', label: 'Matte (Social)', adjust: { contrast: -22, brightness: 8, saturation: -10, shadows: 20 } },
  { id: 'golden', label: 'Golden Hour', adjust: { temperature: 38, tint: 8, saturation: 12, highlights: -6, vignette: 18 } },
];

export const filterById = (id: string) => FILTERS.find((f) => f.id === id) ?? FILTERS[0];

export interface SizePreset {
  id: string;
  label: string;
  w: number;
  h: number;
  group: 'social' | 'video' | 'print';
}

export const SOCIAL_SIZES: SizePreset[] = [
  { id: 'yt-thumb', label: 'YouTube Thumbnail', w: 1280, h: 720, group: 'social' },
  { id: 'yt-shorts', label: 'YouTube Shorts', w: 1080, h: 1920, group: 'social' },
  { id: 'ig-reel', label: 'Instagram Reel', w: 1080, h: 1920, group: 'social' },
  { id: 'ig-post', label: 'Instagram Post', w: 1080, h: 1350, group: 'social' },
  { id: 'ig-square', label: 'Instagram Square', w: 1080, h: 1080, group: 'social' },
  { id: 'ig-story', label: 'Instagram Story', w: 1080, h: 1920, group: 'social' },
  { id: 'fb-post', label: 'Facebook Post', w: 1200, h: 630, group: 'social' },
  { id: 'li-post', label: 'LinkedIn Post', w: 1200, h: 627, group: 'social' },
  { id: 'wa-status', label: 'WhatsApp Status', w: 1080, h: 1920, group: 'social' },
];

export const VIDEO_ASPECTS = [
  { id: '16:9', label: 'Landscape 16:9', w: 16, h: 9 },
  { id: '9:16', label: 'Vertical 9:16', w: 9, h: 16 },
  { id: '1:1', label: 'Square 1:1', w: 1, h: 1 },
  { id: '4:5', label: 'Portrait 4:5', w: 4, h: 5 },
];

export const FONTS = [
  'Inter', 'Fraunces', 'Georgia', 'Arial', 'Helvetica', 'Impact', 'Trebuchet MS', 'Courier New', 'Verdana', 'Times New Roman',
];

export const STICKERS = ['⭐', '🔥', '❤️', '✨', '🎉', '👍', '😎', '😂', '🎬', '📸', '💯', '🚀', '🌈', '☀️', '🌙', '🎵', '💡', '✅', '👉', '🏆', '💎', '🌸', '⚡', '🎯'];
