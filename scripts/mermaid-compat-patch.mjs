// Owner-approved, exact-source compatibility fixes. See docs/mermaid-xy-patch.md.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { xyPatch } from './mermaid-xy-patch.mjs';
export const compatibilityFixes = [
  {
    path:'@mermaid-js/diagram-eventmodeling/dist/render/render.js',sha256:'87543439339362662323f4ff46d9c5d9ddc232f6e60cd6ff7d260a0ba5dabe19',
    before:`    for (const box of layout.boxes)
        drawBox(box, layout.radius, paint, font, w);
    for (const relation of layout.relations)
        drawRelation(relation, paint, w);`,
    after:`    for (const relation of layout.relations)
        drawRelation(relation, paint, w);
    for (const box of layout.boxes)
        drawBox(box, layout.radius, paint, font, w);`
  },
  {
    path:'@mermaid-js/diagram-sequence/dist/render/render.js',sha256:'8fd32bf6332e2ea5a86e56013760bc50c1c71239c7a476026312415023ed4151',
    edits:[{
      before:'export function renderSequence(model, layout, ctx, w) {',
      after:`// Lifelines stay below label backings; other geometry stays above them.
function sequenceWriters(w, phase, dark, spend) {
    const inherited = [{}];
    const opened = [];
    const writer = (decorate, panelLabels) => ({
        open(tag, attrs = {}) {
            spend();
            if (inherited.length >= 64) throw new Error('Sequence contrast depth limit');
            inherited.push({ ...inherited[inherited.length - 1], ...attrs });
            const emit = phase === 'core' || tag === 'g';
            opened.push(emit);
            if (emit) w.open(tag, attrs);
        },
        close() { spend(); inherited.pop(); if (opened.pop()) w.close(); },
        text(value) { spend(); if (phase === 'core') w.text(value); },
        path: w.path.bind(w),
        label(box, x, y, attrs) {
            spend();
            const exposed = decorate && !panelLabels && attrs.class !== 'labelText' && box.width > 0 && box.height > 0;
            if (!exposed) { if (phase === 'core') w.label(box, x, y, attrs); return; }
            if (![x, y, box.width, box.height].every(Number.isFinite) || box.width < 0 || box.height < 0)
                throw new Error('Sequence contrast label bounds');
            if (phase === 'backing') w.leaf('rect', { x: x - box.width / 2 - 1, y: y - box.height / 2 - 1,
                width: box.width + 2, height: box.height + 2, fill: dark ? '#000000' : '#ffffff', stroke: 'none' });
            if (phase === 'core') w.label(box, x, y, { ...attrs, fill: dark ? '#ffffff' : '#000000', stroke: 'none' });
        },
        leaf(tag, attrs) {
            spend();
            if (phase === 'backing' || attrs.class === 'rect') return;
            const lifeline = decorate && tag === 'line' && attrs.class === 'actor-line';
            if ((phase === 'lifeline') !== lifeline) return;
            const filled = ['arrowhead', 'centralConnection', 'sequenceNumberCircle'].includes(attrs.class)
                && attrs.fill !== 'none';
            if (!decorate || tag !== 'line' && !['messageLine0', 'messageLine1', 'arrowhead', 'centralConnection', 'sequenceNumberCircle'].includes(attrs.class)) {
                if (phase === 'core') w.leaf(tag, attrs);
                return;
            }
            const style = { ...inherited[inherited.length - 1], ...attrs };
            const stroked = tag === 'line' || (style.stroke !== undefined && style.stroke !== 'none');
            const width = stroked ? Number(style['stroke-width'] ?? 1) : 0;
            if (!Number.isFinite(width) || width < 0 || width > 8) throw new Error('Sequence contrast stroke limit');
            const core = { ...attrs, ...(stroked ? { stroke: '#000000' } : {}), ...(filled ? { fill: '#000000' } : {}) };
            const halo = { ...core, fill: 'none', stroke: '#ffffff', 'stroke-width': width + 2 };
            for (const key of ['stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit'])
                if (style[key] !== undefined) halo[key] = style[key];
            if (phase === 'lifeline') w.leaf(tag, halo);
            w.leaf(tag, phase === 'halo' ? halo : core);
        },
    });
    return { w: writer(false, false), ink: writer(true, false), panelInk: writer(true, true) };
}
export function renderSequence(model, layout, ctx, w) {
    let contrastWork = 0;
    const spend = () => { if (++contrastWork > 100000) throw new Error('Sequence contrast work limit'); };
    const contrast = layout.rects.length > 0 || layout.boxes.some(box => box.color !== undefined);`
    },{
      before:'        w,\n        model,',
      after:'        w,\n        contrast,\n        ink: w,\n        panelInk: w,\n        model,'
    },{
      before:`    openRoot(scene);
    if (layout.boxes.length > 0)
        drawBoxes(scene);
    if (layout.rects.length > 0)
        drawRects(scene);
    drawParticipants(scene);
    if (layout.activations.length > 0)
        drawActivations(scene);
    if (layout.fragments.length > 0)
        drawFragments(scene);
    if (layout.notes.length > 0)
        drawNotes(scene);
    drawMessages(scene);`,
      after:`    openRoot(scene);
    if (contrast) {
        w.open('g');
        if (layout.boxes.length > 0) drawBoxes({ ...scene, ink: { label() { spend(); } } });
        if (layout.rects.length > 0) drawRects(scene);
        w.close();
        for (const phase of ['lifeline', 'backing', 'halo', 'core']) {
            w.open('g');
            const pass = { ...scene, ...sequenceWriters(w, phase, ctx.theme.dark, spend) };
            if (layout.boxes.length > 0) drawBoxes(pass);
            drawContent(pass);
            w.close();
        }
    } else {
        if (layout.boxes.length > 0) drawBoxes(scene);
        if (layout.rects.length > 0) drawRects(scene);
        drawContent(scene);
    }`
    },{
      before:'const centreX = (r) => r.x + r.width / 2;',
      after:`function drawContent(scene) {
    const { layout } = scene;
    drawParticipants(scene);
    if (layout.activations.length > 0) drawActivations(scene);
    if (layout.fragments.length > 0) drawFragments(scene);
    if (layout.notes.length > 0) drawNotes(scene);
    drawMessages(scene);
}
const centreX = (r) => r.x + r.width / 2;`
    },{
      before:'function openRoot({ w, layout, ctx, model }) {',
      after:'function openRoot({ w, layout, ctx, model, contrast }) {'
    },{
      before:'    const maxWidth = config.sequence?.useMaxWidth !== false;',
      after:'    const maxWidth = !contrast && config.sequence?.useMaxWidth !== false;'
    },{
      before:"        style: styleText(maxWidth ? { 'max-width': px(width) } : {}, theme.rootStyleText()),",
      after:"        style: contrast ? undefined : styleText(maxWidth ? { 'max-width': px(width) } : {}, theme.rootStyleText()),"
    },{
      before:'        w.label(box.label.text, centreX(box.label), centreY(box.label), {',
      after:'        scene.ink.label(box.label.text, centreX(box.label), centreY(box.label), {'
    },{
      before:"        w.leaf('line', {\n            class: 'actor-line',",
      after:"        scene.ink.leaf('line', {\n            class: 'actor-line',"
    },{
      before:'    const symbol = { w, p, paint: paint.actor, tint, shadow: paint.shadow, m: scene.m };',
      after:"    const symbol = { w: ['participant', 'collections', 'queue'].includes(p.kind) ? scene.panelInk : scene.ink, p, paint: paint.actor, tint, shadow: paint.shadow, m: scene.m };"
    },{
      before:'function drawFragments(scene) {\n    const { w, layout, paint } = scene;',
      after:'function drawFragments(scene) {\n    const { ink: w, layout, paint } = scene;'
    },{
      before:'function drawFragment(scene, f) {\n    const { w, paint } = scene;',
      after:'function drawFragment(scene, f) {\n    const { ink: w, paint } = scene;'
    },{
      before:'function drawMessages(scene) {\n    const { w, layout, paint, ctx } = scene;',
      after:'function drawMessages(scene) {\n    const { ink: w, layout, paint, ctx } = scene;'
    },{
      before:'        number: paint.number,',
      after:"        number: scene.contrast && paint.number ? { fill: '#000000', text: '#ffffff' } : paint.number,"
    }]
  },
  {
    path:'@mermaid-js/diagram-xychart/dist/parser/build.js',sha256:'dbffcf84f614d8cb0191fdcd6001c4e44ed83ee4ccf6a272ad56707149ad4fbf',
    before:'            ...(empty ? { min: 0, max: 0 } : {}),',
    after:'            ...(empty ? { min: 0, max: 0 } : {}),\n            ...(!empty && !this.hasY && this.plots.some(plot => plot.kind === "bar") ? { min: Math.min(0, this.y.min), max: this.y.min === 0 && this.y.max === 0 ? 1 : Math.max(0, this.y.max) } : {}),'
  },
  {
    path:'elkjs/lib/elk-worker.min.js',sha256:'e4f5c51c6f2fd564bb64e52e81c4a85a316ef2f24f8b90e1db5eb886c765b030',
    before:'if(typeof document===kwe&&typeof self!==kwe)',
    after:'if(typeof document===kwe&&typeof self!==kwe&&!(typeof module!==kwe&&module.exports))'
  },
  {
    path:'@mermaid-js/diagram-flowchart/dist/parser/lexer.js',sha256:'849aafe356095d55b164fd0ac059a22f89ea4ca0b935946a7b2891f135ed9ade',
    before:'return (ch === DQUOTE && this.isQuote(q)) || isSpace(ch);',
    after:'return (ch === DQUOTE && this.isQuote(q)) || isSpace(ch) || [LBRACKET, RBRACKET, LPAREN, RPAREN, LBRACE, RBRACE].includes(ch);'
  },
  {
    path:'@mermaid-js/diagram-flowchart/dist/parser/model.js',sha256:'e8235f1c52ebfb6b86542f86514d4fc3420c80acd2d2acf87661a3f3a894802f',
    before:`export function destructLink(end, start) {
    const info = destructEndLink(end);
    if (!start)
        return info;
    const startInfo = destructStartLink(start);
    if (startInfo.stroke !== info.stroke)
        return { type: 'INVALID', stroke: 'INVALID' };
    if (startInfo.type === 'arrow_open')
        startInfo.type = info.type;
    else {
        if (startInfo.type !== info.type)
            return { type: 'INVALID', stroke: 'INVALID' };
        startInfo.type = 'double_' + startInfo.type;
    }
    if (startInfo.type === 'double_arrow')
        startInfo.type = 'double_arrow_point';
    startInfo.length = info.length;
    return startInfo;
}`,
    after:`export function destructLink(end, start) {
    const raw = end.trim();
    const implicitStart = !start && ARROW_TYPE[raw[0]];
    const info = destructEndLink(implicitStart ? raw.slice(1) : end);
    if (!start && !implicitStart)
        return info;
    const startInfo = start ? destructStartLink(start) : { type: implicitStart, stroke: info.stroke };
    if (startInfo.stroke !== info.stroke)
        return { type: 'INVALID', stroke: 'INVALID' };
    if (startInfo.type === 'arrow_open')
        startInfo.type = info.type;
    else if (startInfo.type === info.type)
        startInfo.type = 'double_' + startInfo.type;
    else if (['arrow_open', 'arrow_point', 'arrow_circle', 'arrow_cross'].includes(info.type))
        startInfo.type += ':' + info.type;
    else
        return { type: 'INVALID', stroke: 'INVALID' };
    startInfo.length = info.length;
    return startInfo;
}`
  },
  {
    path:'@mermaid-js/diagram-flowchart/dist/render/prepare.js',sha256:'64572a3575bb626b8f6a5eb49de701c8cc8ebef029638957477dac3336bcb3ee',
    before:"    if (type.startsWith('double_')) {",
    after:"    const pair = /^(arrow_(?:point|circle|cross)):(arrow_(?:point|circle|cross|open))$/.exec(type);\n    if (pair)\n        return [pair[1], pair[2] === 'arrow_open' ? 'none' : pair[2]];\n    if (type.startsWith('double_')) {"
  },
  {
    path:'@mermaid-js/diagram-gantt/dist/schedule/schedule.js',sha256:'56ca5df878289135b964ac936ce648a40b56a5f6f6c064a7c7097948a536bf69',
    before:'if ((formatted !== undefined && includes.has(formatted)) || includes.has(dateOnly))',
    after:'if ((formatted !== undefined && includes.has(formatted)) || includes.has(dateOnly) || includes.has(NAMES[date.getDay()]))'
  },
  {
    path:'@mermaid-js/diagram-kanban/dist/parser/lexer.js',sha256:'303e70c069671a3c2f875821561eacd89b6610f26eb2b0f0a95417fc3b863492',
    before:'while (e < this.n && !isDescrStop(text.charCodeAt(e)))',
    after:'while (e < this.n && !isDescrStop(text.charCodeAt(e)) && !this.pair(e, DASH, RPAREN))'
  },
  {
    path:'@mermaid-js/diagram-block/dist/parser/parser.js',sha256:'60f1fe0e069fcf0c0e3739dbbe3604f916308f92ac34f1e0fd8cdaab5e5ea76a',
    before:'links.length === 0 ? width : undefined',after:'width',occurrences:2
  },
  {
    path:'@mermaid-js/diagram-venn/dist/layout/layout.js',sha256:'fef6c145c7963f16a9e8c8c92c775a7824c970eacf166cf1c23a391d320d0297',
    before:`    const textAreas = textAreasOf(model, byKey, solved, {
        scale,
        font: fonts.text,
        measure,
        styles,
    });`,
    after:`    const textAreas = textAreasOf(model, byKey, solved, {
        scale,
        font: fonts.text,
        measure,
        styles,
    });
    const takenLabels = [...labels.values()].filter((label) => label !== undefined);
    const textByAst = new Map(model.textNodes.map((node) => [node.ast, node.label ?? node.id]));
    let placementWork = 0;
    const spend = (work = 1) => { if ((placementWork += work) > 100000) throw new Error('Venn label placement limit'); };
    const collides = (box) => takenLabels.some((other) => {
        spend();
        return overlaps({ ...box, x: box.x - 2, y: box.y - 2, width: box.width + 4, height: box.height + 4 }, other);
    });
    for (const area of textAreas) {
        const members = area.sets.map((id) => solved.circles[id]);
        const excluded = Object.entries(solved.circles).filter(([id, c]) => !area.sets.includes(id) && Math.hypot(area.inner.x - c.x, area.inner.y - c.y) >= c.radius).map(([, c]) => c);
        const inRegion = (x, y) => members.every((c) => { spend(); return Math.hypot(x - c.x, y - c.y) < c.radius; }) && excluded.every((c) => { spend(); return Math.hypot(x - c.x, y - c.y) > c.radius; });
        const x0 = Math.max(...members.map((c) => c.x - c.radius)), x1 = Math.min(...members.map((c) => c.x + c.radius));
        const y0 = Math.max(...members.map((c) => c.y - c.radius)), y1 = Math.min(...members.map((c) => c.y + c.radius));
        for (const node of area.nodes) {
            const { text } = node.label, cx = node.label.x + text.width / 2, cy = node.label.y + text.height / 2;
            const fit = (text, withinChart = false) => {
                const candidates = [[cx, cy]];
                for (const other of takenLabels) {
                    spend();
                    const ys = [other.y - text.height / 2 - 3, other.y + other.height + text.height / 2 + 3];
                    const xs = [cx, area.inner.x, other.x - text.width / 2 - 3, other.x + other.width + text.width / 2 + 3];
                    for (const y of ys) for (const x of xs) candidates.push([x, y]);
                    for (const x of xs.slice(2)) candidates.push([x, cy], [x, area.inner.y]);
                }
                for (let iy = 1; iy <= 9; iy++) for (let ix = 1; ix <= 9; ix++) candidates.push([x0 + (x1 - x0) * ix / 10, y0 + (y1 - y0) * iy / 10]);
                let best, bestDistance = Infinity;
                for (const [x, y] of candidates) {
                    if (!inRegion(x, y)) continue;
                    const box = placeCentred(text, x, y), distance = Math.hypot(x - cx, y - cy);
                    if (withinChart && (box.x < 0 || box.y < 0 || box.x + box.width > width || box.y + box.height > chartHeight)) continue;
                    if (distance < bestDistance && !collides(box)) { best = box; bestDistance = distance; }
                }
                return best;
            };
            if (collides(node.label) || !inRegion(cx, cy)) {
                let best = fit(text);
                const raw = node.ast === undefined ? undefined : textByAst.get(node.ast);
                // Native font metrics can make auto-wrapped rows too tall for the remaining lens.
                // Retry once without soft wraps; the same measurer keeps authored breaks and runs.
                if (!best && raw !== undefined && text.lines.length > 1) {
                    spend(raw.length);
                    const compact = measure(raw, fonts.text, Infinity);
                    if (compact.height < text.height) best = fit(compact, true);
                }
                if (!best) throw new Error('Venn labels cannot fit in their region');
                node.label = best;
            }
            takenLabels.push(node.label);
        }
    }`
  },
  {
    path:'@mermaid-js/diagram-wardley/dist/layout/layout.js',sha256:'9b747c52fb68c97afec5a73252de72e48aea1ced906d2d0afd8cc40b845189a2',
    edits:[{
      before:`    const coincident = [];
    const out = [];
    for (const link of model.links) {`,
      after:`    const coincident = [];
    const out = [];
    let placementWork = 0;
    const boxOf = (text) => { const box = new Box(); box.text(text); return box; };
    const taken = model.nodes.flatMap((node) => {
        const point = positions.get(node.id);
        return point ? [boxOf(labelOf({ node, point, config: env.config, type: env.type }))] : [];
    });
    const collides = (a) => taken.some((b) => {
        if (++placementWork > 100000) throw new Error('Wardley label placement limit');
        return a.x0 < b.x1 + 2 && b.x0 < a.x1 + 2 && a.y0 < b.y1 + 2 && b.y0 < a.y1 + 2;
    });
    for (const link of model.links) {`
    },{
      before:`        out.push({
            ast: link.astId,`,
      after:`        if (label) {
            let box = boxOf(label);
            if (collides(box)) {
                const off = metrics.link.labelOffset, span = Math.max(0, length - fromRadius - toRadius);
                let placed = false;
                outer: for (const fraction of [0, -0.25, 0.25, -0.45, 0.45]) {
                    for (let step = 1; step <= 6; step++) for (const sign of [1, -1]) {
                        const candidate = env.type.place({
                            text: link.label, font: env.type.fonts.link,
                            at: { x: (source.x + target.x) / 2 + u.x * fraction * span + u.y * sign * step * off, y: (source.y + target.y) / 2 + u.y * fraction * span - u.x * sign * step * off },
                            anchor: 'middle', baseline: 'middle', rotate: label.rotate,
                        });
                        const bounds = boxOf(candidate);
                        if (!collides(bounds)) { label = candidate; box = bounds; placed = true; break outer; }
                    }
                }
                if (!placed) throw new Error('Wardley link labels cannot fit');
            }
            taken.push(box);
        }
        out.push({
            ast: link.astId,`
    }]
  },
  {
    path:'@mermaid-js/diagram-agentflow/dist/layout/prepare.js',sha256:'5db1c412e0f06fae803321cb650ec4a274f9d17b95f9e0d7e5b9c2c0fcab8a5d',
    edits:[{
      before:'    const graph = {\n        direction: rootDir,',
      after:`    const owners = new Map([...nodes, ...groups].map((node) => [node.id, node.parent]));
    let ownershipWork = 0;
    const inside = (id, parent) => {
        for (let at = id; at !== undefined; at = owners.get(at)) {
            if (++ownershipWork > 100000) throw new Error('Agentflow ownership limit');
            if (at === parent) return true;
        }
        return false;
    };
    const graph = {
        direction: rootDir,`
    },{
      before:`            if (titled)
                group.title = { width: g.label.width, height: g.label.height };`,
      after:`            if (titled) {
                group.title = { width: g.label.width, height: g.label.height };
                if (!m.cells && edges.some((edge) => inside(edge.source, g.id) !== inside(edge.target, g.id)))
                    group.padding.left += g.label.width + 24;
            }`
    }]
  },
  {
    path:'@mermaid-js/diagram-agentflow/dist/render/render.js',sha256:'a302200e62e81dd121718a6b38014f7ebf0eaf25c4bc323961788dbb1628d915',
    edits:[{
      before:"    const titlePad = (ctx.units ?? pxProfile).builder.titlePad;",
      after:"    const titlePad = (ctx.units ?? pxProfile).builder.titlePad;\n    let placementWork = 0;\n    const spend = () => { if (++placementWork > 100000) throw new Error('Agentflow title placement limit'); };"
    },{
      before:'        drawFrameTitle(scene, g, frame, box.title.x, top + prepared.titleMargin.top + titlePad / 2);',
      after:`        const titleTop = top + prepared.titleMargin.top + titlePad / 2;
        const halfW = g.label.width / 2, clearance = 6;
        const minX = box.x - box.width / 2 + 8 + halfW, maxX = box.x + box.width / 2 - 8 - halfW;
        let titleX = box.title.x;
        if (g.label.width > 0) {
            if (minX > maxX) throw new Error('Agentflow title cannot fit in its frame');
            const y0 = titleTop - 2, y1 = titleTop + g.label.height + 2, blocked = [];
            for (const route of layout.edges.values()) {
                const points = route.points;
                for (let i = 1; i < points.length; i++) {
                    spend();
                    const a = points[i - 1], b = points[i];
                    if (Math.max(a.y, b.y) < y0 || Math.min(a.y, b.y) > y1) continue;
                    const dy = b.y - a.y;
                    if (Math.abs(dy) < 0.01) blocked.push([Math.min(a.x, b.x), Math.max(a.x, b.x)]);
                    else {
                        const t0 = Math.max(0, Math.min(1, (y0 - a.y) / dy)), t1 = Math.max(0, Math.min(1, (y1 - a.y) / dy));
                        const xa = a.x + (b.x - a.x) * t0, xb = a.x + (b.x - a.x) * t1;
                        blocked.push([Math.min(xa, xb), Math.max(xa, xb)]);
                    }
                }
            }
            const clearAt = (x) => blocked.every(([x0, x1]) => { spend(); return x + halfW + clearance <= x0 || x - halfW - clearance >= x1; });
            if (!clearAt(titleX)) {
                const candidates = [minX, maxX, ...blocked.flatMap(([x0, x1]) => [x0 - halfW - clearance, x1 + halfW + clearance])];
                let bestDistance = Infinity;
                for (const x of candidates) {
                    spend();
                    if (x < minX || x > maxX || !clearAt(x)) continue;
                    const distance = Math.abs(x - box.title.x);
                    if (distance < bestDistance) { bestDistance = distance; titleX = x; }
                }
                if (!Number.isFinite(bestDistance)) throw new Error('Agentflow title has no clear span');
            }
        }
        drawFrameTitle(scene, g, frame, titleX, titleTop);`
    }]
  }
];
export function patchCompatibility(source, fix) {
  if(createHash('sha256').update(source).digest('hex')!==fix.sha256) throw new Error('Unreviewed compatibility patch input: '+fix.path);
  for(const edit of fix.edits??[fix]){
    if(source.split(edit.before).length!==(edit.occurrences??1)+1)throw new Error('Unreviewed compatibility patch anchor: '+fix.path);
    source=source.replaceAll(edit.before,edit.after);
  }
  return source;
}
export const mermaidPatches = [xyPatch,{
  name:'pinned-mermaid-compatibility',
  setup(plugin){
    const paths=compatibilityFixes.map(f=>f.path.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
    plugin.onLoad({filter:new RegExp('/node_modules/(?:'+paths.join('|')+')$')},async({path})=>{
      const fix=compatibilityFixes.find(f=>path.endsWith('/node_modules/'+f.path));
      if(!fix)throw new Error('Unknown compatibility module');
      return {contents:patchCompatibility(await readFile(path,'utf8'),fix),loader:'js'};
    });
  }
}];
