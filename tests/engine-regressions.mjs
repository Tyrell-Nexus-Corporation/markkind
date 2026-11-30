// Real packaged worker, native MathML, profile lifecycle, hostile output and interruption.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function engineRegressions({ name, page, fixture, check, waitStatus, facts }) {
  const frame = await page.renderer();
  let revision = 0;
  const update = async body => {
    const title = `Engine fixture ${++revision}`;
    await writeFile(fixture.file, `# ${title}\n\n${body}`);
    await page.click('#refresh');
    await frame.waitForFunction(title => document.querySelector('h1')?.textContent === title, {}, title);
  };
  const select = async profile => {
    await page.evaluate(profile => { const node = document.querySelector('#profile'); node.value = profile; node.dispatchEvent(new Event('change', { bubbles: true })); }, profile);
  };
  const hold = async () => frame.evaluate(() => {
    const Native = Worker;
    window.Worker = class extends Native {
      constructor(...args) {
        super(...args); window.Worker = Native;
        this.addEventListener('message', event => {
          if (event.data.kind === 'result' && !window.releaseEngineResult) {
            event.stopImmediatePropagation();
            window.releaseEngineResult = () => { this.dispatchEvent(new MessageEvent('message', { data: event.data })); delete window.releaseEngineResult; };
          }
        });
      }
    };
  });
  await check('bundled MathJax renders inline, display and fenced native MathML under packaged CSP', async () => {
    const before = fixture.requests.length;
    await update('Inline $x^2$ and $`a_b`$.\n\n$$\n\\frac{1}{2}+\\sqrt{x}\n$$\n\n```math\n\\sum_{k=1}^{n} k\n```\n\nCosts $5 and $10. `code $x$`.\n');
    const result = await frame.evaluate(() => ({
      count: document.querySelectorAll('math').length,
      display: document.querySelectorAll('math[display="block"]').length,
      fraction: document.querySelector('mfrac')?.textContent.replace(/\s+/g, ''),
      namespace: document.querySelector('math')?.namespaceURI,
      rootHeight: document.querySelector('msqrt')?.getBoundingClientRect().height,
      scripts: document.querySelectorAll('#document script').length,
      text: document.querySelector('#document').textContent
    }));
    assert.equal(result.count, 4); assert.equal(result.display, 2);
    assert.equal(result.fraction, '12'); assert.equal(result.namespace, 'http://www.w3.org/1998/Math/MathML');
    assert.ok(result.rootHeight > 10, JSON.stringify(result)); assert.equal(result.scripts, 0);
    assert.match(result.text, /Costs \$5 and \$10/); assert.match(result.text, /code \$x\$/);
    assert.equal(fixture.requests.length, before);
    assert.equal((await facts()).workerExtensionAPI, false);
    await page.evaluate(() => { const theme = document.querySelector('#theme'); theme.value = 'dark'; theme.dispatchEvent(new Event('change')); });
    await frame.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.evaluate(() => { document.querySelector('#advanced').open = false; document.querySelector('#resource-panel').open = false; scrollTo(0, 0); });
    await frame.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: `test-results/${name}-math-dark.png` });
    await page.evaluate(() => { const theme = document.querySelector('#theme'); theme.value = 'light'; theme.dispatchEvent(new Event('change')); });
    await frame.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    await page.screenshot({ path: `test-results/${name}-math-light.png` });
    return { count: result.count, display: result.display, namespace: result.namespace, rootHeight: result.rootHeight };
  });
  await check('CommonMark disables math and GFM; selected profile survives local reload and resets on reopen', async () => {
    await update('| A | B |\n| - | - |\n| 1 | 2 |\n\n~~done~~\n\n- [x] complete\n\n$x$\n\n```math\ny\n```\n');
    assert.equal(await frame.evaluate(() => document.querySelectorAll('[role="checkbox"][aria-checked="true"]').length), 1);
    await select('commonmark');
    await frame.waitForFunction(() => !document.querySelector('math') && !document.querySelector('table'));
    assert.equal(await frame.evaluate(() => document.querySelectorAll('del,[role="checkbox"]').length), 0);
    await update('---\nprofile: github\n---\n\nStill literal $z$.\n');
    assert.equal(await page.evaluate(() => document.querySelector('#profile').value), 'commonmark');
    assert.equal(await frame.evaluate(() => document.querySelectorAll('math').length), 0);
    await page.click('#open');
    await frame.waitForFunction(() => document.querySelectorAll('math').length === 1);
    assert.equal(await page.evaluate(() => document.querySelector('#profile').value), 'github');
  });
  await check('duplicate heading IDs stay unique even when an authored suffix collides', async () => {
    await update('# Same\n\n# Same\n\n# Same-1\n');
    const ids = await frame.evaluate(() => [...document.querySelectorAll('h1')].slice(1).map(node => node.id));
    assert.deepEqual(ids, ['same','same-1','same-1-1']);
  });
  await check('malformed TeX, external packages/includes and Mermaid configuration stay inert with visible source', async () => {
    const before = fixture.requests.length;
    await update(`$\\frac{$\n\n$\\def\\x{\\x}\\x$\n\n$\\require{html}$\n\n$\\href{${fixture.base}/math-link}{x}$\n\n$\\includegraphics{${fixture.base}/math-image.png}$\n\n$\\text{<img src="${fixture.base}/text-image">}$\n\n\`\`\`mermaid\n%%{init: {"securityLevel":"loose"}}%%\nflowchart LR\nA[<img src="${fixture.base}/mermaid-leak">] --> B\n\`\`\`\n\n<svg onload="alert(1)"><image href="${fixture.base}/svg-include"/></svg>\n\n$y+1$\n`);
    assert.equal(await frame.evaluate(() => document.querySelectorAll('.math-error').length), 5);
    assert.equal(await frame.evaluate(() => document.querySelectorAll('math').length), 2);
    assert.match(await frame.evaluate(() => document.querySelector('figcaption').textContent), /Mermaid configuration directives and front matter are disabled/);
    assert.match(await frame.evaluate(() => document.querySelector('.language-mermaid').textContent), /securityLevel/);
    assert.equal(await frame.evaluate(() => document.querySelectorAll('#document svg,#document script,#document img,#document iframe').length), 0);
    assert.match(await frame.evaluate(() => document.querySelector('#document').textContent), /\\require\{html\}/);
    await delay(150); assert.equal(fixture.requests.length, before);
  });
  await check('macro definitions are document-local and do not survive a new revision', async () => {
    await update('$\\def\\localvalue{42}\\localvalue$ and $\\localvalue$\n');
    assert.equal(await frame.evaluate(() => [...document.querySelectorAll('math')].map(node => node.textContent.trim()).join(',')), '42,42');
    await update('$\\localvalue$ then $x$\n');
    assert.equal(await frame.evaluate(() => document.querySelectorAll('.math-error').length), 1);
    assert.equal(await frame.evaluate(() => document.querySelectorAll('math').length), 1);
    assert.doesNotMatch(await frame.evaluate(() => document.querySelector('#document').textContent), /42/);
  });
  await check('math limits retain source and recover without freezing trusted controls', async () => {
    await update('$' + 'x'.repeat(8193) + '$\n\n' + '$x$ '.repeat(129));
    assert.equal(await frame.evaluate(() => document.querySelectorAll('math').length), 128);
    assert.equal(await frame.evaluate(() => [...document.querySelectorAll('.math-error')].filter(node => node.textContent.includes('Math limit exceeded')).length), 2);
    const before = (await facts()).controls;
    await page.click('#ping'); assert.equal((await facts()).controls, before + 1);
    await update('$\\sqrt{x}$\n');
    assert.equal(await frame.evaluate(() => document.querySelectorAll('msqrt').length), 1);
  });
  await check('hostile MathML engine output loses scripts, SVG, HTML, CSS and URL attributes at insertion', async () => {
    const before = fixture.requests.length;
    await frame.evaluate(base => {
      const Native = Worker;
      window.Worker = class extends Native {
        constructor(...args) {
          super(...args); window.Worker = Native;
          this.addEventListener('message', event => {
            if (event.data.kind !== 'result') return;
            event.data.math[0] = { kind: 'mathml', value: `<math href="${base}/math-href" style="background:url(${base}/math-css)"><mtext onclick="alert(1)">safe<img src="${base}/math-html"></mtext><annotation-xml encoding="text/html"><svg><script>alert(1)</script><image href="${base}/math-svg"/></svg></annotation-xml><mglyph src="${base}/glyph"/><mspace width="999999999em"/></math>` };
          });
        }
      };
    }, fixture.base);
    await update('$x$\n');
    const output = await frame.evaluate(() => ({
      text: document.querySelector('math')?.textContent,
      active: document.querySelectorAll('#document script,#document img,#document svg,#document annotation-xml,#document mglyph,#document [href],#document [style],#document [onclick]').length,
      huge: document.querySelector('mspace')?.getAttribute('width')
    }));
    assert.equal(output.text, 'safe'); assert.equal(output.active, 0); assert.equal(output.huge, null);
    await delay(150); assert.equal(fixture.requests.length, before);
  });
  await check('late math results cannot undo a profile change or resource revocation', async () => {
    await hold();
    await writeFile(fixture.file, '# Held math\n\n$x$\n'); await page.click('#refresh');
    await frame.waitForFunction(() => typeof window.releaseEngineResult === 'function');
    await select('commonmark'); await frame.waitForFunction(() => document.querySelector('h1')?.textContent === 'Held math');
    await frame.evaluate(() => window.releaseEngineResult());
    assert.equal(await frame.evaluate(() => document.querySelectorAll('math').length), 0);
    await hold(); await select('github');
    await frame.waitForFunction(() => typeof window.releaseEngineResult === 'function');
    await page.click('#revoke');
    await frame.evaluate(() => window.releaseEngineResult());
    await delay(100);
    assert.equal(await frame.evaluate(() => document.querySelectorAll('math').length), 0);
    assert.match(await frame.evaluate(() => document.querySelector('#document').textContent), /Document stopped/);
  });
  const stallMath = async () => frame.evaluate(() => {
    const NativeBlob = Blob;
    const NativeWorker = Worker;
    window.mathJobTicks = 0;
    window.Blob = class extends NativeBlob {
      constructor(parts, options) {
        const marker = 'function renderMath(expressions) {';
        if (options?.type === 'text/javascript' && typeof parts[0] === 'string') {
          if (!parts[0].includes(marker)) throw new Error('Math engine entry marker missing');
          const loop = 'let beat = performance.now(); while (true) { if (performance.now() - beat > 50) { self.postMessage({kind:"math-probe-heartbeat"}); beat = performance.now(); } }';
          parts = [parts[0].replace(marker, marker + loop)]; window.Blob = NativeBlob;
        }
        super(parts, options);
      }
    };
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args); window.Worker = NativeWorker;
        this.addEventListener('message', event => { if (event.data.kind === 'math-probe-heartbeat') window.mathJobTicks++; });
      }
    };
  });
  await check('synchronous math-engine entry can be terminated manually and a real math render recovers', async () => {
    await stallMath();
    await writeFile(fixture.file, '# Math interruption\n\n$x$\n'); await page.click('#refresh');
    await frame.waitForFunction(() => window.mathJobTicks >= 3);
    const controls = (await facts()).controls;
    await page.click('#ping'); assert.equal((await facts()).controls, controls + 1);
    await page.click('#cancel'); await waitStatus('Rendering cancelled');
    await delay(100); const stopped = await frame.evaluate(() => window.mathJobTicks);
    await delay(350); assert.equal(await frame.evaluate(() => window.mathJobTicks), stopped);
    await page.click('#refresh');
    await frame.waitForFunction(() => document.querySelectorAll('math').length === 1);
    return { observedMathJobTicks: stopped, ticksAfterCancellation: 0, quietIntervalMs: 350 };
  });
  await check('math-engine deadline terminates synchronous work and a real math render recovers', async () => {
    await stallMath(); await select('github');
    await frame.waitForFunction(() => window.mathJobTicks >= 3);
    await waitStatus('Render deadline exceeded; worker terminated');
    await delay(100); const stopped = await frame.evaluate(() => window.mathJobTicks);
    await delay(350); assert.equal(await frame.evaluate(() => window.mathJobTicks), stopped);
    await page.click('#refresh'); await frame.waitForFunction(() => document.querySelectorAll('math').length === 1);
    return { observedMathJobTicks: stopped, ticksAfterDeadline: 0, quietIntervalMs: 350 };
  });
  await writeFile(fixture.file, fixture.localText.replace('revision one', 'revision two'));
  await page.click('#refresh'); await waitStatus('Rendered');
}
