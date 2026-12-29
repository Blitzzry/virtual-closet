import { Injectable } from '@angular/core';
import type { CutoutRequest, CutoutResponse } from '../workers/background-removal.worker';

/** Cuts garments out of their photo in a Web Worker (free, on the device). */
@Injectable({ providedIn: 'root' })
export class BackgroundRemovalService {
  private worker: Worker | null = null;
  private pending = new Map<number, (blob: Blob | null) => void>();
  private nextId = 0;

  /** Starts downloading the model so it is ready when the photo arrives. */
  warmUp() {
    if (this.worker || typeof Worker === 'undefined') return;
    try {
      this.worker = new Worker(new URL('../workers/background-removal.worker', import.meta.url), {
        type: 'module',
      });
    } catch (err) {
      console.warn('Background removal is not available', err);
      return;
    }
    this.worker.onmessage = ({ data }: MessageEvent<CutoutResponse>) => {
      this.pending.get(data.id)?.(data.blob);
      this.pending.delete(data.id);
    };
    // The worker itself crashed: release every photo with its original.
    this.worker.onerror = (err) => {
      console.warn('Background removal worker failed', err.message);
      this.worker?.terminate();
      this.worker = null;
      for (const done of this.pending.values()) done(null);
      this.pending.clear();
    };
    this.send({
      type: 'warmup',
      wasmUrl: new URL('ort/ort-wasm-simd-threaded.asyncify.wasm', document.baseURI).href,
    });
  }

  /** Transparent cutout, or null when the original photo should be kept. */
  remove(blob: Blob): Promise<Blob | null> {
    this.warmUp();
    if (!this.worker) return Promise.resolve(null);
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.send({ type: 'remove', id, blob });
    });
  }

  private send(message: CutoutRequest) {
    this.worker?.postMessage(message);
  }
}
