// Validate document-start YAML in the worker. Never convert metadata into settings or JS objects.
import { Composer, Lexer, Parser, isMap, isScalar, type CST } from 'yaml';
import type { MarkedExtension } from 'marked';

export const FRONT_MATTER_LIMITS = { bytes:16384, depth:12, items:256, collection:128, scalar:4096, tokens:2048 };
type Check = {kind:'valid'} | {kind:'invalid'; reason:string};
const invalid = (reason: string): Check => ({kind:'invalid',reason});

function validate(source: string): Check {
  if (new TextEncoder().encode(source).length > FRONT_MATTER_LIMITS.bytes) return invalid('YAML exceeds 16 KiB');
  try {
    // Stop deep input before recursive composition, using the library's tokenization rather than guessing YAML indentation.
    const parser = new Parser(), roots: CST.Token[] = [];
    for (const lexeme of new Lexer().lex(source)) {
      for (const token of parser.next(lexeme)) roots.push(token);
      if (parser.stack.length > FRONT_MATTER_LIMITS.depth+2) return invalid('YAML nesting exceeds 12 levels');
    }
    for (const token of parser.end()) roots.push(token);
    const pending = roots.map(token => ({token,depth:0}));
    let count = 0, items = 0;
    while (pending.length) {
      const entry = pending.pop();
      if (!entry) break;
      const {token,depth} = entry;
      if (++count > FRONT_MATTER_LIMITS.tokens) return invalid('YAML token limit exceeded');
      switch (token.type) {
        case 'alias': case 'anchor': return invalid('YAML anchors and aliases are not supported');
        case 'tag': case 'directive': case 'directive-line': case 'doc-start': case 'doc-end':
          return invalid('YAML tags and directives are not supported');
        case 'error': return invalid('Malformed YAML');
        case 'document':
          for (const t of [...token.start,...(token.end ?? []),...(token.value ? [token.value] : [])]) pending.push({token:t,depth});
          break;
        case 'block-map': case 'block-seq': case 'flow-collection': {
          if (depth >= FRONT_MATTER_LIMITS.depth) return invalid('YAML nesting exceeds 12 levels');
          const flowSequence = token.type === 'flow-collection' && token.start.type === 'flow-seq-start';
          let collectionItems = 0;
          for (const item of token.items) {
            const explicitKey = item.start.some(t => t.type === 'explicit-key-ind');
            // CST items can be trailing trivia; flow-sequence pairs add an implicit singleton map.
            if (item.key !== undefined || item.value || item.sep || explicitKey || item.start.some(t => t.type === 'seq-item-ind')) {
              ++collectionItems; ++items;
            }
            const implicitMap = flowSequence && (item.sep !== undefined || explicitKey);
            if (implicitMap) {
              ++items;
              if (depth+1 >= FRONT_MATTER_LIMITS.depth) return invalid('YAML nesting exceeds 12 levels');
            }
            if (collectionItems > FRONT_MATTER_LIMITS.collection || items > FRONT_MATTER_LIMITS.items) return invalid('YAML collection limit exceeded');
            if (item.key && ['block-map','block-seq','flow-collection'].includes(item.key.type)) return invalid('Malformed or unsupported YAML');
            for (const t of [...item.start,...(item.sep ?? []),...(item.key ? [item.key] : []),...(item.value ? [item.value] : [])]) pending.push({token:t,depth:depth+1+(implicitMap ? 1 : 0)});
          }
          if (token.type === 'flow-collection') for (const t of [token.start,...token.end]) pending.push({token:t,depth});
          break;
        }
        case 'block-scalar':
          for (const t of token.props) pending.push({token:t,depth});
          if (token.source.length > FRONT_MATTER_LIMITS.scalar) return invalid('YAML scalar exceeds 4096 characters');
          break;
        case 'scalar': case 'single-quoted-scalar': case 'double-quoted-scalar':
          if (token.source.length > FRONT_MATTER_LIMITS.scalar) return invalid('YAML scalar exceeds 4096 characters');
          for (const t of token.end ?? []) pending.push({token:t,depth});
          break;
      }
    }
    const docs = [...new Composer({version:'1.2',schema:'core',customTags:[],resolveKnownTags:false,merge:false,
      stringKeys:false,intAsBigInt:true,strict:true,prettyErrors:false,logLevel:'silent',
      // Core scalar identity, including NaN; BigInt keeps distinct large integer keys distinct.
      uniqueKeys:(a,b) => isScalar(a) && isScalar(b) && (a.value === b.value || Object.is(a.value,b.value))}).compose(roots,true,source.length)];
    const doc = docs[0];
    if (docs.length !== 1 || !doc || doc.errors.length || doc.warnings.length) return invalid('Malformed or unsupported YAML');
    if (doc.contents !== null && !isMap(doc.contents)) return invalid('YAML metadata must be a mapping');
    // No toJS(), alias resolution, includes, environment substitution, or engine/resource discovery.
    return {kind:'valid'};
  } catch { return invalid('Malformed or unsupported YAML'); }
}

export function frontMatter(escape: (text: string) => string): MarkedExtension {
  let first = true;
  return {extensions:[{
    name:'frontMatter',level:'block',
    tokenizer(source) {
      // Registered last so this sees the first top-level block before any container can recurse.
      if (!first) return;
      first = false;
      const opening = /^---[ \t]*\n/.exec(source);
      if (!opening) return;
      const rest = source.slice(opening[0].length);
      if (/^[ \t\n]*$/.test(rest)) return; // A lone thematic break is still Markdown.
      const closing = /(?<=^|\n)---[ \t]*(?:\n|$)/.exec(rest);
      const raw = closing ? source.slice(0,opening[0].length+closing.index+closing[0].length) : source;
      const yaml = closing ? rest.slice(0,closing.index) : rest;
      const check = closing ? validate(yaml) : invalid('Missing closing --- line');
      const title = check.kind === 'valid' ? 'Document metadata' : `Front matter not interpreted: ${check.reason}. Source retained.`;
      const shown = check.kind === 'valid' ? yaml : raw;
      return {type:'frontMatter',raw,text:`<section class="${check.kind === 'valid' ? 'front-matter' : 'front-matter-error'}"><p><strong>${title}</strong></p><pre><code>${escape(shown)}</code></pre></section>\n`};
    },
    renderer(token) { return typeof token.text === 'string' ? token.text : ''; }
  }]};
}
