// GitHub alerts decorate a top-level quote; its body still uses the normal Markdown renderers.
import type { MarkedExtension, Token } from 'marked';

const labels = new Map(['Note', 'Tip', 'Important', 'Warning', 'Caution'].map(label => [label.toLowerCase(), label]));

export function alerts(): MarkedExtension {
  const roots = new WeakSet<Token>();
  return {
    hooks: {
      processAllTokens(tokens) {
        for (const token of tokens) if (token.type === 'blockquote') roots.add(token);
        return tokens;
      }
    },
    renderer: {
      blockquote(quote) {
        const start = quote.tokens.findIndex(t => t.type !== 'space');
        const paragraph = quote.tokens[start];
        if (paragraph?.type !== 'paragraph' || !paragraph.tokens) return false;
        const first = paragraph.tokens[0];
        if (first?.type !== 'text') return false;
        const marker = /^[ \t]*\[!([a-z]+)\][ \t]*(?:\n|$)/i.exec(first.raw);
        if (!marker?.[1]) return false;
        const label = roots.has(quote) && labels.get(marker[1].toLowerCase());

        const inline = paragraph.tokens.slice(1);
        // Marked can put the break after the marker in its own token. An adjacent
        // inline element on the same line is ordinary quote text, not an alert body.
        const softBreak = marker[0].endsWith('\n');
        if (!softBreak && inline.length) {
          if (inline[0]?.type !== 'br') return false;
          inline.shift();
        }
        const rest = first.raw.slice(marker[0].length);
        if (rest) inline.unshift({ ...first, raw: rest, text: first.text.slice(marker[0].length) });
        const blocks = quote.tokens.slice(start + 1);
        if (!label) {
          // A nested or unknown marker stays literal, but the pinned GitHub view
          // puts its body on the next line. Leave explicit breaks and other prose alone.
          if (!softBreak || !inline.length) return false;
          const line = marker[0].slice(0,-1);
          inline.unshift({ type: 'text', raw: line, text: line }, { type: 'br', raw: '\n' });
          blocks.unshift({ ...paragraph, tokens: inline });
          return `<blockquote>\n${this.parser.parse(blocks)}</blockquote>\n`;
        }
        if (inline.length) blocks.unshift({ ...paragraph, tokens: inline });
        const body = this.parser.parse(blocks);
        if (!body.trim()) return false;
        return `<div class="markdown-alert markdown-alert-${label.toLowerCase()}"><p class="markdown-alert-title">${label}</p>\n${body}</div>\n`;
      }
    }
  };
}
