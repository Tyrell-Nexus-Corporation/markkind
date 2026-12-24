// One parser pipeline with explicit syntax profiles and inert engine placeholders.
import { Marked, Tokenizer, type Token, type Tokens, type TokenizerAndRendererExtension } from 'marked';
import { decodeHTMLStrict } from 'entities/decode';
import { MAX_BYTES, type Profile } from './policy';
import { MAX_D2, MAX_D2_SOURCE, MAX_MERMAID, MAX_MERMAID_SOURCE } from './diagram-policy';
import { MAX_GEOJSON, MAX_GEOJSON_SOURCE, MAX_GEOJSON_INPUT } from './geojson-policy';
import { MAX_STL, MAX_STL_SOURCE, MAX_STL_INPUT } from './stl-policy';
import { footnotes } from './footnotes';
import { alerts } from './alerts';
import { admonitions } from './admonitions';
import { definitionLists } from './definition-lists';
import { frontMatter } from './front-matter';

export type MathSource = { source: string; display: boolean };
export type ParsedDocument = { html: string; refs: string[]; math: MathSource[]; mermaid: string[]; d2: string[]; geojson: string[]; topojson: string[]; stl: string[] };
export const MAX_MATH = 128;
export const MAX_MATH_SOURCE = 8192;
export const escapeHTML = (text: string): string => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
// Match ordinary fenced-code formatting, including empty blocks and retained blank lines.
const codeHTML = (text: string): string => escapeHTML(text ? text.replace(/\n$/, '') + '\n' : '');

