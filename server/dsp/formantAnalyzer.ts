import {
  DEFAULT_SPANISH_REFERENCES,
  VOWEL_LIST,
  type AnalysisSummary,
  type AudioMetadata,
  type ClassificationLabel,
  type FullAnalysisResponse,
  type VowelReference,
  type VowelStats,
  type VowelSymbol,
  type WindowAnalysis,
} from '../../src/types/acoustic.ts';

export interface AnalyzeOptions {
  windowSizeMs?: number;
  hopSizeMs?: number;
  references?: VowelReference[];
}

interface Complex {
  re: number;
  im: number;
}

interface FormantCandidate {
  freq: number;
  bandwidth: number;
}

/**
 * Remuestrea la señal usando interpolación sinc con ventana de Blackman
 * y filtro pasa-bajos anti-aliasing (análogo al paso previo de Praat To Formant (burg)).
 */
function resampleWithSinc(
  samples: Float64Array,
  sourceRate: number,
  targetRate: number
): Float64Array {
  if (Math.abs(sourceRate - targetRate) < 1 || sourceRate <= targetRate) {
    return Float64Array.from(samples);
  }

  const ratio = sourceRate / targetRate;
  const outLength = Math.max(1, Math.floor(samples.length / ratio));
  const output = new Float64Array(outLength);

  // Frecuencia de corte normalizada respecto a la tasa de entrada
  const cutoff = 0.45 * (targetRate / sourceRate);
  const halfWidth = Math.min(24, Math.max(10, Math.round(8 * ratio)));

  for (let i = 0; i < outLength; i++) {
    const center = i * ratio;
    const start = Math.max(0, Math.ceil(center - halfWidth));
    const end = Math.min(samples.length - 1, Math.floor(center + halfWidth));

    let acc = 0;
    let weightSum = 0;

    for (let j = start; j <= end; j++) {
      const dx = j - center;
      const sincArg = 2 * cutoff * dx;
      const sincVal =
        Math.abs(sincArg) < 1e-9
          ? 2 * cutoff
          : Math.sin(Math.PI * sincArg) / (Math.PI * dx);

      // Ventana de Blackman
      const norm = (dx + halfWidth) / (2 * halfWidth);
      const win =
        0.42 -
        0.5 * Math.cos(2 * Math.PI * norm) +
        0.08 * Math.cos(4 * Math.PI * norm);

      const w = sincVal * win;
      acc += samples[j] * w;
      weightSum += w;
    }

    output[i] = weightSum > 1e-12 ? acc / weightSum : 0;
  }

  return output;
}

/**
 * Estima la frecuencia fundamental F0 y grado de sonoridad (voicing)
 * mediante autocorrelación normalizada para evitar confundir F0 con F1.
 */
function estimateF0AndVoicing(
  frame: Float64Array,
  sampleRate: number
): { f0: number | null; voicingStrength: number; zcr: number } {
  const n = frame.length;
  let zeroCrossings = 0;
  for (let i = 1; i < n; i++) {
    if ((frame[i] >= 0 && frame[i - 1] < 0) || (frame[i] < 0 && frame[i - 1] >= 0)) {
      zeroCrossings++;
    }
  }
  const zcr = zeroCrossings / Math.max(1, n - 1);

  const minLag = Math.max(2, Math.floor(sampleRate / 450)); // máx 450 Hz
  const maxLag = Math.min(Math.floor(n * 0.65), Math.ceil(sampleRate / 65)); // mín 65 Hz

  if (maxLag <= minLag + 2) {
    return { f0: null, voicingStrength: 0, zcr };
  }

  const corr = new Float64Array(maxLag + 1);

  for (let lag = minLag; lag <= maxLag; lag++) {
    let num = 0;
    let e1 = 0;
    let e2 = 0;
    const limit = n - lag;
    for (let i = 0; i < limit; i++) {
      const a = frame[i];
      const b = frame[i + lag];
      num += a * b;
      e1 += a * a;
      e2 += b * b;
    }
    const denom = Math.sqrt(e1 * e2);
    corr[lag] = denom > 1e-12 ? num / denom : 0;
  }

  let bestLag = -1;
  let bestVal = -1;

  for (let lag = minLag + 1; lag < maxLag; lag++) {
    if (corr[lag] > corr[lag - 1] && corr[lag] >= corr[lag + 1]) {
      if (corr[lag] > bestVal) {
        bestVal = corr[lag];
        bestLag = lag;
      }
    }
  }

  if (bestLag < 0 || bestVal < 0.30) {
    return { f0: null, voicingStrength: Math.max(0, bestVal), zcr };
  }

  // Refinamiento parabólico del pico de autocorrelación
  const y0 = corr[bestLag - 1];
  const y1 = corr[bestLag];
  const y2 = corr[bestLag + 1];
  const denom = 2 * (y0 - 2 * y1 + y2);
  let refinedLag = bestLag;
  if (Math.abs(denom) > 1e-12) {
    const delta = (y0 - y2) / denom;
    if (Math.abs(delta) < 1) {
      refinedLag = bestLag + delta;
    }
  }

  const f0 = sampleRate / refinedLag;
  return {
    f0: f0 >= 60 && f0 <= 460 ? f0 : null,
    voicingStrength: bestVal,
    zcr,
  };
}

