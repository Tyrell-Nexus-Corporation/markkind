// The only presentation data accepted across the renderer port: a mode and three RGB colors.
export type Mode = 'light' | 'dark';
export type Palette = { paper: string; ink: string; accent: string };
export type Theme = { mode: Mode; palette: Palette };
export const defaults: Record<Mode, Palette> = {
  light: { paper: '#fcfbf8', ink: '#252624', accent: '#225b86' },
  dark: { paper: '#202123', ink: '#e7e6e3', accent: '#96c6ec' }
};
export function isMode(value: unknown): value is Mode { return value === 'light' || value === 'dark'; }
export function isColor(value: unknown): value is string { return typeof value === 'string' && value.length === 7 && /^#[0-9a-f]{6}$/i.test(value); }
export function isPalette(value: unknown): value is Palette {
  return !!value && typeof value === 'object' && 'paper' in value && isColor(value.paper) && 'ink' in value && isColor(value.ink) && 'accent' in value && isColor(value.accent);
}
function channels(hex: string): [number, number, number] {
  const rgb = parseInt(hex.slice(1), 16);
  return [rgb >> 16, (rgb >> 8) & 255, rgb & 255];
}
function luminance(hex: string): number {
  const [r,g,b] = channels(hex);
  const linear = (n: number) => n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}
export function contrast(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x,y) + 0.05) / (Math.min(x,y) + 0.05);
}
function mix(a: string, b: string, weight: number): string {
  const [r,g,blue] = channels(b);
  const blend = (x: number, y: number) => Math.round(x + (y-x)*weight).toString(16).padStart(2,'0');
  const [x,y,z] = channels(a);
  return `#${blend(x,r)}${blend(y,g)}${blend(z,blue)}`;
}
export function colors({ paper, ink, accent }: Palette) {
  // Keep chosen hues when possible. Move toward the more legible pole only as far as necessary.
  const pole = contrast(paper,'#ffffff') > contrast(paper,'#000000') ? '#ffffff' : '#000000';
  const wash = mix(paper, pole, 0.055);
  const panel = contrast(wash,pole) >= 4.5 ? wash : paper;
  function legible(color: string, minimum = 4.5): string {
    for (let step = 0; step < 20; step++) {
      const candidate = mix(color, pole, step / 20);
      if (contrast(paper,candidate) >= minimum && contrast(panel,candidate) >= minimum) return candidate;
    }
    return pole;
  }
  return { paper, ink: legible(ink), accent: legible(accent), wash: panel, muted: legible(mix(paper,ink,0.7)), line: mix(paper,pole,0.24), edge: legible(mix(paper,pole,0.4),3),
    'syntax-keyword': legible('#8957c0'), 'syntax-string': legible('#287a40'), 'syntax-number': legible('#a45212'),
    'syntax-comment': legible(mix(paper,ink,0.7)), 'syntax-name': legible('#166fa0'), 'syntax-meta': legible('#b03d60') };
}
export function applyTheme(root: HTMLElement, theme: Theme) {
  const tokens = colors(theme.palette);
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(`--${name}`, value);
  root.style.colorScheme = theme.mode;
  root.style.setProperty('--diagram-paper', defaults[theme.mode].paper);
  root.dataset.theme = theme.mode;
  return tokens;
}
