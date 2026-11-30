// GitHub-style single-line notes. Definitions and reference numbers belong to one parse.
import type { MarkedExtension, Token } from 'marked';

type Note = { tokens: Token[]; number: number; calls: number };

export function footnotes(): MarkedExtension {
  const definitions = new Map<string, Note>();
  const numbered: Note[] = [];
  let calls = 0, inNotes = false;
  return {
    extensions: [
      {
        name: 'footnoteDefinition', level: 'block',
        tokenizer(src) {
          const match = /^ {0,3}\[\^([\w-]{1,64})\]:[ \t]+([^\n]+)(?:\n|$)/.exec(src);
          const label = match?.[1]?.toLowerCase(), body = match?.[2]?.trim();
          if (!match || !label || !body) return;
          // Don't consume just the first line of an indented, multiline definition.
          if (/^(?:[ \t]*\n)*(?: {4}|\t)/.test(src.slice(match[0].length))) return;
          if (!definitions.has(label)) definitions.set(label, { tokens: this.lexer.inline(body), number: 0, calls: 0 });
          return { type: 'footnoteDefinition', raw: match[0] };
        },
        renderer: () => ''
      },
      {
        name: 'footnoteCall', level: 'inline',
        tokenizer(src) {
          if (this.lexer.state.inLink || this.lexer.state.inRawBlock) return;
          // Leave explicit link destinations and reference-link labels to Marked.
          const match = /^\[\^([\w-]{1,64})\](?!\(|\[(?!\^))/.exec(src);
          if (match?.[1] && definitions.has(match[1].toLowerCase())) return { type: 'footnoteCall', raw: match[0] };
          return;
        },
        renderer({ raw }) {
          const note = definitions.get(raw.slice(2, -1).toLowerCase());
          if (!note || inNotes || calls >= 128) return raw;
          calls++;
          const n = note.number ||= numbered.push(note);
          return `<sup><a data-footnote="${n}:${++note.calls}" data-link="#fn:${n}" aria-label="Footnote ${n}">${n}</a></sup>`;
        }
      },
      {
        name: 'footnoteList',
        renderer() {
          if (!numbered.length) return '';
          inNotes = true;
          const items = numbered.map(({ tokens, number: n, calls }) => {
            const body = this.parser.parseInline(tokens);
            const back = Array.from({ length: calls }, (_, i) => {
              const suffix = i ? `-${i + 1}` : '';
              return `<a data-link="#fn:${n}:${i + 1}" aria-label="Back to reference ${n}${suffix}">↩${i ? `<sup>${i + 1}</sup>` : ''}</a>`;
            });
            return `<li data-footnote="${n}"><p>${body} ${back.join(' ')}</p></li>`;
          });
          return `<section class="footnotes" aria-label="Footnotes"><ol>${items.join('\n')}</ol></section>\n`;
        }
      }
    ],
    hooks: {
      processAllTokens(tokens) {
        if (definitions.size) tokens.push({ type: 'footnoteList', raw: '' });
        return tokens;
      }
    }
  };
}