/**
 * Algoritmo de Burg para estimación de coeficientes LPC (Linear Predictive Coding).
 * Garantiza polos dentro del círculo unitario (filtro estable de fase mínima),
 * equivalente al método Sound_to_Formant_burg de Praat.
 */
function computeBurgLPC(frame: Float64Array, order: number): Float64Array {
  const n = frame.length;
  const a = new Float64Array(order + 1);
  a[0] = 1.0;

  let ef = Float64Array.from(frame);
  let eb = Float64Array.from(frame);

  for (let m = 1; m <= order; m++) {
    let num = 0;
    let den = 0;

    for (let i = m; i < n; i++) {
      num += ef[i] * eb[i - 1];
      den += ef[i] * ef[i] + eb[i - 1] * eb[i - 1];
    }

    if (den <= 1e-15) {
      break;
    }

    const km = (-2.0 * num) / den;
    // Estabilidad: |km| < 1
    const k = Math.max(-0.9995, Math.min(0.9995, km));

    const aPrev = Float64Array.from(a);
    a[m] = k;
    for (let j = 1; j < m; j++) {
      a[j] = aPrev[j] + k * aPrev[m - j];
    }

    const efNext = new Float64Array(n);
    const ebNext = new Float64Array(n);
    for (let i = m; i < n; i++) {
      efNext[i] = ef[i] + k * eb[i - 1];
      ebNext[i] = eb[i - 1] + k * ef[i];
    }
    ef = efNext;
    eb = ebNext;
  }

  return a;
}

/**
 * Encuentra las raíces complejas del polinomio LPC P(z) = z^p + a1*z^(p-1) + ... + ap
 * mediante el método de Aberth-Ehrlich de convergencia cúbica.
 */
function findPolynomialRoots(coeffs: Float64Array): Complex[] {
  const degree = coeffs.length - 1;
  if (degree <= 0) return [];

  const roots: Complex[] = [];
  for (let k = 0; k < degree; k++) {
    const angle = (2 * Math.PI * k) / degree + 0.137;
    const radius = 0.85 + 0.08 * Math.sin(k * 1.7);
    roots.push({
      re: radius * Math.cos(angle),
      im: radius * Math.sin(angle),
    });
  }

  const maxIter = 45;
  const tol = 1e-11;

  for (let iter = 0; iter < maxIter; iter++) {
    let maxStep = 0;

    for (let i = 0; i < degree; i++) {
      const z = roots[i];

      // Evaluar P(z) y P'(z) mediante Horner
      let pRe = coeffs[0];
      let pIm = 0;
      let dpRe = 0;
      let dpIm = 0;

      for (let k = 1; k <= degree; k++) {
        // dp = dp * z + p
        const nextDpRe = dpRe * z.re - dpIm * z.im + pRe;
        const nextDpIm = dpRe * z.im + dpIm * z.re + pIm;
        dpRe = nextDpRe;
        dpIm = nextDpIm;

        // p = p * z + coeffs[k]
        const nextPRe = pRe * z.re - pIm * z.im + coeffs[k];
        const nextPIm = pRe * z.im + pIm * z.re;
        pRe = nextPRe;
        pIm = nextPIm;
      }

      const dpMagSq = dpRe * dpRe + dpIm * dpIm;
      if (dpMagSq < 1e-24) continue;

      // w = P(z) / P'(z)
      const wRe = (pRe * dpRe + pIm * dpIm) / dpMagSq;
      const wIm = (pIm * dpRe - pRe * dpIm) / dpMagSq;

      // Suma de 1 / (z - z_j) para j != i
      let sumRe = 0;
      let sumIm = 0;
      for (let j = 0; j < degree; j++) {
        if (i === j) continue;
        const dRe = z.re - roots[j].re;
        const dIm = z.im - roots[j].im;
        const dSq = dRe * dRe + dIm * dIm;
        if (dSq > 1e-24) {
          sumRe += dRe / dSq;
          sumIm -= dIm / dSq;
        }
      }

      // denom = 1 - w * sum
      const wsRe = wRe * sumRe - wIm * sumIm;
      const wsIm = wRe * sumIm + wIm * sumRe;
      const denRe = 1 - wsRe;
      const denIm = -wsIm;
      const denSq = denRe * denRe + denIm * denIm;
      if (denSq < 1e-24) continue;

      const deltaRe = (wRe * denRe + wIm * denIm) / denSq;
      const deltaIm = (wIm * denRe - wRe * denIm) / denSq;

      roots[i].re -= deltaRe;
      roots[i].im -= deltaIm;

      const step = Math.hypot(deltaRe, deltaIm);
      if (step > maxStep) maxStep = step;
    }

    if (maxStep < tol) break;
  }

  return roots;
}

