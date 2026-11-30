// Expand native paragraph/continuation blocks before the shared inline queue is resolved.
import { Lexer, type MarkedExtension, type Token, type Tokens, type TokensList } from 'marked';

type Line = { raw: string; tokens: Token[]; br?: Tokens.Br };
type Entry = { kind: 'line'; line: Line; marker: boolean } | { kind: 'block'; token: Token };
type DefinitionPart = { type: 'definitionTerm'; raw: string; tokens: Token[] } |
  { type: 'definitionDescription'; raw: string; mode: 'inline' | 'block'; tokens: Token[] };
const maxDepth = 24;

function plain(token: Token): token is Tokens.Text {
  return token.type === 'text' && token.text === token.raw && !token.escaped && !token.tokens;
}

// A full/collapsed reference may be defined in a later continuation. Its explicit
// second label distinguishes it from unrelated brackets in prose or interval notation.
function bracketSpans(tokens: Token[]): {start:number; end:number}[] {
  const stack: number[] = [], spans: {start:number; end:number}[] = [];
  const source = tokens.map(token=>token.raw).join('');
  let offset = 0;
  for (const token of tokens) {
    if (plain(token)) for (let i = 0; i < token.raw.length; i++) {
      if (token.raw[i] === '[') stack.push(offset+i);
      if (token.raw[i] === ']') {
        const start = stack.pop(), end = offset+i;
        if (start !== undefined && /^\[[^\[\]]{0,999}\]/.test(source.slice(end+1,end+1003))) spans.push({start,end});
      }
    }
    offset += token.raw.length;
  }
  const merged: {start:number; end:number}[] = [];
  for (const span of spans.sort((a,b)=>a.start-b.start)) {
    const last = merged.at(-1);
    if (last && span.start <= last.end) last.end = Math.max(last.end,span.end);
    else merged.push(span);
  }
  return merged;
}

function lines(tokens: Token[]): Line[] {
  let line: Line = {raw:'',tokens:[]}, offset = 0, spanIndex = 0;
  const result = [line], spans = bracketSpans(tokens);
  const cut = (at: number): boolean => {
    while (spans[spanIndex] && (spans[spanIndex]?.end ?? 0) < at) spanIndex++;
    const span = spans[spanIndex]; return !span || at < span.start || at > span.end;
  };
  const append = (token: Token): void => { line.raw += token.raw; line.tokens.push(token); };
  const next = (): void => { line = {raw:'',tokens:[]}; result.push(line); };
  for (const token of tokens) {
    if (plain(token)) {
      let start = 0;
      for (let i = 0; i < token.raw.length; i++) if (token.raw[i] === '\n' && cut(offset+i)) {
        const raw = token.raw.slice(start,i); if (raw) append({...token,raw,text:raw});
        next(); start = i+1;
      }
      const raw = token.raw.slice(start); if (raw) append({...token,raw,text:raw});
    } else if (token.type === 'br' && cut(offset+token.raw.indexOf('\n'))) {
      const end = token.raw.indexOf('\n')+1;
      line.br = {type:'br',raw:token.raw.slice(0,end)}; next();
      const raw = token.raw.slice(end); if (raw) append({type:'text',raw,text:raw});
    } else append(token); // Code, links, HTML and emphasis can span lines without becoming syntax.
    offset += token.raw.length;
  }
  return result;
}

function stripped(line: Line | undefined, prefix: RegExp): Line | undefined {
  if (!line) return;
  const lead = prefix.exec(line.raw)?.[0], first = line.tokens[0];
  if (!lead || !line.raw.slice(lead.length).trim() || !first || !plain(first) || !first.raw.startsWith(lead)) return;
  const raw = first.raw.slice(lead.length);
  return {...line,raw:line.raw.slice(lead.length),tokens:[...(raw ? [{...first,raw,text:raw}] : []),...line.tokens.slice(1)]};
}

function joined(rows: Line[]): string {
  return rows.map((row,i)=>row.raw+(i < rows.length-1 ? row.br?.raw ?? '\n' : '')).join('');
}

class DefinitionLexer<ParserOutput = string, RendererOutput = string> extends Lexer<ParserOutput,RendererOutput> {
  private blockDepth = 0;

  override blockTokens(src: string, tokens?: TokensList, lastParagraphClipped?: boolean): TokensList;
  override blockTokens(src: string, tokens?: Token[], lastParagraphClipped?: boolean): Token[];
  override blockTokens(src: string, tokens: Token[] = [], lastParagraphClipped = false): Token[] {
    this.blockDepth++;
    try {
      const result = super.blockTokens(src,tokens,lastParagraphClipped);
      if (this.blockDepth === 1) {
        const expanded = this.expand(result,false,0);
        result.length = 0; for (const token of expanded) result.push(token);
      }
      return result;
    } finally { this.blockDepth--; }
  }

