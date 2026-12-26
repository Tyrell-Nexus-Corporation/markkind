// The published D2 worker accepts Brotli-compressed WASM and one-file jobs.
// Use a classic bundle because opaque web previews cannot load module workers.
import type { CompileOptions, RenderOptions } from '@d2lang/d2';
import { isRecord } from './policy';

declare const D2_WORKER_SOURCE: string;
declare const D2_WASM_BROTLI: string;

// One request at a time, including startup. No worker URL or code comes from the document.
export class D2 {
  private readonly worker: Worker;
  private ready?: Promise<unknown>;
  private abort?: () => void;
  private nextId = 0;
  private closed = false;

  constructor() {
    const url = URL.createObjectURL(new Blob([D2_WORKER_SOURCE], { type: 'text/javascript;charset=utf-8' }));
    try { this.worker = new Worker(url); }
    finally { URL.revokeObjectURL(url); }
  }

  private call(type: 'init' | 'compile' | 'render', data: unknown): Promise<unknown> {
    if (this.closed || this.abort) return Promise.reject(new Error('D2 unavailable'));
    const id = this.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const fail = () => reject(new Error('D2 request failed'));
      this.abort = fail;
      this.worker.onmessageerror = this.worker.onerror = fail;
      this.worker.onmessage = ({ data: reply }: MessageEvent<unknown>) => {
        if (!isRecord(reply)) return fail();
        if (type === 'init' && reply.type === 'ready') return resolve(undefined);
        if (reply.id !== id || reply.type !== 'result') return fail();
        resolve(reply.data);
      };
      this.worker.postMessage({id, type, data});
    }).finally(() => { this.abort = undefined; });
  }

  async compile(source: string, options: CompileOptions) {
    await (this.ready ??= this.call('init', { wasm: D2_WASM_BROTLI }));
    const value = await this.call('compile', {fs: {index: source}, options});
    if (!isRecord(value) || !isRecord(value.diagram)) throw new Error('Missing D2 diagram');
    return {diagram: value.diagram};
  }

  async render(diagram: unknown, options: RenderOptions): Promise<string> {
    const svg = await this.call('render', {diagram, options});
    if (typeof svg !== 'string') throw new Error('Missing D2 image');
    return svg;
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.worker.terminate();
    this.abort?.();
  }
}