/**
 * Extrae F1, F2 y F3 desde las raíces del polinomio LPC aplicando filtrado
 * acústico para descartar polos espurios, duplicados y la frecuencia fundamental F0.
 */
function extractFormantsFromRoots(
  roots: Complex[],
  sampleRate: number,
  f0: number | null
): { f1: number | null; f2: number | null; f3: number | null } {
  const maxFreq = sampleRate / 2 - 150;
  const candidates: FormantCandidate[] = [];

  for (const r of roots) {
    if (r.im <= 1e-6) continue; // Solo semiplano superior (pares conjugados)
    const mag = Math.hypot(r.re, r.im);
    if (mag <= 1e-6 || mag >= 1.0) continue;

    const angle = Math.atan2(r.im, r.re);
    const freq = (angle * sampleRate) / (2 * Math.PI);
    const bandwidth = (-Math.log(mag) * sampleRate) / Math.PI;

    // Filtrado físico de formantes vocálicos
    if (freq < 185 || freq > maxFreq) continue;
    if (bandwidth <= 5 || bandwidth > 540) continue;

    // Evitar confundir F0 con F1 cuando existe energía residual de glotis
    if (f0 !== null && Math.abs(freq - f0) < 35 && freq < 235) continue;

    candidates.push({ freq, bandwidth });
  }

  candidates.sort((a, b) => a.freq - b.freq);

  // Eliminar duplicados demasiado cercanos (< 85 Hz) conservando el de menor ancho de banda
  const deduplicated: FormantCandidate[] = [];
  for (const cand of candidates) {
    const prev = deduplicated[deduplicated.length - 1];
    if (prev && cand.freq - prev.freq < 85) {
      if (cand.bandwidth < prev.bandwidth) {
        deduplicated[deduplicated.length - 1] = cand;
      }
    } else {
      deduplicated.push(cand);
    }
  }

  // Seleccionar F1, F2, F3 validando rangos plausibles para vocales del español
  const f1Cand = deduplicated.find((c) => c.freq >= 190 && c.freq <= 1050) ?? null;
  if (!f1Cand) {
    return { f1: null, f2: null, f3: null };
  }

  const f2Cand =
    deduplicated.find(
      (c) => c.freq > f1Cand.freq + 120 && c.freq >= 550 && c.freq <= 3050
    ) ?? null;

  if (!f2Cand) {
    return { f1: null, f2: null, f3: null };
  }

  const f3Cand =
    deduplicated.find(
      (c) => c.freq > f2Cand.freq + 150 && c.freq <= maxFreq
    ) ?? null;

  return {
    f1: Math.round(f1Cand.freq * 10) / 10,
    f2: Math.round(f2Cand.freq * 10) / 10,
    f3: f3Cand ? Math.round(f3Cand.freq * 10) / 10 : null,
  };
}

/**
 * Clasifica un par (F1, F2) usando distancia euclidiana normalizada respecto
 * a las frecuencias de referencia del español.
 */
