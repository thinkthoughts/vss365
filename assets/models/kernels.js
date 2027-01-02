// vss365 shared mathematical model library — the one authoritative implementation
// of each calculation, used by the website (/assets/research.js) and the app.
//
// A kernel is a pure function of validated numeric parameters. Model
// specifications (JSON data in ./specs/) select a kernel by identifier and can
// carry no code. To add a model: add a kernel here, add a spec JSON, list it
// in specs/index.json, and add numerical tests in tests/app/models.test.mjs.

import { molarMass, ELEMENTS } from './chemistry.js';

const ELEMENT_WEIGHT = (symbol) => ELEMENTS[symbol].atomicWeight;

const DEG = Math.PI / 180;

/** Error function, Abramowitz & Stegun 7.1.26 (|error| < 1.5e-7). */
export function erf(x) {
  const s = Math.sign(x), a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}

// inputs: named non-numeric inputs (validated by the registry before compute).
const kernel = (params, outputs, compute, inputs = []) => Object.freeze({ params: Object.freeze(params), outputs: Object.freeze(outputs), inputs: Object.freeze(inputs), compute });

export const KERNELS = Object.freeze({
  // #glimmer — standard error of the mean of n independent measurements.
  'signal-detection@1': kernel(['sigma', 'n'], ['standardError', 'relativeNoise', 'snrGain'], ({ sigma, n }) => {
    const root = Math.sqrt(n);
    return { standardError: sigma / root, relativeNoise: 1 / root, snrGain: root };
  }),

  // #crooked — two-segment path A=(0,0) → P=(a,h) → B=(2a,0).
  'geometric-deviation@1': kernel(['halfSpan', 'h'], ['straight', 'length', 'additional', 'relativeIncrease'], ({ halfSpan, h }) => {
    const straight = 2 * halfSpan;
    const length = 2 * Math.hypot(halfSpan, h);
    return { straight, length, additional: length - straight, relativeIncrease: length / straight - 1 };
  }),

  // #veil — idealized Beer–Lambert direct-beam transmission.
  'exponential-attenuation@1': kernel(['tau', 'incident'], ['transmission', 'removed', 'transmitted'], ({ tau, incident }) => {
    const transmission = Math.exp(-tau);
    return { transmission, removed: 1 - transmission, transmitted: incident * transmission };
  }),

  // y = m x + b
  'linear-relationship@1': kernel(['m', 'b', 'x'], ['y', 'slope'], ({ m, b, x }) => ({ y: m * x + b, slope: m })),

  // N(t) = N0 e^{k t}; growth for k > 0, decay for k < 0.
  'exponential-change@1': kernel(['n0', 'k', 't'], ['n', 'ratio'], ({ n0, k, t }) => {
    const ratio = Math.exp(k * t);
    return { n: n0 * ratio, ratio };
  }),

  // x(t) = A cos(2π f t + φ)
  'oscillation@1': kernel(['amplitude', 'frequency', 'phaseDeg', 't'], ['x', 'period', 'angularFrequency'], ({ amplitude, frequency, phaseDeg, t }) => ({
    x: amplitude * Math.cos(2 * Math.PI * frequency * t + phaseDeg * DEG),
    period: 1 / frequency,
    angularFrequency: 2 * Math.PI * frequency,
  })),

  // Normal distribution N(μ, σ²)
  'normal-distribution@1': kernel(['mu', 'sigma', 'x'], ['density', 'cumulative', 'z'], ({ mu, sigma, x }) => {
    const z = (x - mu) / sigma;
    return { density: Math.exp(-0.5 * z * z) / (sigma * Math.sqrt(2 * Math.PI)), cumulative: 0.5 * (1 + erf(z / Math.SQRT2)), z };
  }),

  // Law of reflection, angles from the surface normal.
  'reflection@1': kernel(['incidenceDeg'], ['reflectionDeg', 'deviationDeg'], ({ incidenceDeg }) => ({
    reflectionDeg: incidenceDeg,
    deviationDeg: 180 - 2 * incidenceDeg,
  })),

  // I = P / (4π r²), isotropic point source.
  'inverse-square@1': kernel(['power', 'r'], ['intensity', 'relativeToUnit'], ({ power, r }) => ({
    intensity: power / (4 * Math.PI * r * r),
    relativeToUnit: 1 / (r * r),
  })),

  // a : b scaled by s keeps the ratio a/b.
  'ratio-scaling@1': kernel(['a', 'b', 'scale'], ['scaledA', 'scaledB', 'ratio'], ({ a, b, scale }) => ({
    scaledA: a * scale,
    scaledB: b * scale,
    ratio: a / b,
  })),

  // Rotation of (x0, y0) about the origin by θ.
  'rotation@1': kernel(['x0', 'y0', 'angleDeg'], ['x', 'y', 'radius'], ({ x0, y0, angleDeg }) => {
    const c = Math.cos(angleDeg * DEG), s = Math.sin(angleDeg * DEG);
    return { x: x0 * c - y0 * s, y: x0 * s + y0 * c, radius: Math.hypot(x0, y0) };
  }),
  // Composition of a written chemical formula (counting atoms; not molecular geometry).
  // inputs.formula arrives already parsed by the registry (chemistry.parseFormula).
  'molecular-composition@1': kernel([], ['totalAtoms', 'distinctElements', 'molarMass'], (_, { formula }) => {
    const mm = molarMass(formula);
    const detail = formula.elements.map((e) => ({
      ...e,
      atomFraction: e.count / formula.total,
      massFraction: Number.isFinite(mm.value) ? (e.count * ELEMENT_WEIGHT(e.symbol)) / mm.value : NaN,
    }));
    return { totalAtoms: formula.total, distinctElements: formula.elements.length, molarMass: mm.value, molarMassUncertainty: mm.uncertainty, detail, formula: formula.formula };
  }, ['formula', 'substance']),

  // y = f × x between two named quantities; inverse x = y / f.
  'unit-conversion@1': kernel(['value', 'factor'], ['converted', 'inverse', 'inverseFactor'], ({ value, factor }) => ({
    converted: value * factor,
    inverse: value / factor,
    inverseFactor: 1 / factor,
  }), ['fromQuantity', 'fromUnit', 'toQuantity', 'toUnit', 'factorSource']),

  // c = ρ / M with units: c [nmol/L] = ρ [ng/dL] × 10 / M [g/mol].
  'mass-molar-concentration@1': kernel(['massConcentration', 'molarMass'], ['molarConcentration', 'factor', 'inverseFactor'], ({ massConcentration, molarMass: M }) => ({
    molarConcentration: (massConcentration * 10) / M,
    factor: 10 / M,
    inverseFactor: M / 10,
  }), ['substance']),
  // #flicker — I(t)/I0 = 1 + a sin(2π f t); mean over complete cycles is 1.
  'sinusoidal-intensity@1': kernel(['frequency', 'depth', 't'], ['relativeIntensity', 'period', 'meanRelative', 'minRelative', 'maxRelative'], ({ frequency, depth, t }) => ({
    relativeIntensity: 1 + depth * Math.sin(2 * Math.PI * frequency * t),
    period: 1 / frequency,
    meanRelative: 1,
    minRelative: 1 - depth,
    maxRelative: 1 + depth,
  })),
  'gaussian-diffusion@1': kernel(['x','t','D'], ['density','sigma','peak','mass','variance'], ({x,t,D})=>{const variance=2*D*t,sigma=Math.sqrt(variance),peak=1/Math.sqrt(2*Math.PI*variance);return {density:peak*Math.exp(-x*x/(2*variance)),sigma,peak,mass:1,variance}}),
  'coating-thickness@1': kernel(['wet','solids'], ['dry','reduction','volume','retained'], ({wet,solids})=>{const dry=wet*solids/100;return {dry,reduction:wet-dry,volume:dry,retained:solids}}),
  'gaussian-blur@1': kernel(['x','sigma','distance'], ['density','first','second','ratio','strength','peaks'], ({x,sigma,distance})=>{const g=z=>Math.exp(-0.5*(z/sigma)**2)/(sigma*Math.sqrt(2*Math.PI));const first=g(x-distance/2),second=g(x+distance/2),delta=distance-2*sigma;return {density:first+second,first,second,ratio:distance/sigma,strength:2,peaks:delta>1e-10?2:1}}),
  'wave-interference@1': kernel(['phaseDeg','ratio','cycle'], ['original','added','combined','amplitude','relativeIntensity'], ({phaseDeg,ratio,cycle})=>{const phi=phaseDeg*Math.PI/180,x=2*Math.PI*cycle,original=Math.sin(x),added=phaseDeg===180?-ratio*original:ratio*Math.sin(x+phi),amplitude=phaseDeg===180?Math.abs(1-ratio):Math.hypot(1-ratio,2*Math.sqrt(ratio)*Math.cos(phi/2));return {original,added,combined:original+added,amplitude,relativeIntensity:amplitude*amplitude}}),
  'bragg-reflection@1': kernel(['spacing','index'], ['wavelength','frequency','energy'], ({spacing,index})=>{const wavelength=2*index*spacing;return {wavelength,frequency:299792.458/wavelength,energy:1239.841984/wavelength}}),
  'binary-symmetric-channel@1': kernel(['p'], ['entropy','mutual','uncertainty','accuracy'], ({p})=>{const uncertainty=p===0||p===1?0:-p*Math.log2(p)-(1-p)*Math.log2(1-p);return {entropy:1,mutual:1-uncertainty,uncertainty,accuracy:Math.max(p,1-p)}}),
  'polynomial-extrapolation@1': kernel(['n','a'], ['reference','alternative','difference'], ({n,a})=>{const difference=a*n*(n-1)*(n-2);return {reference:n,alternative:n+difference,difference}}),
  'weighted-ore-grade@1': kernel(['p'], ['grade','goldMass'], ({p})=>{const grade=100*p+(1-p);return {grade,goldMass:grade}}),
  'ideal-gas-carbon@1': kernel(['percent'], ['volume','co2Mass','carbonMass'], ({percent})=>{const x=percent/100,moles=x/(.082057366*298.15);return {volume:1000*x,co2Mass:1000*moles*44.01,carbonMass:1000*moles*12.011}}),
  'electric-field-orientation@1': kernel(['field','angleDeg'], ['difference','magnitude'], ({field,angleDeg})=>{const difference=field===0||angleDeg===90?0:-field*Math.cos(angleDeg*Math.PI/180);return {difference,magnitude:Math.abs(difference)}}),
  'surface-roughness@1': kernel(['deviation','meanHeight'], ['mean','rms','peakToValley'], ({deviation,meanHeight})=>({mean:meanHeight,rms:deviation,peakToValley:2*deviation})),
  'feedback-correction@1': kernel(['gain','iteration'], ['value','signedError','errorMagnitude','multiplier'], ({gain,iteration})=>{const multiplier=1-gain,signedError=iteration===0?1:Math.pow(multiplier,iteration);return {value:1-signedError,signedError,errorMagnitude:Math.abs(signedError),multiplier}}),
  'inverse-square-illumination@1': kernel(['distance','candles'], ['illuminance','intensity'], ({distance,candles})=>({illuminance:candles/(distance*distance),intensity:candles})),
  'thermal-equilibrium@1': kernel(['coldCapacity'], ['temperature','given','received'], ({coldCapacity})=>{const temperature=(100*40+coldCapacity*10)/(100+coldCapacity);return {temperature,given:100*(40-temperature),received:coldCapacity*(temperature-10)}}),
  'acoustic-beats@1': kernel(['difference','time'], ['secondFrequency','beatFrequency','envelope'], ({difference,time})=>({secondFrequency:220+difference,beatFrequency:difference,envelope:2*Math.abs(Math.cos(Math.PI*difference*time))})),
  'sleep-homeostasis@1': kernel(['wakeTau','time'], ['pressure','transitionPressure'], ({wakeTau,time})=>{const transitionPressure=1-.8*Math.exp(-16/wakeTau);return {pressure:time<=16?1-.8*Math.exp(-time/wakeTau):transitionPressure*Math.exp(-(time-16)/4),transitionPressure}}),
  'resource-depletion@1': kernel(['growth','harvest','initial','time'], ['stock','maxHarvest'], ({growth,harvest,initial,time})=>{let stock=initial;const n=Math.round(time*10);for(let i=0;i<n&&stock>0;i++)stock=Math.max(0,stock+.1*(growth*stock*(1-stock/100)-harvest));return {stock,maxHarvest:25*growth}}),
  'claim-support-fraction@1': kernel(['supported','unsupported'], ['fraction','total'], ({supported,unsupported})=>({fraction:supported/(supported+unsupported),total:supported+unsupported})),
  'constant-hazard-survival@1': kernel(['hazard','time'], ['survival','failure','median'], ({hazard,time})=>({survival:Math.exp(-hazard*time),failure:-Math.expm1(-hazard*time),median:Math.LN2/hazard})),
  'temporal-summation@1': kernel(['interval','pulses'], ['response','limit'], ({interval,pulses})=>{const limit=1/(-Math.expm1(-interval));return {response:-Math.expm1(-interval*pulses)*limit,limit}}),
  'logistic-map-sensitivity@1': kernel(['r','deltaTicks','iteration'], ['first','second','separation'], ({r,deltaTicks,iteration})=>{let first=.2,second=.2+deltaTicks/10000;for(let n=0;n<iteration;n++){first=r*first*(1-first);second=r*second*(1-second)}return {first,second,separation:Math.abs(first-second)}}),
  'sound-pressure-level@1': kernel(['pressure'], ['level'], ({pressure})=>({level:20*Math.log10(pressure/20)})),
});
