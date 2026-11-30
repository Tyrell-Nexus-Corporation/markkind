// A view job has geometry only, no source acquisition, DOM, URL or broker capability.
import { isRecord } from './policy';
import { isSTLMesh, isSTLView } from './stl-policy';
import { rasterSTL } from './stl-raster';
self.onmessage = (event: MessageEvent<unknown>) => {
  const data = event.data;
  if (!isRecord(data) || !Number.isSafeInteger(data.id) || !isSTLMesh(data.mesh) || !isSTLView(data.view)) return;
  try {
    const pixels = rasterSTL(data.mesh, data.view);
    self.postMessage({ kind: 'raster', id: data.id, pixels }, { transfer: [pixels.buffer] });
  } catch (error) {
    self.postMessage({ kind: 'error', id: data.id, message: error instanceof Error ? error.message.slice(0, 120) : 'View failed' });
  }
};