function classifyVowel(
  f1: number,
  f2: number,
  references: VowelReference[]
): { vowel: ClassificationLabel; confidence: number; distance: number } {
  const meanF1 =
    references.reduce((acc, r) => acc + r.f1, 0) / Math.max(1, references.length);
  const meanF2 =
    references.reduce((acc, r) => acc + r.f2, 0) / Math.max(1, references.length);

  const varF1 =
    references.reduce((acc, r) => acc + (r.f1 - meanF1) ** 2, 0) /
    Math.max(1, references.length);
  const varF2 =
    references.reduce((acc, r) => acc + (r.f2 - meanF2) ** 2, 0) /
    Math.max(1, references.length);

  // Evitar divisiones entre cero y asegurar escala balanceada entre F1 y F2
  const stdF1 = Math.max(50, Math.sqrt(varF1));
  const stdF2 = Math.max(100, Math.sqrt(varF2));

  const normF1 = (f1 - meanF1) / stdF1;
  const normF2 = (f2 - meanF2) / stdF2;

  const distances = references.map((ref) => {
    const rF1 = (ref.f1 - meanF1) / stdF1;
    const rF2 = (ref.f2 - meanF2) / stdF2;
    const d = Math.hypot(normF1 - rF1, normF2 - rF2);
    return { vowel: ref.vowel, distance: d };
  });

  distances.sort((a, b) => a.distance - b.distance);
  const best = distances[0];

  // Si el punto cae muy lejos de cualquier vocal del castellano, marcar como indeterminado
  if (best.distance > 2.85) {
    return {
      vowel: 'Indeterminado',
      confidence: 0,
      distance: Math.round(best.distance * 1000) / 1000,
    };
  }

  // Confianza combinando probabilidad softmax y proximidad al centroide
  const weights = distances.map((d) => Math.exp(-d.distance * 2.4));
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const softmaxProb = weightSum > 1e-12 ? weights[0] / weightSum : 0;
  const proximityFactor = Math.exp(-0.12 * best.distance * best.distance);
  const confidence = Math.max(0, Math.min(0.999, softmaxProb * proximityFactor));

  return {
    vowel: best.vowel,
    confidence: Math.round(confidence * 1000) / 1000,
    distance: Math.round(best.distance * 1000) / 1000,
  };
}

/**
 * Suavizado temporal sobre ventanas consecutivas clasificadas para reducir
 * saltos esporádicos entre vocales vecinas.
 */
function applyTemporalSmoothing(windows: WindowAnalysis[]): void {
  const originalLabels = windows.map((w) => w.vowel);
  const radius = 2;

  for (let i = 0; i < windows.length; i++) {
    if (originalLabels[i] === 'Indeterminado') continue;

    const scores: Record<VowelSymbol, number> = {
      A: 0,
      E: 0,
      I: 0,
      O: 0,
      U: 0,
    };

    for (let j = Math.max(0, i - radius); j <= Math.min(windows.length - 1, i + radius); j++) {
      const lbl = originalLabels[j];
      if (lbl === 'Indeterminado') continue;
      const distPenalty = j === i ? 1.35 : 1.0 / (1 + 0.35 * Math.abs(j - i));
      scores[lbl] += Math.max(0.2, windows[j].confidence) * distPenalty;
    }

    let bestVowel: VowelSymbol = originalLabels[i] as VowelSymbol;
    let bestScore = -1;
    for (const v of VOWEL_LIST) {
      if (scores[v] > bestScore) {
        bestScore = scores[v];
        bestVowel = v;
      }
    }

    windows[i].vowel = bestVowel;
  }
}

/**
 * Genera una envolvente de amplitud de 220 puntos para visualización de onda real.
 */
function buildWaveformPreview(samples: Float64Array, points = 220): number[] {
  if (samples.length === 0) return [];
  const step = Math.max(1, Math.floor(samples.length / points));
  const preview: number[] = [];

  for (let i = 0; i < samples.length && preview.length < points; i += step) {
    let peak = 0;
    const end = Math.min(samples.length, i + step);
    for (let j = i; j < end; j++) {
      const abs = Math.abs(samples[j]);
      if (abs > peak) peak = abs;
    }
    preview.push(Math.round(peak * 1000) / 1000);
  }

  return preview;
}

