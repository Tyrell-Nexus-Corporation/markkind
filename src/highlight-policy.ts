// Fixed presentation-only grammar inventory and message bounds. No language discovery.
import { isRecord } from './policy';
export const highlightLanguages = {
  javascript: ['js', 'jsx'], typescript: ['ts', 'tsx'], json: [], python: ['py'],
  bash: ['sh', 'shell'], css: [], xml: ['html'], yaml: ['yml'], sql: [], rust: ['rs'],
  go: ['golang'], java: [], c: ['h'], cpp: ['c++', 'cc', 'cxx', 'hpp'], diff: ['patch']
} satisfies Record<string, string[]>;
export type HighlightLanguage = keyof typeof highlightLanguages;
export type HighlightSource = { text: string; language: HighlightLanguage };
export const MAX_HIGHLIGHTS = 32;
export const MAX_HIGHLIGHT_SOURCE = 8192;
export const MAX_HIGHLIGHT_TOTAL = 65536;
export const MAX_HIGHLIGHT_HTML = 65536;
export const MAX_HIGHLIGHT_OUTPUT = 524288;
export const HIGHLIGHT_DEADLINE = 500;

export function highlightLanguage(label: string): HighlightLanguage | undefined {
  if (label.length > 32) return undefined;
  const name = label.toLowerCase();
  for (const [language, aliases] of Object.entries(highlightLanguages)) {
    if (language === name || aliases.some(alias => alias === name)) return language as HighlightLanguage;
  }
  return undefined;
}
export function isHighlightSources(value: unknown): value is HighlightSource[] {
  return Array.isArray(value) && value.length <= MAX_HIGHLIGHTS && value.every((item: unknown) =>
    isRecord(item) && typeof item.text === 'string' && item.text.length <= MAX_HIGHLIGHT_SOURCE &&
    typeof item.language === 'string' && Object.hasOwn(highlightLanguages, item.language)) &&
    value.reduce((size, item: HighlightSource) => size + item.text.length, 0) <= MAX_HIGHLIGHT_TOTAL;
}
export function isHighlightResults(value: unknown, count: number): value is (string | null)[] {
  return Array.isArray(value) && value.length === count && value.length <= MAX_HIGHLIGHTS &&
    value.every((item: unknown) => item === null || typeof item === 'string' && item.length <= MAX_HIGHLIGHT_HTML) &&
    value.reduce((size: number, item: string | null) => size + (item?.length ?? 0), 0) <= MAX_HIGHLIGHT_OUTPUT;
}
