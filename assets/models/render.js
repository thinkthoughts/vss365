// Trusted rendering for registry models. All text is inserted with textContent;
// visual renderers are fixed functions selected by identifier.
import { formatOutput, resolveParams } from './registry.js';

const SVG = 'http://www.w3.org/2000/svg';
const PURPLE = '#A477D4';

function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}

function svgRoot(viewBox, label) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('width', '100%');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.classList.add('model-svg');
  const shape = (tag, attrs, text) => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    if (text !== undefined) e.textContent = text;
    svg.append(e);
    return e;
  };
  return { svg, shape };
}

// Visuals mirror the published-page figures in /assets/research.js.
const VISUALS = {
  'bent-path'(spec) {
    const { svg, shape } = svgRoot('0 0 340 210', 'Two-segment path compared with a straight reference line');
    for (let i = 0; i <= 10; i++) shape('line', { x1: 30 + i * 28, x2: 30 + i * 28, y1: 12, y2: 180, stroke: 'currentColor', 'stroke-opacity': '.09' });
    for (let i = 0; i <= 6; i++) shape('line', { x1: 30, x2: 310, y1: 12 + i * 28, y2: 12 + i * 28, stroke: 'currentColor', 'stroke-opacity': '.09' });
    shape('path', { d: 'M30 180 H310', stroke: 'currentColor', 'stroke-opacity': '.5', 'stroke-dasharray': '5 4', 'stroke-width': 2, fill: 'none' });
    const bent = shape('path', { stroke: PURPLE, 'stroke-width': 3, 'stroke-linejoin': 'round', fill: 'none' });
    const height = shape('path', { stroke: PURPLE, 'stroke-dasharray': '4 4', fill: 'none' });
    for (const x of [30, 310]) shape('circle', { cx: x, cy: 180, r: 4, fill: 'currentColor' });
    const point = shape('circle', { cx: 170, r: 5, fill: PURPLE });
    for (const [x, t] of [[30, 'A'], [100, '5'], [240, '5'], [310, 'B']]) shape('text', { x, y: 200, 'text-anchor': 'middle', 'font-size': 12, fill: 'currentColor' }, t);
    const note = shape('text', { x: 182, 'font-size': 12, fill: 'currentColor' });
    return {
      svg,
      update({ h }) {
        const y = 180 - 28 * h;
        bent.setAttribute('d', `M30 180 L170 ${y} L310 180`);
        height.setAttribute('d', `M170 180 V${y}`);
        point.setAttribute('cy', y);
        note.setAttribute('y', Math.max(15, 170 - 14 * h));
        note.textContent = 'h = ' + h.toFixed(1);
      },
    };
  },
  attenuation() {
    const { svg, shape } = svgRoot('0 0 340 185', 'Illustrative incident and attenuated light');
    shape('rect', { x: 5, y: 5, width: 330, height: 175, rx: 8, fill: '#10101D' });
    const transmitted = [];
    for (const [x, y, r] of [[26, 25, 2], [49, 65, 3], [25, 124, 2], [66, 150, 2], [93, 30, 2], [89, 98, 5], [111, 142, 2]]) {
      shape('circle', { cx: x, cy: y, r, fill: '#EAD9FF' });
      transmitted.push(shape('circle', { cx: x + 200, cy: y, r, fill: '#EAD9FF' }));
    }
    const veil = shape('rect', { x: 133, y: 12, width: 74, height: 142, rx: 3, fill: PURPLE, stroke: PURPLE });
    for (const y of [45, 80, 115]) {
      shape('line', { x1: 110, x2: 133, y1: y, y2: y, stroke: '#F2DC9B', 'stroke-width': 2 });
      transmitted.push(shape('line', { x1: 207, x2: 230, y1: y, y2: y, stroke: '#F2DC9B', 'stroke-width': 2 }));
    }
    for (const [x, t] of [[69, 'Incident light'], [170, 'Veil'], [274, 'Transmitted light']]) shape('text', { x, y: 172, 'text-anchor': 'middle', 'font-size': 11, fill: '#E8E0F0' }, t);
    return {
      svg,
      update(_, out) {
        const T = out.transmission;
        for (const e of transmitted) e.setAttribute('opacity', String(T));
        veil.setAttribute('fill-opacity', String(0.08 + 0.85 * (1 - T)));
      },
    };
  },
  'signal-noise'() {
    const { svg, shape } = svgRoot('0 0 340 150', 'Constant signal with noise band narrowing as measurements are averaged');
    shape('line', { x1: 20, x2: 320, y1: 75, y2: 75, stroke: PURPLE, 'stroke-width': 3 });
    const band = shape('rect', { x: 20, width: 300, fill: PURPLE, 'fill-opacity': '.18' });
    shape('text', { x: 24, y: 140, 'font-size': 11, fill: 'currentColor' }, 'Band: ±1 standard error of the mean (relative to one measurement)');
    return {
      svg,
      update(_, out) {
        const half = 55 * out.relativeNoise;
        band.setAttribute('y', 75 - half);
        band.setAttribute('height', 2 * half);
      },
    };
  },
  plot(spec, registry) {
    const { svg, shape } = svgRoot('0 0 340 200', `Graph of ${spec.title}`);
    const L = 40, R = 325, T = 12, B = 170;
    const axisX = shape('line', { x1: L, x2: R, stroke: 'currentColor', 'stroke-opacity': '.35' });
    const axisY = shape('line', { y1: T, y2: B, stroke: 'currentColor', 'stroke-opacity': '.35' });
    shape('rect', { x: L, y: T, width: R - L, height: B - T, fill: 'none', stroke: 'currentColor', 'stroke-opacity': '.15' });
    const curve = shape('polyline', { fill: 'none', stroke: PURPLE, 'stroke-width': 2.5, 'stroke-linejoin': 'round' });
    const marker = shape('circle', { r: 5, fill: PURPLE });
    const xLabel = shape('text', { x: (L + R) / 2, y: 194, 'text-anchor': 'middle', 'font-size': 11, fill: 'currentColor' });
    const yHi = shape('text', { x: L - 4, y: T + 9, 'text-anchor': 'end', 'font-size': 10, fill: 'currentColor' });
    const yLo = shape('text', { x: L - 4, y: B, 'text-anchor': 'end', 'font-size': 10, fill: 'currentColor' });
    const xParam = spec.parameters.find((p) => p.id === spec.plot.x);
    const yOut = spec.outputs.find((o) => o.id === spec.plot.y);
    xLabel.textContent = `${xParam.label} → ${yOut.label}`;
    const short = (v) => (Math.abs(v) >= 1000 || (Math.abs(v) < 0.01 && v !== 0) ? v.toExponential(1) : String(Number(v.toFixed(2))));
    return {
      svg,
      update(values) {
        const pts = registry.sample(spec.id, values);
        if (!pts.length) return;
        const ys = pts.map((p) => p[1]);
        let lo = Math.min(0, ...ys), hi = Math.max(0, ...ys);
        if (hi === lo) hi = lo + 1;
        const { from, to } = spec.plot;
        const sx = (x) => L + ((x - from) / (to - from)) * (R - L);
        const sy = (y) => B - ((y - lo) / (hi - lo)) * (B - T);
        curve.setAttribute('points', pts.map(([x, y]) => `${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join(' '));
        const y0 = sy(0), x0 = from <= 0 && to >= 0 ? sx(0) : L;
        axisX.setAttribute('y1', y0); axisX.setAttribute('y2', y0);
        axisY.setAttribute('x1', x0); axisY.setAttribute('x2', x0);
        yHi.textContent = short(hi); yLo.textContent = short(lo);
        const xv = Math.min(to, Math.max(from, values[spec.plot.x]));
        const yv = registry.compute(spec.id, { ...values, [spec.plot.x]: xv })[spec.plot.y];
        marker.setAttribute('cx', sx(xv)); marker.setAttribute('cy', sy(yv));
      },
    };
  },
  reflection(spec) {
    const { svg, shape } = svgRoot('0 0 340 190', 'Incident and reflected rays at a mirror');
    shape('rect', { x: 20, y: 160, width: 300, height: 10, fill: 'currentColor', 'fill-opacity': '.25' });
    shape('line', { x1: 170, x2: 170, y1: 20, y2: 160, stroke: 'currentColor', 'stroke-dasharray': '4 4', 'stroke-opacity': '.5' });
    const inc = shape('line', { x2: 170, y2: 160, stroke: '#F2B84B', 'stroke-width': 3 });
    const ref = shape('line', { x1: 170, y1: 160, stroke: PURPLE, 'stroke-width': 3 });
    shape('text', { x: 174, y: 30, 'font-size': 11, fill: 'currentColor' }, 'normal');
    return {
      svg,
      update({ incidenceDeg }) {
        const a = (incidenceDeg * Math.PI) / 180, r = 135;
        inc.setAttribute('x1', 170 - r * Math.sin(a)); inc.setAttribute('y1', 160 - r * Math.cos(a));
        ref.setAttribute('x2', 170 + r * Math.sin(a)); ref.setAttribute('y2', 160 - r * Math.cos(a));
      },
    };
  },
  rotation() {
    const { svg, shape } = svgRoot('0 0 220 220', 'Point rotated about the origin');
    shape('line', { x1: 10, x2: 210, y1: 110, y2: 110, stroke: 'currentColor', 'stroke-opacity': '.3' });
    shape('line', { x1: 110, x2: 110, y1: 10, y2: 210, stroke: 'currentColor', 'stroke-opacity': '.3' });
    const circle = shape('circle', { cx: 110, cy: 110, fill: 'none', stroke: 'currentColor', 'stroke-opacity': '.2', 'stroke-dasharray': '3 3' });
    const start = shape('line', { x1: 110, y1: 110, stroke: 'currentColor', 'stroke-opacity': '.5', 'stroke-width': 2 });
    const end = shape('line', { x1: 110, y1: 110, stroke: PURPLE, 'stroke-width': 3 });
    const dot = shape('circle', { r: 5, fill: PURPLE });
    const k = 18;
    return {
      svg,
      update({ x0, y0 }, out) {
        circle.setAttribute('r', out.radius * k);
        start.setAttribute('x2', 110 + x0 * k); start.setAttribute('y2', 110 - y0 * k);
        end.setAttribute('x2', 110 + out.x * k); end.setAttribute('y2', 110 - out.y * k);
        dot.setAttribute('cx', 110 + out.x * k); dot.setAttribute('cy', 110 - out.y * k);
      },
    };
  },
  generic: () => null,
};

let uid = 0;

const decimals = (p) => (p.integer ? 0 : Math.min(3, Math.max(0, Math.ceil(-Math.log10(p.step) - 1e-9))));

/**
 * Render an interactive panel for a registered model into container.
 * options.params: initial values (validated against the spec; invalid values are ignored).
 */
export function renderModel(registry, key, container, options = {}) {
  const spec = registry.resolve(key);
  if (!spec) return false;
  const wrap = el('div', null, 'model');
  wrap.dataset.model = spec.id;
  const visual = (VISUALS[spec.renderer] || VISUALS.generic)(spec, registry);
  if (visual) wrap.append(visual.svg);

  let values = Object.fromEntries(spec.parameters.map((p) => [p.id, p.default]));
  try { values = resolveParams(spec, options.params || {}); } catch { /* keep defaults */ }
  const counts = [];
  for (const p of spec.parameters.filter((p) => p.interactive)) {
    const id = `m${++uid}-${p.id}`;
    const row = el('div', null, 'model-control');
    const label = el('label', `${p.label}${p.unit ? ` (${p.unit})` : ''}`);
    label.htmlFor = id;
    const input = el('input');
    Object.assign(input, { type: 'range', id, min: p.min, max: p.max, step: p.step, value: values[p.id] });
    input.dataset.param = p.id;
    const count = el('output', null, 'model-value');
    count.htmlFor = id;
    counts.push([p, count]);
    input.addEventListener('input', () => { values[p.id] = Number(input.value); update(); });
    row.append(label, input, count);
    wrap.append(row);
  }
  const results = el('dl', null, 'model-outputs');
  results.setAttribute('aria-live', 'polite');
  const fields = spec.outputs.map((o) => {
    const box = el('div');
    const dd = el('dd');
    dd.dataset.output = o.id;
    box.append(el('dt', o.label), dd);
    results.append(box);
    return [o, dd];
  });
  wrap.append(results);

  const details = el('details', null, 'model-spec');
  details.append(el('summary', `Model specification · ${spec.id} v${spec.version}`));
  const list = (title, items) => { details.append(el('h4', title)); const ul = el('ul'); items.forEach((t) => ul.append(el('li', t))); details.append(ul); };
  list('Assumptions', spec.assumptions);
  list('Limitations', spec.limitations);
  details.append(el('p', `Claim kind: ${spec.claimKind.replace('-', ' ')}. Outputs describe the written model; physical records come from measurement.`, 'muted'));
  wrap.append(details);

  function update() {
    const out = registry.compute(spec.id, values);
    for (const [p, c] of counts) c.textContent = values[p.id].toFixed(decimals(p));
    for (const [o, dd] of fields) dd.textContent = formatOutput(o, out[o.id]);
    visual?.update(values, out);
  }
  update();
  container.append(wrap);
  return true;
}