/**
 * Ejecuta el flujo completo de procesamiento digital de señales:
 * preprocesamiento, detección de actividad de voz, ventaneo Hamming,
 * extracción de formantes Burg, clasificación euclidiana normalizada y estadísticas.
 */
export function analyzeAudioFormants(
  rawSamples: Float64Array,
  metadata: AudioMetadata,
  options: AnalyzeOptions = {}
): FullAnalysisResponse {
  const windowSizeMs = Math.max(15, Math.min(100, options.windowSizeMs ?? 30));
  const hopSizeMs = Math.max(5, Math.min(windowSizeMs, options.hopSizeMs ?? 10));
  const references =
    options.references && options.references.length === 5
      ? options.references
      : DEFAULT_SPANISH_REFERENCES;

  // Paso 2a: Conversión flotante y eliminación de componente DC
  const n = rawSamples.length;
  let mean = 0;
  for (let i = 0; i < n; i++) {
    mean += rawSamples[i];
  }
  mean /= Math.max(1, n);

  const dcRemoved = new Float64Array(n);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const val = rawSamples[i] - mean;
    dcRemoved[i] = val;
    const abs = Math.abs(val);
    if (abs > peak) peak = abs;
  }

  const waveformPreview = buildWaveformPreview(dcRemoved);

  // Controlar audio completamente silencioso sin divisiones entre cero
  if (peak < 1e-6) {
    const emptyStats: VowelStats[] = VOWEL_LIST.map((v) => ({
      vowel: v,
      windowCount: 0,
      segmentCount: 0,
      durationSeconds: 0,
      percentage: 0,
      meanF1: null,
      meanF2: null,
    }));

    return {
      metadata,
      summary: {
        predominantVowel: 'Indeterminado',
        predominantPercentage: 0,
        predominantDuration: 0,
        predominantSegments: 0,
        totalWindows: 0,
        voicedWindows: 0,
        classifiedWindows: 0,
        indeterminateWindows: 0,
        classifiedDuration: 0,
        totalDuration: metadata.durationSeconds,
        silenceDuration: metadata.durationSeconds,
        analysisEngine: 'Burg LPC (Motor DSP Real)',
        windowSizeMs,
        hopSizeMs,
        diagnosticMessage:
          'El archivo contiene únicamente silencio o amplitud imperceptible; no se detectaron vocales.',
      },
      vowelStats: emptyStats,
      windows: [],
      references,
      waveformPreview,
    };
  }

  // Paso 2b: Normalización de amplitud a 0.95
  const normalized = new Float64Array(n);
  const normScale = 0.95 / peak;
  for (let i = 0; i < n; i++) {
    normalized[i] = dcRemoved[i] * normScale;
  }

  // Remuestreo a 11000 Hz (2 * 5500 Hz) para resolución óptima de F1-F5 con Burg
  const targetSampleRate = Math.min(metadata.sampleRate, 11000);
  const resampled = resampleWithSinc(normalized, metadata.sampleRate, targetSampleRate);

  // Paso 2c: Preénfasis desde 50 Hz (análogo a Praat)
  const preEmphasisAlpha = Math.exp((-2 * Math.PI * 50) / targetSampleRate);
  const preEmphasized = new Float64Array(resampled.length);
  preEmphasized[0] = resampled[0];
  for (let i = 1; i < resampled.length; i++) {
    preEmphasized[i] = resampled[i] - preEmphasisAlpha * resampled[i - 1];
  }

  // Paso 3: Parámetros de ventaneo Hamming
  const winSamples = Math.max(32, Math.round((windowSizeMs / 1000) * targetSampleRate));
  const hopSamples = Math.max(16, Math.round((hopSizeMs / 1000) * targetSampleRate));

  const hamming = new Float64Array(winSamples);
  for (let i = 0; i < winSamples; i++) {
    hamming[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / Math.max(1, winSamples - 1));
  }

  // Orden LPC proporcional al rango Nyquist (~2 polos por cada 1100 Hz)
  const lpcOrder = Math.max(
    6,
    Math.min(12, Math.round((2 * (targetSampleRate / 2)) / 1100))
  );

  // Estimar umbral de ruido adaptativo sobre RMS de tramas
  const frameRmsList: number[] = [];
  for (let start = 0; start + winSamples <= resampled.length; start += hopSamples) {
    let sumSq = 0;
    for (let i = 0; i < winSamples; i++) {
      const s = resampled[start + i];
      sumSq += s * s;
    }
    frameRmsList.push(Math.sqrt(sumSq / winSamples));
  }

  const sortedRms = [...frameRmsList].sort((a, b) => a - b);
  const noiseFloor =
    sortedRms.length > 0 ? sortedRms[Math.floor(sortedRms.length * 0.1)] : 0;
  const vadThreshold = Math.max(0.015, noiseFloor * 1.8);

  const windows: WindowAnalysis[] = [];
  let frameIdx = 0;

  for (
    let start = 0;
    start + winSamples <= resampled.length;
    start += hopSamples, frameIdx++
  ) {
    const startTime = start / targetSampleRate;
    const endTime = Math.min(metadata.durationSeconds, (start + winSamples) / targetSampleRate);
    const midTime = (startTime + endTime) / 2;

    const rawFrame = resampled.subarray(start, start + winSamples);
    const rms = frameRmsList[frameIdx] ?? 0;
    const rmsDb = Math.round(20 * Math.log10(Math.max(rms, 1e-6)) * 10) / 10;

    // Detección de silencio / energía insuficiente
    if (rms < vadThreshold) {
      windows.push({
        index: frameIdx,
        startTime: Math.round(startTime * 1000) / 1000,
        endTime: Math.round(endTime * 1000) / 1000,
        midTime: Math.round(midTime * 1000) / 1000,
        f1: null,
        f2: null,
        f3: null,
        f0: null,
        rmsDb,
        isVoiced: false,
        vowel: 'Indeterminado',
        confidence: 0,
        distance: null,
      });
      continue;
    }

    // Verificación de sonoridad y F0
    const { f0, voicingStrength, zcr } = estimateF0AndVoicing(rawFrame, targetSampleRate);
    const isVoiced = voicingStrength >= 0.30 && zcr < 0.45;

    if (!isVoiced) {
      windows.push({
        index: frameIdx,
        startTime: Math.round(startTime * 1000) / 1000,
        endTime: Math.round(endTime * 1000) / 1000,
        midTime: Math.round(midTime * 1000) / 1000,
        f1: null,
        f2: null,
        f3: null,
        f0: null,
        rmsDb,
        isVoiced: false,
        vowel: 'Indeterminado',
        confidence: 0,
        distance: null,
      });
      continue;
    }

    // Paso 4: Ventana de Hamming + LPC Burg + Raíces complejas
    const windowedFrame = new Float64Array(winSamples);
    for (let i = 0; i < winSamples; i++) {
      windowedFrame[i] = preEmphasized[start + i] * hamming[i];
    }

    const lpcCoeffs = computeBurgLPC(windowedFrame, lpcOrder);
    const roots = findPolynomialRoots(lpcCoeffs);
    const { f1, f2, f3 } = extractFormantsFromRoots(roots, targetSampleRate, f0);

    if (f1 === null || f2 === null) {
      windows.push({
        index: frameIdx,
        startTime: Math.round(startTime * 1000) / 1000,
        endTime: Math.round(endTime * 1000) / 1000,
        midTime: Math.round(midTime * 1000) / 1000,
        f1: null,
        f2: null,
        f3: null,
        f0: f0 ? Math.round(f0 * 10) / 10 : null,
        rmsDb,
        isVoiced: true,
        vowel: 'Indeterminado',
        confidence: 0,
        distance: null,
      });
      continue;
    }

    // Paso 5: Clasificación por distancia euclidiana normalizada
    const { vowel, confidence, distance } = classifyVowel(f1, f2, references);

    windows.push({
      index: frameIdx,
      startTime: Math.round(startTime * 1000) / 1000,
      endTime: Math.round(endTime * 1000) / 1000,
      midTime: Math.round(midTime * 1000) / 1000,
      f1,
      f2,
      f3,
      f0: f0 ? Math.round(f0 * 10) / 10 : null,
      rmsDb,
      isVoiced: true,
      vowel,
      confidence,
      distance,
    });
  }

  // Suavizado temporal para reducir oscilaciones entre tramas contiguas
  applyTemporalSmoothing(windows);

  // Paso 6: Estadísticas basadas en la duración acumulada clasificada
  const hopDurationSec = hopSamples / targetSampleRate;
  const counts: Record<VowelSymbol, number> = { A: 0, E: 0, I: 0, O: 0, U: 0 };
  const durations: Record<VowelSymbol, number> = { A: 0, E: 0, I: 0, O: 0, U: 0 };
  const segments: Record<VowelSymbol, number> = { A: 0, E: 0, I: 0, O: 0, U: 0 };
  const f1Acc: Record<VowelSymbol, number[]> = { A: [], E: [], I: [], O: [], U: [] };
  const f2Acc: Record<VowelSymbol, number[]> = { A: [], E: [], I: [], O: [], U: [] };

  let voicedWindows = 0;
  let classifiedWindows = 0;
  let indeterminateWindows = 0;
  let prevVowel: ClassificationLabel = 'Indeterminado';

  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    if (w.isVoiced) voicedWindows++;

    // Duración atribuida a esta ventana (última ventana limitada por el final del audio)
    const stepDur =
      i === windows.length - 1
        ? Math.min(hopDurationSec, Math.max(0, w.endTime - w.startTime))
        : hopDurationSec;

    if (w.vowel === 'Indeterminado') {
      indeterminateWindows++;
      prevVowel = 'Indeterminado';
    } else {
      classifiedWindows++;
      counts[w.vowel]++;
      durations[w.vowel] += stepDur;
      if (w.vowel !== prevVowel) {
        segments[w.vowel]++;
      }
      if (w.f1 !== null) f1Acc[w.vowel].push(w.f1);
      if (w.f2 !== null) f2Acc[w.vowel].push(w.f2);
      prevVowel = w.vowel;
    }
  }

  const classifiedDuration = VOWEL_LIST.reduce((acc, v) => acc + durations[v], 0);
  const silenceDuration = Math.max(0, metadata.durationSeconds - classifiedDuration);

  const vowelStats: VowelStats[] = VOWEL_LIST.map((v) => {
    const dur = durations[v];
    const pct = classifiedDuration > 0 ? (dur / classifiedDuration) * 100 : 0;
    const meanF1 =
      f1Acc[v].length > 0
        ? Math.round((f1Acc[v].reduce((a, b) => a + b, 0) / f1Acc[v].length) * 10) / 10
        : null;
    const meanF2 =
      f2Acc[v].length > 0
        ? Math.round((f2Acc[v].reduce((a, b) => a + b, 0) / f2Acc[v].length) * 10) / 10
        : null;

    return {
      vowel: v,
      windowCount: counts[v],
      segmentCount: segments[v],
      durationSeconds: Math.round(dur * 1000) / 1000,
      percentage: Math.round(pct * 100) / 100,
      meanF1,
      meanF2,
    };
  });

  // Determinar vocal predominante por duración acumulada
  let predominantVowel: ClassificationLabel = 'Indeterminado';
  let predominantDuration = 0;
  let predominantPercentage = 0;
  let predominantSegments = 0;

  if (classifiedDuration > 0) {
    const bestStat = [...vowelStats].sort(
      (a, b) => b.durationSeconds - a.durationSeconds
    )[0];
    if (bestStat && bestStat.durationSeconds > 0) {
      predominantVowel = bestStat.vowel;
      predominantDuration = bestStat.durationSeconds;
      predominantPercentage = bestStat.percentage;
      predominantSegments = bestStat.segmentCount;
    }
  }

  const diagnosticMessage =
    classifiedWindows === 0
      ? 'No se detectaron segmentos vocálicos estables con formantes F1 y F2 válidos en el archivo.'
      : undefined;

  const summary: AnalysisSummary = {
    predominantVowel,
    predominantPercentage,
    predominantDuration,
    predominantSegments,
    totalWindows: windows.length,
    voicedWindows,
    classifiedWindows,
    indeterminateWindows,
    classifiedDuration: Math.round(classifiedDuration * 1000) / 1000,
    totalDuration: Math.round(metadata.durationSeconds * 1000) / 1000,
    silenceDuration: Math.round(silenceDuration * 1000) / 1000,
    analysisEngine: 'Burg LPC + Raíces Complejas (DSP Real)',
    windowSizeMs,
    hopSizeMs,
    diagnosticMessage,
  };

  return {
    metadata,
    summary,
    vowelStats,
    windows,
    references,
    waveformPreview,
  };
}
