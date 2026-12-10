// Trusted numerical kernels for vss365 interactive models.
// Each kernel is a pure function of validated numeric parameters.
// Model specifications (JSON data) select a kernel by identifier; specifications
// carry no executable code.

/** signal-detection@1 — standard error of the mean of n independent measurements. */
function signalDetection({ sigma, n }) {
  const root = Math.sqrt(n);
  return {
    standardError: sigma / root,
    relativeNoise: 1 / root,
    snrGain: root,
  };
}

/** geometric-deviation@1 — two-segment path from A=(0,0) through P=(a,h) to B=(2a,0). */
function geometricDeviation({ halfSpan, h }) {
  const straight = 2 * halfSpan;
  const length = 2 * Math.hypot(halfSpan, h);
  return {
    straight,
    length,
    additional: length - straight,
    relativeIncrease: length / straight - 1,
  };
}

/** exponential-attenuation@1 — idealized Beer–Lambert direct-beam transmission. */
function exponentialAttenuation({ tau, incident }) {
  const transmission = Math.exp(-tau);
  return {
    transmission,
    removed: 1 - transmission,
    transmitted: incident * transmission,
  };
}

export const KERNELS = Object.freeze({
  'signal-detection@1': signalDetection,
  'geometric-deviation@1': geometricDeviation,
  'exponential-attenuation@1': exponentialAttenuation,
});
