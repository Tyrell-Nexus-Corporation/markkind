// Opaque-frame controls own one latest-only view worker per bounded mesh. Pixels are data, never markup.
import viewWorkerSource from './stl-worker.ts?worker';
import { isRecord } from './policy';
import { initialSTLView, STL_WIDTH, STL_HEIGHT, type STLResult } from './stl-policy';
export type STLPresentation = { theme: () => void; dispose: () => void };
export function presentSTLs(surface: HTMLElement, results: STLResult[]): STLPresentation {
  const panels: STLPresentation[] = [];
  for (const [index, result] of results.entries()) {
    const slot = surface.querySelector(`figure[data-stl="${index}"]`), source = slot?.querySelector('pre');
    if (!slot || !source) continue;
    const caption = document.createElement('figcaption');
    if (result.kind === 'error') { caption.textContent = result.message; slot.replaceChildren(caption, source); slot.classList.add('engine-unavailable'); continue; }
    const description = document.createElement('p'); description.textContent = result.description; description.dir = 'auto';
    const canvas = document.createElement('canvas'); canvas.width = STL_WIDTH; canvas.height = STL_HEIGHT; canvas.className = 'stl-image';
    canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', result.description);
    const status = document.createElement('p'); status.className = 'stl-status'; status.setAttribute('role', 'status');
    const controls = document.createElement('div'); controls.className = 'stl-controls'; controls.setAttribute('role', 'group'); controls.setAttribute('aria-label', 'STL view controls');
    const details = document.createElement('details'), summary = document.createElement('summary'); summary.textContent = 'STL source'; details.append(summary, source);
    caption.textContent = 'ASCII STL solid overview'; slot.replaceChildren(canvas, caption, description, controls, status, details);
    const context = canvas.getContext('2d');
    let view = initialSTLView(), pixels: Uint8Array | undefined, worker: Worker | undefined, url: string | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined, scheduled: ReturnType<typeof setTimeout> | undefined;
    let id = 0, disposed = false, failed = false;
    const buttons: HTMLButtonElement[] = [];
    const stop = (): void => { clearTimeout(timer); clearTimeout(scheduled); worker?.terminate(); worker = undefined; if (url) URL.revokeObjectURL(url); url = undefined; };
    const fail = (reason: string): void => { stop(); failed = true; canvas.hidden = true; details.open = true; status.textContent = `STL: ${reason}. Source retained. Reset or change the view to retry.`; };
    const theme = (): void => {
      if (!pixels || !context || disposed) return;
      const dark = document.documentElement.dataset.theme === 'dark';
      const paper = dark ? [32,37,43] : [246,248,250], color = dark ? [129,191,232] : [48,116,164];
      const image = context.createImageData(STL_WIDTH, STL_HEIGHT);
      for (let p = 0; p < pixels.length; p++) {
        const shade = pixels[p] ?? 0, factor = 0.45 + shade / 255 * 0.55;
        for (let channel = 0; channel < 3; channel++) image.data[p * 4 + channel] = shade ? Math.round((color[channel] ?? 0) * factor) : paper[channel] ?? 0;
        image.data[p * 4 + 3] = 255;
      }
      context.putImageData(image, 0, 0); canvas.dataset.stlTheme = dark ? 'dark' : 'light';
    };
    const draw = (): void => {
      stop(); const job = ++id;
      status.textContent = 'Drawing STL view…';
      // Coalesce repeat keys. Replacing a view terminates its actual CPU work, not just its reply.
      scheduled = setTimeout(() => {
        if (disposed) return;
        if (!context) { fail('Canvas unavailable'); return; }
        try {
          url = URL.createObjectURL(new Blob([viewWorkerSource], { type: 'text/javascript' }));
          worker = new Worker(url); const active = worker;
          timer = setTimeout(() => { if (worker === active) fail('View deadline exceeded; worker terminated'); }, 1000);
          active.onerror = () => { if (!disposed && worker === active) fail('View worker failed'); };
          active.onmessage = (event: MessageEvent<unknown>) => {
            const data = event.data;
            if (disposed || worker !== active || id !== job || !isRecord(data) || data.id !== job) return;
            if (Object.keys(data).length !== 3) { fail('Invalid view worker output'); return; }
            if (data.kind === 'error' && typeof data.message === 'string' && data.message.length <= 120) { fail(data.message); return; }
            if (data.kind !== 'raster' || !(data.pixels instanceof Uint8Array) || data.pixels.length !== STL_WIDTH * STL_HEIGHT ||
                data.pixels.byteOffset !== 0 || !(data.pixels.buffer instanceof ArrayBuffer) || data.pixels.buffer.byteLength !== STL_WIDTH * STL_HEIGHT) { fail('Invalid view worker output'); return; }
            pixels = data.pixels; stop(); theme(); canvas.hidden = false;
            if (failed) { details.open = false; failed = false; }
            status.textContent = `Rotation ${view.yaw}°, elevation ${view.pitch}°, zoom ${Math.round(view.zoom * 100)}%.`;
            canvas.setAttribute('aria-label', result.description + ' ' + status.textContent);
          };
          active.postMessage({ id: job, mesh: result, view });
        } catch { fail('View worker unavailable'); }
      }, 40);
    };
    const actions = [
      ['Rotate left', '← Left', () => { view.yaw = (view.yaw + 345) % 360; }],
      ['Rotate right', 'Right →', () => { view.yaw = (view.yaw + 15) % 360; }],
      ['Rotate up', '↑ Up', () => { view.pitch = Math.min(90, view.pitch + 15); }],
      ['Rotate down', '↓ Down', () => { view.pitch = Math.max(-90, view.pitch - 15); }],
      ['Zoom in', '+ Zoom', () => { view.zoom = Math.min(2, view.zoom + 0.25); }],
      ['Zoom out', '− Zoom', () => { view.zoom = Math.max(0.5, view.zoom - 0.25); }],
      ['Reset view', 'Reset view', () => { view = initialSTLView(); }]
    ] as const;
    for (const [label, text, change] of actions) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = text; button.setAttribute('aria-label', label);
      button.addEventListener('click', () => { if (disposed) return; change(); draw(); }); controls.append(button); buttons.push(button);
    }
    panels.push({ theme, dispose: () => { disposed = true; stop(); pixels = undefined; for (const button of buttons) button.disabled = true; } });
    draw();
  }
  return { theme: () => { for (const panel of panels) panel.theme(); }, dispose: () => { for (const panel of panels) panel.dispose(); } };
}
