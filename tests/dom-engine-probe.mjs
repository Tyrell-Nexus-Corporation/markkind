// Falsify DOM-engine cancellation in the actual installed opaque frame, not a web page.
// A separate process-group watchdog can terminate a wedged disposable browser.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch } from './launch.mjs';

await mkdir('test-results', { recursive: true });
if (process.argv[2] === '--child') {
  const name = process.argv[3];
  const bounded = process.argv[4] === '--bounded';
  const reportPath = `test-results/${name}-dom-engine${bounded ? '-bounded' : ''}.json`;
  const report = { browser: name, gate: 'DOM-frame hard interruption', bounded, result: 'started', artifact: JSON.parse(await readFile(`dist/${name}-identity.json`, 'utf8')) };
  let session;
  const directory = await mkdtemp(join(tmpdir(), 'markkind-dom-probe-'));
  try {
    session = await launch(name);
    const { page, browser } = session;
    report.version = await browser.version();
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Sandbox ready');
    const frame = await page.renderer();
    await frame.evaluate(bounded => {
      window.addEventListener('message', event => {
        if (event.source !== parent || event.data !== 'markkind-dom-probe' || !event.ports[0]) return;
        const channel = event.ports[0];
        let last = performance.now();
        const started = last;
        while (!bounded || performance.now() - started < 2000) {
          // Deliberately synchronous DOM work; a timeout inside this frame cannot run.
          document.createElement('span').textContent = 'busy';
          if (performance.now() - last >= 50) { channel.postMessage('alive'); last = performance.now(); }
        }
      }, { once: true });
    }, bounded);
    report.result = bounded ? 'running synchronous two-second DOM job' : 'running synchronous infinite DOM job';
    await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
    const observation = await page.evaluate(() => new Promise(resolve => {
      const frame = document.querySelector('#renderer');
      const channel = new MessageChannel();
      let ticks = 0;
      let removed = false;
      let afterRemoval = 0;
      let controlTicks = 0;
      const control = setInterval(() => { controlTicks++; }, 25);
      channel.port1.onmessage = () => { if (removed) afterRemoval++; else ticks++; };
      const started = performance.now();
      setTimeout(() => {
        frame.remove(); removed = true;
        const removedAtMs = performance.now() - started;
        setTimeout(() => {
          // Drain any messages already queued at removal, then require a quiet interval.
          afterRemoval = 0;
          setTimeout(() => {
            clearInterval(control); channel.port1.close();
            resolve({ ticksBeforeRemoval: ticks, ticksAfterQuietInterval: afterRemoval, removedAtMs, controlTicks });
          }, 350);
        }, 100);
      }, 300);
      frame.contentWindow.postMessage('markkind-dom-probe', '*', [channel.port2]);
    }));
    report.observation = observation;
    assert.ok(observation.removedAtMs < 1500, 'Trusted controller removal was blocked');
    assert.ok(observation.ticksBeforeRemoval >= 2, 'No observable DOM-job liveness before removal');
    assert.equal(observation.ticksAfterQuietInterval, 0, 'Frame removal did not stop synchronous work');
    assert.ok(observation.controlTicks > 4, 'Trusted controller did not keep running');
    await page.goto(session.url);
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Sandbox ready');
    const file = join(directory, 'recovery.md');
    await writeFile(file, '# DOM cancellation recovery\n');
    await page.selectFile('#file', file);
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Rendered');
    assert.match(await (await page.renderer()).evaluate(() => document.body.textContent), /DOM cancellation recovery/);
    Object.assign(report, { result: 'pass', observation, recovery: 'fresh reader parsed and presented a selected file' });
  } catch (error) { Object.assign(report, { result: 'fail', error: String(error) }); process.exitCode = 1; }
  finally {
    await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
    if (session) await session.browser.close();
    await rm(directory, { recursive: true, force: true });
  }
} else {
  const bounded = process.argv.includes('--bounded');
  const requested = process.argv.slice(2).filter(arg => arg !== '--bounded');
  const names = requested.length ? requested : ['chrome', 'firefox'];
  for (const name of names) {
    assert.ok(['chrome', 'firefox'].includes(name));
    const child = spawn('xvfb-run', ['-a', '-s', '-screen 0 1400x1200x24', process.execPath, 'tests/dom-engine-probe.mjs', '--child', name, ...(bounded ? ['--bounded'] : [])], {
      detached: true, stdio: 'inherit', env: { ...process.env, HEADED: '1', MARKKIND_VIRTUAL_DISPLAY: '1', MOZ_ENABLE_WAYLAND: '0', WAYLAND_DISPLAY: '' }
    });
    let timedOut = false;
    const watchdog = setTimeout(() => { timedOut = true; process.kill(-child.pid, 'SIGKILL'); }, 20000);
    const code = await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject); });
    clearTimeout(watchdog);
    const path = `test-results/${name}-dom-engine${bounded ? '-bounded' : ''}.json`;
    const report = JSON.parse(await readFile(path, 'utf8'));
    if (timedOut) {
      Object.assign(report, { result: 'fail', error: 'External 20-second watchdog killed the probe process group. Trusted controller could not complete frame removal and recovery during the synchronous DOM job.' });
      await writeFile(path, JSON.stringify(report, null, 2) + '\n');
    }
    console.log(JSON.stringify({ browser: name, result: report.result, observation: report.observation, error: report.error }));
    if (code !== 0 || report.result !== 'pass') process.exitCode = 1;
  }
}
