// Bounded orthographic z-buffer. Fixed pixels and scan budget, independent of GPU support.
import { STL_WIDTH, STL_HEIGHT, MAX_STL_PIXEL_TESTS, type STLMesh, type STLView } from './stl-policy';
type Vertex = { x: number; y: number; z: number };
export function rasterSTL(mesh: STLMesh, view: STLView): Uint8Array {
  const yaw = view.yaw * Math.PI / 180, pitch = view.pitch * Math.PI / 180;
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const scale = STL_HEIGHT * 0.42 * view.zoom;
  const vertices: Vertex[] = [];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const x = mesh.positions[i] ?? 0, y = mesh.positions[i + 1] ?? 0, z = mesh.positions[i + 2] ?? 0;
    const right = cy * x - sy * y, forward = sy * x + cy * y;
    vertices.push({ x: STL_WIDTH / 2 + right * scale, y: STL_HEIGHT / 2 - (cp * z - sp * forward) * scale, z: sp * z + cp * forward });
  }
  const pixels = new Uint8Array(STL_WIDTH * STL_HEIGHT);
  const depth = new Float64Array(pixels.length); depth.fill(-Infinity);
  let work = 0;
  for (let i = 0; i < vertices.length; i += 3) {
    const a = vertices[i], b = vertices[i + 1], c = vertices[i + 2];
    if (!a || !b || !c) throw new Error('Incomplete facet');
    const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (Math.abs(area) < 1e-8) continue;
    const left = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x))), right = Math.min(STL_WIDTH - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
    const top = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y))), bottom = Math.min(STL_HEIGHT - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
    work += Math.max(0, right - left + 1) * Math.max(0, bottom - top + 1);
    if (work > MAX_STL_PIXEL_TESTS) throw new Error('Rendering work limit exceeded');
    // Camera-space facet normal is derived from vertices, not the authored normal.
    const ux = (b.x - a.x) / scale, uy = -(b.y - a.y) / scale, uz = b.z - a.z;
    const vx = (c.x - a.x) / scale, vy = -(c.y - a.y) / scale, vz = c.z - a.z;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const lighting = Math.abs((nx * 0.3 + ny * 0.5 + nz) / (Math.hypot(nx, ny, nz) * Math.hypot(0.3, 0.5, 1)));
    const shade = Math.round(90 + 150 * lighting);
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const px = x + 0.5, py = y + 0.5;
      const u = ((b.x - px) * (c.y - py) - (b.y - py) * (c.x - px)) / area;
      const v = ((c.x - px) * (a.y - py) - (c.y - py) * (a.x - px)) / area;
      const w = 1 - u - v;
      if (u < -1e-9 || v < -1e-9 || w < -1e-9) continue;
      const z = u * a.z + v * b.z + w * c.z, index = y * STL_WIDTH + x;
      if (z > (depth[index] ?? -Infinity)) { depth[index] = z; pixels[index] = shade; }
    }
  }
  return pixels;
}