  private preview(text: string): Token[] {
    const state = {...this.state};
    try { return this.inlineTokens(text); }
    finally { Object.assign(this.state,state); }
  }

  private paragraph(text: string): Tokens.Paragraph {
    return {type:'paragraph',raw:text,text,tokens:this.inline(text)};
  }

  private continuation(text: string, depth: number): Token[] {
    const top = this.state.top;
    try { this.state.top = true; return this.expand(super.blockTokens(text,[]),false,depth); }
    finally { this.state.top = top; }
  }

  private expand(tokens: Token[], quote: boolean, depth: number): Token[] {
    if (depth >= maxDepth) return tokens;
    const first = quote ? tokens.find(t=>t.type !== 'space') : undefined;
    const entries: Entry[] = tokens.flatMap((token): Entry[] => {
      if (token.type === 'paragraph') return lines(this.preview(token.text)).map((line,i)=>({kind:'line',line,
        marker:token === first && i === 0 && /^[ \t]*\[![a-z]+\][ \t]*$/i.test(line.raw)}));
      // Lists own all their continuations, even quotes/admonitions nested inside them.
      if ((token.type === 'blockquote' || token.type === 'admonition') && token.tokens) token.tokens = this.expand(token.tokens,token.type === 'blockquote',depth+1);
      return [{kind:'block',token}];
    });
    const row = (at: number): Line | undefined => { const e=entries[at]; return e?.kind === 'line' ? e.line : undefined; };
    const def = (at: number): Line | undefined => stripped(row(at),/^: [ \t]*/);
    const afterGap = (at: number): number => {
      let e=entries[at]; while (e?.kind === 'block' && e.token.type === 'space') e=entries[++at]; return at;
    };
    const term = (at: number): {definition:number; loose:boolean} | undefined => {
      const e=entries[at];
      if (e?.kind !== 'line' || e.marker || !e.line.raw || /^[\s:]/.test(e.line.raw)) return;
      const next=afterGap(at+1); if (def(next)) return {definition:next,loose:next !== at+1};
      return;
    };
    const out: Token[] = [], ordinary: Line[] = [];
    const flush = (): void => { if (ordinary.length) { out.push(this.paragraph(joined(ordinary))); ordinary.length=0; } };
    for (let i=0; i<entries.length;) {
      const e=entries[i];
      if (e?.kind === 'block') { flush(); out.push(e.token); i++; continue; }
      let start=term(i);
      if (!start) { if (e?.kind === 'line') ordinary.push(e.line); i++; continue; }
      flush();
      const parts: DefinitionPart[] = [];
      do {
        const title=row(i);
        if (title) parts.push({type:'definitionTerm',raw:title.raw,tokens:this.inline(title.raw)});
        i=start.definition;
        let loose=start.loose, body=def(i);
        while (body) {
          const bodyRows=[body]; i++;
          let wrap: Line | undefined;
          while ((wrap=stripped(row(i),/^(?: {2,}|\t)[ \t]*/))) { bodyRows.push(wrap); i++; }
          const extra: Token[] = [];
          let next=afterGap(i), block=entries[next];
          while (next > i && block?.kind === 'block' && block.token.type === 'code' && block.token.codeBlockStyle === 'indented') {
            extra.push(...this.continuation(block.token.text,depth+1));
            i=next+1; next=afterGap(i); block=entries[next];
          }
          const nextBody=def(next), looseNext=next > i && !!nextBody;
          // Remove container indentation within an atomic multiline inline token as well.
          const raw=joined(bodyRows).replace(/\n(?: {1,4}|\t)/g,'\n');
          const blockBody=loose || extra.length > 0 || looseNext;
          parts.push({type:'definitionDescription',raw,mode:blockBody ? 'block' : 'inline',
            tokens:blockBody ? [this.paragraph(raw),...extra] : this.inline(raw)});
          if (looseNext) { i=next; loose=true; }
          body=def(i);
        }
        start=term(i);
      } while (start);
      out.push({type:'definitionList',raw:parts.map(p=>p.raw).join('\n'),tokens:parts});
    }
    flush(); return out;
  }
}

export function definitionLists(): MarkedExtension {
  return {
    hooks: { provideLexer() {
      return this.block ? (source,options)=>new DefinitionLexer(options).lex(source) : Lexer.lexInline;
    } },
    extensions: [
      {name:'definitionList',renderer(token) { return `<dl>\n${this.parser.parse(token.tokens ?? [])}</dl>\n`; }},
      {name:'definitionTerm',renderer(token) { return `<dt>${this.parser.parseInline(token.tokens ?? [])}</dt>\n`; }},
      {name:'definitionDescription',renderer(token) {
        return `<dd>${token.mode === 'block' ? this.parser.parse(token.tokens ?? []) : this.parser.parseInline(token.tokens ?? [])}</dd>\n`;
      }}
    ]
  };
}
