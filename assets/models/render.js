// Trusted rendering for registry models. All text is inserted with textContent;
// visual renderers are fixed functions selected by identifier.
import { formatOutput, resolveParams, resolveInputs, inputProblem } from './registry.js';
import { toSubscript, ATOMIC_WEIGHT_SOURCE } from './chemistry.js';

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
  // Composition of a written formula: proportions only, never molecular geometry.
  composition(spec) {
    const box = el('div', null, 'composition');
    const formula = el('p', null, 'formula');
    const arithmetic = el('p', null, 'arithmetic');
    const bar = el('div', null, 'composition-bar');
    bar.setAttribute('role', 'img');
    const dots = el('div', null, 'composition-dots');
    dots.setAttribute('aria-hidden', 'true');
    const legend = el('p', null, 'composition-legend');
    const tableWrap = el('div', null, 'tablewrap');
    const caption = el('p', 'Composition diagram: one mark per atom counted from the written formula, grouped by element. It shows proportions, not molecular geometry or an observation of a molecule.', 'muted');
    box.append(formula, arithmetic, bar, legend, dots, tableWrap, caption);
    const hue = (i) => ['var(--green)', 'var(--pink)', '#d08a1e', '#2f8f83', '#5b6cd9', '#8a6d3b', '#8c8c8c'][i % 7];
    return {
      svg: box,
      update(_, out, detail, inputs) {
        const sub = inputs.substance ? `${inputs.substance}: ` : '';
        formula.replaceChildren(el('span', sub, 'muted'), el('strong', toSubscript(detail.formula)));
        arithmetic.textContent = `Atoms: ${detail.detail.map((e) => e.count).join(' + ')} = ${detail.totalAtoms}`;
        bar.replaceChildren(...detail.detail.map((e, i) => { const s = el('span'); s.style.flexGrow = String(e.count); s.style.background = hue(i); s.title = `${e.symbol}: ${e.count}`; return s; }));
        legend.replaceChildren(...detail.detail.map((e, i) => { const k = el('span', null, 'legend-item'); const sw = el('span', null, 'swatch'); sw.style.background = hue(i); k.append(sw, document.createTextNode(`${e.symbol} ${e.count}`)); return k; }));
        bar.setAttribute('aria-label', 'Atom proportions: ' + detail.detail.map((e) => `${e.name} ${(100 * e.atomFraction).toFixed(1)}%`).join(', '));
        dots.replaceChildren();
        if (detail.totalAtoms <= 300) detail.detail.forEach((e, i) => { for (let k = 0; k < e.count; k++) { const d = el('span'); d.style.background = hue(i); d.title = e.symbol; dots.append(d); } });
        const t = el('table');
        const hr = el('tr');
        for (const h of ['Symbol', 'Element', 'Atoms', 'Share of atoms', 'Share of mass']) { const th = el('th', h); th.scope = 'col'; hr.append(th); }
        const thead = el('thead'); thead.append(hr);
        const tb = el('tbody');
        for (const e of detail.detail) {
          const tr = el('tr');
          tr.append(el('td', e.symbol), el('td', e.name), el('td', String(e.count)), el('td', `${(100 * e.atomFraction).toFixed(2)}%`),
            el('td', Number.isFinite(e.massFraction) ? `${(100 * e.massFraction).toFixed(2)}%` : 'unavailable'));
          tb.append(tr);
        }
        t.append(thead, tb);
        tableWrap.replaceChildren(t);
        tableWrap.tabIndex = 0; tableWrap.setAttribute('role', 'region'); tableWrap.setAttribute('aria-label', 'Element counts table');
        if (Number.isFinite(detail.molarMass)) {
          caption.dataset.source = ATOMIC_WEIGHT_SOURCE.url;
          caption.textContent = `Composition diagram: one mark per atom counted from the written formula. It shows proportions, not molecular geometry or an observation of a molecule. Molar mass ${detail.molarMass.toFixed(2)} ± ${detail.molarMassUncertainty.toFixed(2)} g/mol from CIAAW abridged standard atomic weights (${ATOMIC_WEIGHT_SOURCE.basis}).`;
        }
      },
    };
  },
  // Named quantities and units around a proportional conversion.
  conversion(spec) {
    const box = el('div', null, 'conversion');
    const forward = el('p', null, 'conversion-line');
    const inverse = el('p', null, 'conversion-line');
    const source = el('p', null, 'muted');
    box.append(forward, inverse, source);
    const fmt = (v) => (Number.isFinite(v) ? Number(v.toPrecision(4)).toString() : 'unavailable');
    return {
      svg: box,
      update(values, out, detail, inputs) {
        if (spec.kernel === 'mass-molar-concentration@1') {
          forward.textContent = `${fmt(values.massConcentration)} ng/dL of ${inputs.substance} → ${fmt(out.molarConcentration)} nmol/L`;
          inverse.textContent = `General relationship c = ρ/M; substance-specific M = ${values.molarMass} g/mol, so 1 ng/dL = ${fmt(out.factor)} nmol/L and 1 nmol/L = ${fmt(out.inverseFactor)} ng/dL.`;
          source.textContent = 'Unit arithmetic only, with no medical interpretation. Slider and field values are illustrative, not measurements.';
        } else {
          forward.textContent = `${fmt(values.value)} ${inputs.fromUnit} (${inputs.fromQuantity}) = ${fmt(out.converted)} ${inputs.toUnit} (${inputs.toQuantity})`;
          inverse.textContent = `Inverse: ${fmt(values.value)} ${inputs.toUnit} = ${fmt(out.inverse)} ${inputs.fromUnit} · factor f = ${values.factor}, 1/f = ${fmt(out.inverseFactor)}`;
          source.textContent = `Factor source: ${inputs.factorSource} Results shown to 4 significant figures.`;
        }
      },
    };
  },
  // #flicker — static graph matching the published page (fixed axes, no animation).
  sinusoid(spec, registry) {
    const { svg, shape } = svgRoot('0 0 340 220', 'Static graph of relative light intensity over two seconds');
    for (const y of [0, 0.5, 1, 1.5, 2]) {
      shape('line', { x1: 36, x2: 326, y1: 180 - y * 80, y2: 180 - y * 80, stroke: 'currentColor', 'stroke-opacity': '.12' });
      shape('text', { x: 29, y: 184 - y * 80, fill: 'currentColor', 'font-size': 10, 'text-anchor': 'end' }, y.toFixed(1));
    }
    for (const t of [0, 0.5, 1, 1.5, 2]) {
      shape('line', { x1: 36 + t * 145, x2: 36 + t * 145, y1: 20, y2: 180, stroke: 'currentColor', 'stroke-opacity': '.1' });
      shape('text', { x: 36 + t * 145, y: 195, fill: 'currentColor', 'font-size': 10, 'text-anchor': 'middle' }, String(t));
    }
    shape('path', { d: 'M36 100 H326', stroke: 'currentColor', 'stroke-opacity': '.6', 'stroke-dasharray': '5 4', fill: 'none' });
    const curve = shape('path', { stroke: PURPLE, 'stroke-width': 2.5, fill: 'none', 'stroke-linejoin': 'round' });
    shape('text', { x: 36, y: 12, fill: 'currentColor', 'font-size': 11 }, 'Relative intensity');
    shape('text', { x: 181, y: 215, fill: 'currentColor', 'font-size': 11, 'text-anchor': 'middle' }, 'Time (seconds)');
    const box = el('div');
    const legend = el('p', 'Purple: instantaneous intensity · Dashed: mean intensity', 'muted');
    const constant = el('p', null, 'muted');
    box.append(svg, legend, constant);
    return {
      svg: box,
      update(values) {
        curve.setAttribute('d', registry.sample(spec.id, values).map(([t, y], i) => `${i ? 'L' : 'M'}${(36 + 145 * t).toFixed(1)} ${(180 - 80 * y).toFixed(1)}`).join(' '));
        constant.textContent = values.depth === 0 ? 'At a = 0 the intensity is constant; the period describes the underlying sinusoid only.' : '';
      },
    };
  },
  'paired-orbit'(spec, registry) {
    const {svg,shape}=svgRoot("0 0 340 218","Two logistic map trajectories over thirty discrete iterations");
    
const X=n=>36+290*n/30,Y=v=>160-140*v;
for(const v of [0,.25,.5,.75,1]){shape("line",{x1:X(0),x2:X(30),y1:Y(v),y2:Y(v),stroke:"currentColor","stroke-opacity":".15"});shape("text",{x:30,y:Y(v)+3,"text-anchor":"end","font-size":10,fill:"currentColor"},String(v));}
for(const n of [0,5,10,15,20,25,30])shape("text",{x:X(n),y:175,"text-anchor":"middle","font-size":10,fill:"currentColor"},String(n));
shape("text",{x:181,y:190,"text-anchor":"middle","font-size":10,fill:"currentColor"},"Iteration n");
shape("line",{x1:36,x2:54,y1:205,y2:205,stroke:"#a477d4","stroke-width":2.5});shape("text",{x:60,y:208,"font-size":10,fill:"currentColor"},"A (0.2)");
shape("line",{x1:154,x2:172,y1:205,y2:205,stroke:"#299b86","stroke-width":2.5,"stroke-dasharray":"4 2"});shape("text",{x:178,y:208,"font-size":10,fill:"currentColor"},"B (0.2 + δ)");
const curves=[shape("path",{fill:"none",stroke:"#a477d4","stroke-width":2.5}),shape("path",{fill:"none",stroke:"#299b86","stroke-width":2,"stroke-dasharray":"4 2"})];
const markers=[shape("circle",{r:4.5,fill:"#a477d4",stroke:"currentColor"}),shape("circle",{r:3,fill:"#299b86",stroke:"currentColor"})];
const cursor=shape("line",{y1:Y(1),y2:Y(0),stroke:"currentColor","stroke-opacity":".45","stroke-dasharray":"3 3"});
function draw(points,iteration){for(const [i,key] of ["first","second"].entries()){curves[i].setAttribute("d",points.map((v,n)=>(n?"L":"M")+X(n)+" "+Y(v[key])).join(" "));markers[i].setAttribute("cx",X(iteration));markers[i].setAttribute("cy",Y(points[iteration][key]));}cursor.setAttribute("x1",X(iteration));cursor.setAttribute("x2",X(iteration));}

    return {svg,update(values){const points=Array.from({length:31},(_,iteration)=>registry.compute(spec.id,{...values,iteration}));draw(points,values.iteration);}};
  },
  'sound-pressure-level'(spec, registry) {
    const {svg,shape}=svgRoot("0 0 340 220","Sound pressure level from 100 to 1000 micropascals and 10 to 35 decibels");
    const X=v=>44+278*(v-100)/900,Y=v=>174-144*(v-10)/25;
    for(const v of [10,15,20,25,30,35]){shape("line",{x1:X(100),x2:X(1000),y1:Y(v),y2:Y(v),stroke:"currentColor","stroke-opacity":".15"});shape("text",{x:38,y:Y(v)+3,"text-anchor":"end","font-size":10,fill:"currentColor"},String(v));}
    for(const v of [100,350,600,850,1000]){shape("line",{x1:X(v),x2:X(v),y1:Y(10),y2:Y(35),stroke:"currentColor","stroke-opacity":".1"});shape("text",{x:X(v),y:190,"text-anchor":"middle","font-size":10,fill:"currentColor"},String(v));}
    shape("path",{d:"M44 30 V174 H322",fill:"none",stroke:"currentColor","stroke-opacity":".65"});
    shape("text",{x:44,y:16,"font-size":11,fill:"currentColor"},"Sound pressure level (dB)");
    shape("text",{x:183,y:211,"text-anchor":"middle","font-size":11,fill:"currentColor"},"RMS acoustic pressure (µPa)");
    const level=pressure=>registry.compute(spec.id,{pressure}).level;
    shape("path",{d:Array.from({length:91},(_,i)=>{const v=100+10*i;return (i?"L":"M")+X(v)+" "+Y(level(v))}).join(" "),fill:"none",stroke:PURPLE,"stroke-width":2.5});
    const marker=shape("circle",{r:4.5,fill:PURPLE,stroke:"currentColor"});
    return {svg,update({pressure},detail){marker.setAttribute("cx",X(pressure));marker.setAttribute("cy",Y(detail.level));}};
  },
  generic: () => null,
};

