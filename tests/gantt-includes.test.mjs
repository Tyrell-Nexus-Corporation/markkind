import assert from 'node:assert/strict';
import test from 'node:test';
import { createMermaid } from 'mermaid/slim';
import { gantt } from '@mermaid-js/diagram-gantt';

import { ganttSource } from '../src/gantt-includes.ts';

const source = `gantt
dateFormat YYYY-MM-DD
weekend saturday
excludes weekends
includes sunday
todayMarker off
Included Sunday :inc, 2026-01-01, 4d`;

async function render(text) {
  const engine = createMermaid();
  await engine.registerPlugins([gantt]);
  engine.initialize({ securityLevel: 'strict', output: { cssVariables: false } });
  const { svg, warnings } = await engine.render('diagram', text);
  assert.deepEqual(warnings, []);
  assert.match(svg, /<svg/);
  return svg;
}

test('Sunday shortens the rendered schedule and removes Sunday shading', async () => {
  const stock = await render(source);
  const actual = await render(ganttSource(source));
  assert.match(stock, />2026-01-07<\/text>/);
  assert.match(actual, />2026-01-06<\/text>/);
  assert.doesNotMatch(actual, />2026-01-07<\/text>/);
  assert.match(actual, /class="exclude-range"/);
  assert.equal(actual, await render(source.replace('sunday', '2026-01-04')));
});

test('Friday weekends, holidays and a dependent task spanning multiple weeks', async () => {
  const chart = `gantt
dateFormat YYYY-MM-DD
weekend friday
excludes weekends, monday
excludes 2026-01-02, 2026-01-06
includes Friday, 2026-01-03
todayMarker off
First :a, 2026-01-01, 8d
Next :b, after a, 5d`;
  const adapted = ganttSource(chart);
  const expected = chart.replace('Friday', '2026-01-02, 2026-01-09, 2026-01-16, 2026-01-23');
  assert.equal(await render(adapted), await render(expected));
  assert.notEqual(await render(chart), await render(expected));
  assert.equal(ganttSource(adapted), adapted);
});

test('all exclusions cancelled, including a leap day, without expanding dates', async () => {
  const chart = `gantt
dateFormat YYYY-MM-DD
excludes weekends, 2024-02-29
includes thursday, saturday
includes sunday
todayMarker off
Leap :a, 2024-02-28, 12d`;
  const actual = await render(ganttSource(chart));
  assert.doesNotMatch(actual, /class="exclude-range"/);
  assert.equal(actual, await render(chart.replace('excludes weekends, 2024-02-29', '')));
});

test('only exclusion settings change, regardless of task span', () => {
  const chart = source.replace('4d', '999999999d').replace('gantt', 'gantt\ntitle excludes weekends\n%% includes saturday').replaceAll('\n', '\r\n');
  assert.equal(ganttSource(chart), chart.replace('\r\nexcludes weekends', '\r\nexcludes saturday'));
});

test('leave native dates, unrelated rules and ambiguous calendars untouched', () => {
  for (const chart of [
    source.replace('sunday', '2026-01-04'),
    source.replace('sunday', 'monday'),
    source.replace('includes sunday', '%% includes sunday'),
    source.replace('weekends', 'weekends, 2026-02-30'),
    source.replace('weekends', 'weekends, holiday'),
    source.replace('YYYY-MM-DD', 'DD/MM/YYYY').replace('2026-01-01', '01/01/2026'),
  ]) assert.equal(ganttSource(chart), chart);
});
