// Pair colon fences in one Markdown container. Leave unmatched lines to Marked unchanged.
import { Lexer, type Marked, type MarkedExtension, type Token } from 'marked';

const labels = new Map(['Note','Tip','Important','Warning','Caution'].map(label => [label.toLowerCase(), label]));
type Pair = { start: number; body: number; close: number; end: number; label: string };
const lineBlocks = new Set(['paragraph','text','heading','list','blockquote','table']);
const maxDepth = 24;

function pairs(source: string, base: Marked): Pair[] {
  if (!/^:::[a-z]/m.test(source)) return [];
  const openings: Pair[] = [], stack: Pair[] = [];
  let offset = 0;
  // Inspect native tokens, not a rewritten document. A colon line in a code fence,
  // HTML block or multiline code span cannot open or close an admonition.
  for (const block of base.lexer(source)) {
    const {raw} = block;
    if (!source.startsWith(raw,offset)) return []; // Never slice at an offset the lexer did not preserve.
    if (lineBlocks.has(block.type) && raw.includes(':::')) {
      // A list or quote may own a following flush-left line as lazy continuation.
      // Inspect its original indentation; its de-indented children get their own index.
      const inline = block.type === 'paragraph' && block.tokens ? block.tokens : Lexer.lexInline(raw, {gfm:true});
      let i = 0, inlineEnd = inline[0]?.raw.length ?? 0;
      for (const m of raw.matchAll(/^:::([A-Za-z][\w-]*)?[ \t]*(?:\n|$)/gm)) {
        while (i < inline.length && inlineEnd <= m.index) inlineEnd += inline[++i]?.raw.length ?? 0;
        if (inline[i] && inline[i]?.type !== 'text') continue;
        const start = offset + m.index, end = start + m[0].length;
        if (m[1]) {
          const pair = {start, body:end, close:-1, end:-1, label:labels.get(m[1]) ?? ''};
          stack.push(pair);
          if (pair.label) openings.push(pair);
        } else {
          const open = stack.pop();
          if (open) { open.close = start; open.end = end; }
        }
      }
    }
    offset += raw.length;
  }
  return openings.filter(p => p.end !== -1);
}

export function admonitions(base: Marked): MarkedExtension {
  const runs = new WeakMap<Token[], {length:number; pairs:Pair[]; next:number}>();
  let depth = 0, nextStart: number | undefined;
  return { extensions:[{
    name:'admonition', level:'block',
    // Marked asks for a paragraph cut with the first character already removed.
    start() { return nextStart; },
    tokenizer(src, tokens) {
      nextStart = undefined;
      if (depth >= maxDepth) return;
      let run = runs.get(tokens);
      if (!run) {
        run = {length:src.length, pairs:pairs(src,base), next:0};
        runs.set(tokens,run);
      }
      const at = run.length - src.length;
      let pair = run.pairs[run.next];
      while (pair && pair.start < at) pair = run.pairs[++run.next];
      if (!pair) return;
      if (pair.start > at) { nextStart = pair.start - at - 1; return; }
      const top = this.lexer.state.top;
      try {
        depth++;
        this.lexer.state.top = true;
        const body = this.lexer.blockTokens(src.slice(pair.body-at, pair.close-at));
        return {type:'admonition', raw:src.slice(0,pair.end-at), text:pair.label, tokens:body};
      } finally { depth--; this.lexer.state.top = top; }
    },
    renderer(token) {
      return `<section class="admonition" aria-label="${token.text}"><p><strong>${token.text}</strong></p>\n${this.parser.parse(token.tokens ?? [])}</section>\n`;
    }
  }] };
}
