# Elluri Studio – Creative Editing Platform

**Brand:** Elluri Rajashekar · **Logo:** ER · *Developed by Elluri Rajashekar*

A browser-based video and photo editor. All media is processed on the user's device and is never uploaded.

## Run it

```bash
npm install
npm run dev            # http://localhost:5173
npm run build          # static site in dist/ (code-split; host it on Netlify, Vercel, GitHub Pages and similar)
npm run build:single   # one self-contained HTML file in dist-single/
```

## GitHub Pages

Pushing to `main` builds and deploys the site with GitHub Actions at
`https://rajashekarelluri1.github.io/studio/`. The deployment workflow sets the
Vite base path for this project repository; regular local builds keep using `/`.

## Stack

React 18, TypeScript, Vite, Tailwind CSS, Framer Motion, `idb` (IndexedDB), Canvas 2D (GPU-accelerated), Web Workers, Web Audio, MediaRecorder, and `fix-webm-duration`.

## Folder structure

```
src/
  App.tsx                 routes and lazy-loaded editors
  lib/
    types.ts              domain model (projects, layers, clips, tracks)
    db.ts                 IndexedDB data layer and local workspace migration
    localWorkspace.tsx    shared local-only workspace and preferences
    useProject.ts         load, undo/redo, crash-recovery drafts, autosave
    history.ts            undo/redo with drag-merging
    media.ts              import validation and decoding, thumbnails, downloads
    projects.ts           project factories, social templates, duplicate/rename
    presets.ts            filters, social sizes, fonts, stickers
    router.ts             tiny router
  components/             UI kit, editor chrome (top bar, media panel)
  pages/                  Landing, Dashboard (home, projects, templates, media, exports, settings)
  photo/
    PhotoEditor.tsx       layers, crop, draw, text, shapes, stickers, frames, compare, export
    render.ts             compositor + worker pool + processed-layer cache
    adjust.ts             pixel pipeline (exposure, highlights/shadows, temp/tint, sharpen, vignette…)
    photo.worker.ts       runs adjust.ts off the main thread
  video/
    VideoEditor.tsx       editor shell, inspector, project settings, shortcuts
    Timeline.tsx          multi-track timeline: drag, trim, snap, zoom, waveforms
    engine.ts             playback/compositing engine, transitions, text animation, recorder
    ExportDialog.tsx      format/resolution/aspect/fps/quality, verified export
    timeStore.ts          60fps time store outside React state
```

## How video works

- Each media clip gets its own `<video>`/`<audio>` element, so a transition can show two clips at once.
- All audio goes through a Web Audio graph, which handles per-clip volume, fades, track mute and crossfades.
- Frames are composited on a canvas. Colour adjustments use canvas CSS filters plus blend overlays.
- Export captures the canvas and the audio graph with `MediaRecorder`. The finished file is decoded once to verify it before success is shown. A failed export is reported as an error.

## Known limitations

- **Export runs in real time.** A 2-minute video takes about 2 minutes to export. The tab must stay visible, because browsers pause background rendering.
- **MP4 depends on the browser.** MP4 is offered only when the browser can encode H.264.
  - Chrome/Edge on Windows and macOS give H.264 + AAC.
  - Chrome on Linux gives H.264 + Opus, which may not play in Apple apps.
  - Firefox gives WebM only.
- **4K** works but may drop frames on slower machines.
- **Frame stepping** snaps to the project frame rate. Browsers don't expose exact source-frame seeking.
- **Safari:** older versions ignore canvas filters. The editor detects this and shows a warning.
- **FFmpeg.wasm was not used.** It needs cross-origin isolation headers (SharedArrayBuffer), which many hosts, including the Claude artifact viewer, can't provide. Native browser encoders are faster for real-time export.
- **There are no accounts or sign-in.** Anyone using this browser can access the same local workspace. Projects, media and exports are stored in this browser and do not sync or back up online.
- Existing device-local account data is moved into the shared local workspace the first time the updated app opens; saved credentials and sessions are removed.
