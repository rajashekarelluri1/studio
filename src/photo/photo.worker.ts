/// <reference lib="webworker" />
// Pixel-level photo adjustments run here, off the main thread.
import { processImage, type Job } from './adjust';

self.onmessage = (e: MessageEvent<Job>) => {
  try {
    const out = processImage(e.data);
    (self as unknown as Worker).postMessage({ id: e.data.id, image: out }, [out.data.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id: e.data.id, error: String(err) });
  }
};
