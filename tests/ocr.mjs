// Read painted text from a capture. Tesseract can misread a clear label at one
// enlargement and read it correctly at others, so a failed match is retried at
// fixed sizes. The expected pattern never changes and the pixels are the same.
import { execFileSync as exec } from 'node:child_process';
export const ocrScales = [200, 300, 250];
export function ocr(path, crop, { psm = 6, filters = [], scale = ocrScales[0], tsv = false } = {}) {
  const png = exec('magick', [path, '-crop', crop, '+repage', ...filters, '-resize', scale + '%', 'png:-'], { maxBuffer: 32000000 });
  return exec('tesseract', ['stdin', 'stdout', '--psm', String(psm), ...(tsv ? ['tsv'] : [])], { input: png, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] });
}
// `read` returns a value for one scale and `accept` judges it. Every reading is
// kept, so a report shows which labels needed another size.
export function firstReading(read, accept) {
  const readings = [];
  for (const scale of ocrScales) {
    const seen = read(scale); readings.push({ scale, seen });
    if (accept(seen)) return { pass: true, scale, seen, readings };
  }
  return { pass: false, scale: ocrScales[0], seen: readings[0].seen, readings };
}