const characterReference = /&(?:[A-Za-z][A-Za-z0-9]{0,31}|#\d{1,7}|#[xX][\da-fA-F]{1,6});/g;
const destinationParts = new RegExp('\\\\([!-/:-@\\[-`{-~])|' + characterReference.source, 'g');
function decodedReference(spelling: string): string {
  if (!spelling.startsWith('&#')) return decodeHTMLStrict(spelling);
  const hex = spelling[2]?.toLowerCase() === 'x';
  const code = Number.parseInt(spelling.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
  return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? '\uFFFD' : String.fromCodePoint(code);
}

// Decode only a destination Marked has accepted, before it loses the distinction
// between \&name; and &name;. Reference definitions take this path exactly once.
function destination<T extends Tokens.Link | Tokens.Image | Tokens.Def>(token: T | undefined, rule: RegExp): T | undefined {
  if (!token?.href.includes('&')) return token;
  const field = rule.exec(token.raw)?.[2]?.trim();
  if (field === undefined) throw new Error('Cannot read Markdown destination');
  const raw = field.startsWith('<') ? field.slice(1, -1) : field;
  token.href = raw.replace(destinationParts, (match: string, escaped?: string) => escaped ?? decodedReference(match));
  return token;
}

// These characters are data in Markdown destinations. A raw backslash, for example,
// would be reinterpreted as a path separator by the browser. Keep existing % escapes.
function uriReference(href: string): string {
  const ipv6 = /^(?:[a-z][a-z\d+.-]*:)?\/\/\[[\da-f:.]+\](?=[:/?#]|$)/i.exec(href)?.[0] ?? '';
  return ipv6 + href.slice(ipv6.length).replace(/[\u0000-\u0020"<>[\\\]^`{|}\u007f]/g, c => encodeURIComponent(c));
}

// An image description is plain text. Walking just its label cannot collect nested
// images, link intents or engine jobs. Code spans and backslash escapes stay literal.
function imageDescription(tokens: Token[]): string {
  return tokens.map(token => {
    if (token.type === 'link' && token.autolink) return token.text;
    if ('tokens' in token && token.tokens) return imageDescription(token.tokens);
    if (token.type === 'text' && !token.escaped) {
      // A Markdown line break is a space in alt text; a literal &#10; is still a newline.
      const label = token.raw.replace(/[ \t\n]+/g, ws => ws.includes('\n') ? ' ' : ws);
      return label.replace(characterReference, decodedReference);
    }
    if (token.type === 'br') return ' ';
    return 'text' in token && typeof token.text === 'string' ? token.text : token.raw;
  }).join('');
}

// 0.29-gfm collapses directly nested strong spans, but not across an em or link.
function strongContents(tokens: Token[]): Token[] {
  return tokens.flatMap(token => token.type === 'strong' && token.tokens ? strongContents(token.tokens) : [token]);
}

export function parseDocument(text: string, profile: Profile): ParsedDocument {
  if (text.length > MAX_BYTES) throw new Error('Document exceeds 1 MiB characters');
  const refs: string[] = [];
  const math: MathSource[] = [];
  const mermaid: string[] = [];
  const d2: string[] = [];
  const geojson: string[] = [];
  const topojson: string[] = [];
  let geojsonInput = 0;
  const stl: string[] = [];
  let stlInput = 0;
  function expression(source: string, display: boolean): string {
    const tag = display ? 'div' : 'span';
    const fallback = `<code>${escapeHTML(source)}</code>`;
    if (math.length >= MAX_MATH || source.length > MAX_MATH_SOURCE) return `<${tag} class="math-error">Math limit exceeded. ${fallback}</${tag}>`;
    const index = math.push({ source, display }) - 1;
    return `<${tag} class="math${display ? ' math-display' : ''}" data-math="${index}">${fallback}</${tag}>`;
  }
  const githubStyle = profile === 'github' || profile === 'technical';
  const parser = new Marked({ gfm: githubStyle, async: false, tokenizer: {
    link(src) { return destination(Tokenizer.prototype.link.call(this, src), this.rules.inline.link); },
    def(src) { return destination(Tokenizer.prototype.def.call(this, src), this.rules.block.def); }
  }, renderer: {
    html({ text, block }) { return block ? '<pre>' + escapeHTML(text.replace(/\n$/, '')) + '</pre>' : escapeHTML(text); },
    image({ href, text, tokens }) {
      if (tokens) text = imageDescription(tokens);
      href = uriReference(href);
      if (refs.length >= 128 || href.length > 4096) return `<span class="resource-note">Image reference limit exceeded: ${escapeHTML(text)}</span>`;
      const index = refs.push(href) - 1;
      return `<span class="blocked-image"><img data-resource="${index}" alt="${escapeHTML(text)}"><span class="resource-note">Image blocked: ${escapeHTML(text || href)}. Review its exact URL in Resources.</span></span>`;
    },
    link({ href, tokens, autolink, text }) {
      return `<a data-link="${escapeHTML(uriReference(href))}">${autolink ? escapeHTML(text) : this.parser.parseInline(tokens)}</a>`;
    },
    strong({ tokens }) {
      if (!githubStyle || !tokens.some(token => token.type === 'strong')) return false;
      return `<strong>${this.parser.parseInline(strongContents(tokens))}</strong>`;
    },
    checkbox({ checked }) { return `<span role="checkbox" aria-checked="${checked}" aria-disabled="true">${checked ? '☑' : '☐'}</span> `; },
    tablecell({ align, header, tokens }) {
      if (!align) return false;
      // Marked supplies a fixed alignment from the delimiter row; no document CSS survives.
      const tag = header ? 'th' : 'td';
      return `<${tag} class="table-${align}">${this.parser.parseInline(tokens)}</${tag}>\n`;
    },
    code(token) {
      const language = token.lang?.trim().split(/\s+/)[0];
      if (githubStyle && language === 'stl') {
        const fallback = `<pre><code class="language-stl">${codeHTML(token.text)}</code></pre>`;
        if (stl.length >= MAX_STL || token.text.length > MAX_STL_SOURCE || stlInput + token.text.length > MAX_STL_INPUT) return `<figure class="engine-unavailable"><figcaption>STL input limit exceeded. Source retained.</figcaption>${fallback}</figure>\n`;
        stlInput += token.text.length;
        const index = stl.push(token.text) - 1;
        return `<figure class="stl" data-stl="${index}"><figcaption>STL source</figcaption>${fallback}</figure>\n`;
      }
      if (githubStyle && (language === 'geojson' || language === 'topojson')) {
        const name = language === 'geojson' ? 'GeoJSON' : 'TopoJSON';
        const sources = language === 'geojson' ? geojson : topojson;
        const fallback = `<pre><code class="language-${language}">${codeHTML(token.text)}</code></pre>`;
        if (geojson.length + topojson.length >= MAX_GEOJSON || token.text.length > MAX_GEOJSON_SOURCE || geojsonInput + token.text.length > MAX_GEOJSON_INPUT) return `<figure class="engine-unavailable"><figcaption>${name} input limit exceeded. Source retained.</figcaption>${fallback}</figure>\n`;
        geojsonInput += token.text.length;
        const index = sources.push(token.text) - 1;
        return `<figure class="geojson" data-${language}="${index}"><figcaption>${name} source</figcaption>${fallback}</figure>\n`;
      }
      if (githubStyle && language === 'math') return expression(token.text, true) + '\n';
      if ((githubStyle && language === 'mermaid') || (profile === 'technical' && language === 'd2')) {
        const [name, sources, count, limit] = language === 'd2'
          ? ['D2', d2, MAX_D2, MAX_D2_SOURCE] as const
          : ['Mermaid', mermaid, MAX_MERMAID, MAX_MERMAID_SOURCE] as const;
        const fallback = `<pre><code class="language-${language}">${codeHTML(token.text)}</code></pre>`;
        if (sources.length >= count || token.text.length > limit) return `<figure class="engine-unavailable"><figcaption>${name} limit exceeded. Source retained.</figcaption>${fallback}</figure>\n`;
        const index = sources.push(token.text) - 1;
        return `<figure class="${language}" data-${language}="${index}"><figcaption>${name} source</figcaption>${fallback}</figure>\n`;
      }
      return false;
    }
  }});
  if (githubStyle) {
    const extensions: TokenizerAndRendererExtension[] = [
      {
        name: 'mathBlock', level: 'block',
        start(src) { const match = /\n {0,3}\$\$/.exec(src); return match ? match.index + 1 : undefined; },
        tokenizer(src) {
          const match = /^ {0,3}\$\$(?:[ \t]*\n([\s\S]*?)\n[ \t]*\$\$[ \t]*(?:\n|$)|([^\n]+?)\$\$[ \t]*(?:\n|$))/.exec(src);
          if (match) return { type: 'mathBlock', raw: match[0], text: match[1] ?? match[2] ?? '' };
          return undefined;
        },
        renderer(token) { return typeof token.text === 'string' ? expression(token.text, true) + '\n' : ''; }
      },
      {
        name: 'mathInline', level: 'inline',
        start: src => src.indexOf('$'),
        tokenizer(src) {
          const codeMath = /^\$`([^\n]*?)`\$/.exec(src);
          if (codeMath) return { type: 'mathInline', raw: codeMath[0], text: codeMath[1] };
          if (!/^\$(?![\s$])/.test(src)) return undefined;
          for (let i = 1; i < src.length && src[i] !== '\n'; i++) {
            if (src[i] === '\\') { i++; continue; }
            if (src[i] !== '$') continue;
            if (/\s/.test(src[i - 1] ?? '') || /[\d$]/.test(src[i + 1] ?? '') || src[i - 1] === '$') return undefined;
            return { type: 'mathInline', raw: src.slice(0, i + 1), text: src.slice(1, i) };
          }
          return undefined;
        },
        renderer(token) { return typeof token.text === 'string' ? expression(token.text, false) : ''; }
      }
    ];
    parser.use({ extensions });
    if (profile === 'technical') parser.use(definitionLists());
    if (profile === 'technical' && text.includes(':::')) {
      // Look ahead with the same code and math rules, without consuming real footnote definitions twice.
      parser.use(admonitions(new Marked({ gfm:true, extensions })));
    }
    if (text.includes('[!')) parser.use(alerts());
    if (text.includes('[^')) parser.use(footnotes());
  }
  if (profile === 'technical') parser.use(frontMatter(escapeHTML));

  // The acquired source keeps its BOM for raw view; it is not a Markdown character.
  const html = parser.parse(text.replace(/^\uFEFF/, ''), { async: false });
  if (html.length > 8 * MAX_BYTES) throw new Error('Parsed document exceeds output limit');
  return { html, refs, math, mermaid, d2, geojson, topojson, stl };
}