let uid = 0;

const decimals = (p) => (p.integer ? 0 : Math.min(3, Math.max(0, Math.ceil(-Math.log10(p.step) - 1e-9))));

/**
 * Render an interactive panel for a registered model into container.
 * options.params / options.inputs: initial values, validated against the spec
 * (invalid values fall back to defaults; options.onInvalid receives the reason).
 */
export function renderModel(registry, key, container, options = {}) {
  const spec = registry.resolve(key);
  if (!spec) return false;
  const wrap = el('div', null, 'model');
  wrap.dataset.model = spec.id;
  const visual = (VISUALS[spec.renderer] || VISUALS.generic)(spec, registry);
  if (visual) wrap.append(visual.svg);

  let values = Object.fromEntries(spec.parameters.map((p) => [p.id, p.default]));
  try { values = resolveParams(spec, options.params || {}); } catch (e) { options.onInvalid?.(e.message); }
  let inputs = resolveInputs(spec).values;
  try { inputs = resolveInputs(spec, options.inputs || {}).values; } catch (e) { options.onInvalid?.(e.message); }

  for (const d of (spec.inputs || []).filter((d) => d.kind === 'chemical-formula')) {
    const id = `m${++uid}-${d.id}`;
    const row = el('div', null, 'model-control model-text');
    const label = el('label', d.label);
    label.htmlFor = id;
    const input = el('input');
    Object.assign(input, { type: 'text', id, value: inputs[d.id], autocomplete: 'off', spellcheck: false, maxLength: 60 });
    input.setAttribute('autocapitalize', 'none');
    input.dataset.input = d.id;
    const err = el('p', null, 'field-error');
    err.id = `${id}-error`; err.hidden = true; err.setAttribute('role', 'alert');
    input.setAttribute('aria-describedby', err.id);
    if (d.examples?.length) {
      const list = el('datalist'); list.id = `${id}-examples`;
      d.examples.forEach((x) => { const o = el('option'); o.value = x; list.append(o); });
      input.setAttribute('list', list.id);
      row.append(list);
    }
    const apply = () => {
      const problem = inputProblem(d, input.value);
      if (problem) { err.textContent = problem; err.hidden = false; input.setAttribute('aria-invalid', 'true'); return; }
      err.hidden = true; input.removeAttribute('aria-invalid');
      inputs = { ...inputs, [d.id]: input.value.trim() };
      if (d.id === 'formula' && inputs.substance && inputs.formula !== options.inputs?.formula) inputs.substance = 'your formula';
      update();
    };
    input.addEventListener('change', apply);
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); apply(); } });
    row.append(label, input, err);
    wrap.append(row);
  }

  const counts = [];
  for (const p of spec.parameters.filter((p) => p.interactive)) {
    const id = `m${++uid}-${p.id}`;
    const row = el('div', null, 'model-control');
    const label = el('label', `${p.label}${p.unit ? ` (${p.unit})` : ''}`);
    label.htmlFor = id;
    const input = el('input');
    const number = p.control === 'number';
    Object.assign(input, { type: number ? 'number' : 'range', id, min: p.min, max: p.max, step: p.step, value: values[p.id] });
    if (number) input.setAttribute('inputmode', 'decimal');
    input.dataset.param = p.id;
    row.append(label, input);
    if (!number) { const count = el('output', null, 'model-value'); count.htmlFor = id; counts.push([p, count]); row.append(count); }
    const err = el('p', null, 'field-error'); err.hidden = true; err.setAttribute('role', 'alert');
    input.addEventListener('input', () => {
      const v = Number(input.value);
      if (input.value === '' || !Number.isFinite(v) || v < p.min || v > p.max) {
        err.textContent = `Enter a number from ${p.min} to ${p.max}.`; err.hidden = false; input.setAttribute('aria-invalid', 'true'); return;
      }
      err.hidden = true; input.removeAttribute('aria-invalid');
      values[p.id] = v; update();
    });
    row.append(err);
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
    const detail = registry.computeDetail(spec.id, values, inputs);
    for (const [p, c] of counts) c.textContent = values[p.id].toFixed(decimals(p));
    for (const [o, dd] of fields) { dd.textContent = formatOutput(o, detail[o.id]); if (spec.id === 'bragg-reflection' && o.id === 'wavelength') { const l=detail.wavelength; dd.textContent += ' · '+(l<380?'Ultraviolet':l<450?'Violet':l<495?'Blue':l<570?'Green':l<590?'Yellow':l<620?'Orange':l<=750?'Red':'Near infrared'); } if (spec.id === 'wave-interference' && o.id === 'amplitude') dd.textContent += ' · ' + (detail.amplitude === 0 ? '−∞' : (20*Math.log10(detail.amplitude)).toFixed(2)) + ' dB relative'; }
    visual?.update(values, detail, detail, inputs);
  }
  update();
  container.append(wrap);
  return true;
}
