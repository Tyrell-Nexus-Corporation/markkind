// DOM-free TeX conversion. Only fixed bundled packages run in the terminable worker.
import { mathjax } from '@mathjax/src/js/mathjax.js';
import { TeX } from '@mathjax/src/js/input/tex.js';
import { liteAdaptor } from '@mathjax/src/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js';
import { SerializedMmlVisitor } from '@mathjax/src/js/core/MmlTree/SerializedMmlVisitor.js';
import { AbstractMmlNode } from '@mathjax/src/js/core/MmlTree/MmlNode.js';
import { STATE } from '@mathjax/src/js/core/MathItem.js';
import '@mathjax/src/js/input/tex/ams/AmsConfiguration.js';
import '@mathjax/src/js/input/tex/newcommand/NewcommandConfiguration.js';
import { MAX_MATH, MAX_MATH_SOURCE, type MathSource } from './markdown';

export type MathResult = { kind: 'mathml'; value: string } | { kind: 'error'; message: string };
RegisterHTMLHandler(liteAdaptor());

export function renderMath(expressions: MathSource[]): MathResult[] {
  if (expressions.length > MAX_MATH) throw new Error('Too many math expressions');
  // A fresh TeX instance isolates macro definitions on every document/revision.
  const tex = new TeX({
    packages: ['base', 'ams', 'newcommand'], maxBuffer: MAX_MATH_SOURCE, maxMacros: 1000,
    formatError: (_jax: unknown, error: Error) => { throw error; }
  });
  const doc = mathjax.document('', { InputJax: tex });
  const visitor = new SerializedMmlVisitor();
  let bytes = 0;
  let nodes = 0;
  return expressions.map(({ source, display }) => {
    try {
      if (source.length > MAX_MATH_SOURCE) throw new Error('Math source limit exceeded');
      const root: unknown = doc.convert(source, { display, end: STATE.CONVERT });
      if (!(root instanceof AbstractMmlNode)) throw new Error('Unexpected math output');
      let count = 0;
      root.walkTree(() => { if (++count > 2048 || ++nodes > 10000) throw new Error('Math output limit exceeded'); });
      const value = visitor.visitTree(root);
      bytes += value.length;
      if (value.length > 65536 || bytes > 524288) throw new Error('Math output limit exceeded');
      return { kind: 'mathml', value };
    } catch {
      return { kind: 'error', message: 'Math unavailable. Invalid, unsupported, or over-limit TeX; source retained.' };
    }
  });
}
