declare module '*?worker' { const source: string; export default source; }
declare module '*.css' { const css: string; export default css; }
declare module '*.html' { const html: string; export default html; }
interface Window {
  markkindPreview?: (rule: string | null, finished: (unavailable: boolean) => void) => void;
  markkindFallback?: { ticket: string; url: string; rule: string | null };
}
