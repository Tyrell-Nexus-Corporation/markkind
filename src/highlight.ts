// Worker-only string highlighting. These imports are the entire bundled grammar set.
import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import json from 'highlight.js/lib/languages/json';
import python from 'highlight.js/lib/languages/python';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import sql from 'highlight.js/lib/languages/sql';
import rust from 'highlight.js/lib/languages/rust';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import diff from 'highlight.js/lib/languages/diff';
import { isHighlightSources, MAX_HIGHLIGHT_HTML, MAX_HIGHLIGHT_OUTPUT, type HighlightLanguage, type HighlightSource } from './highlight-policy';

const grammars = { javascript, typescript, json, python, bash, css, xml, yaml, sql, rust, go, java, c, cpp, diff } satisfies Record<HighlightLanguage, typeof javascript>;
const highlighter = hljs.newInstance();
for (const [name, grammar] of Object.entries(grammars)) highlighter.registerLanguage(name, grammar);
// Embedded grammars may request autodetection. An empty subset leaves those portions plain.
highlighter.configure({ languages: [] });

export function renderHighlights(sources: HighlightSource[]): (string | null)[] {
  if (!isHighlightSources(sources)) throw new Error('Highlight input limit');
  let remaining = MAX_HIGHLIGHT_OUTPUT;
  return sources.map(({ text, language }) => {
    try {
      const result = highlighter.highlight(text, { language, ignoreIllegals: false });
      if (result.illegal || result.errorRaised || result.value.length > MAX_HIGHLIGHT_HTML || result.value.length > remaining) return null;
      remaining -= result.value.length;
      return result.value;
    } catch { return null; }
  });
}
