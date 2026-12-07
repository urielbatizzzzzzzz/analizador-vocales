import type { VowelSymbol } from '../../src/types/acoustic.ts';

interface FormantTarget {
  f1: number;
  b1: number;
  f2: number;
  b2: number;
  f3: number;
  b3: number;
  f4: number;
  b4: number;
}

const SPANISH_VOWEL_FORMANTS: Record<VowelSymbol, FormantTarget> = {
  A: { f1: 699, b1: 85, f2: 1471, b2: 105, f3: 2550, b3: 140, f4: 3500, b4: 190 },
  E: { f1: 457, b1: 70, f2: 1926, b2: 110, f3: 2680, b3: 150, f4: 3550, b4: 190 },
  I: { f1: 313, b1: 60, f2: 2200, b2: 115, f3: 2950, b3: 165, f4: 3650, b4: 200 },
  O: { f1: 495, b1: 75, f2: 1070, b2: 95, f3: 2480, b3: 140, f4: 3450, b4: 190 },
  U: { f1: 349, b1: 65, f2: 877, b2: 85, f3: 2380, b3: 135, f4: 3400, b4: 190 },
};

/**
 * Filtro resonador IIR de segundo orden en cascada (modelo acústico fuente-filtro)
 * para sintetizar vocales del castellano físicamente realistas.
 */
function applyResonator(
  signal: Float64Array,
  sampleRate: number,
  freq: number,
  bandwidth: number
): Float64Array {
  const r = Math.exp((-Math.PI * bandwidth) / sampleRate);
  const theta = (2 * Math.PI * freq) / sampleRate;
  const a1 = -2 * r * Math.cos(theta);
  const a2 = r * r;
  // Ganancia unitaria en DC para mantener balance energético
  const gain = 1 + a1 + a2;

  const out = new Float64Array(signal.length);
  let y1 = 0;
  let y2 = 0;

  for (let i = 0; i < signal.length; i++) {
    const y = gain * signal[i] - a1 * y1 - a2 * y2;
    out[i] = y;
    y2 = y1;
    y1 = y;
  }

  return out;
}

/**
 * Genera una señal de habla sintética mediante modelo fuente-filtro:
 * fuente glotal periódica (F0 ~ 125 Hz con vibrato sutil) + resonadores F1..F4 + radiación labial.
 */
function synthesizeVowelSamples(
  segments: Array<{ vowel: VowelSymbol | 'SILENCE'; durationSec: number }>,
  sampleRate = 16000,
  baseF0 = 124
): Float64Array {
  const totalSamples = Math.round(
    segments.reduce((acc, s) => acc + s.durationSec * sampleRate, 0)
  );
  const output = new Float64Array(totalSamples);

  let cursor = 0;

  for (const seg of segments) {
    const segLen = Math.round(seg.durationSec * sampleRate);
    if (seg.vowel === 'SILENCE') {
      cursor += segLen;
      continue;
    }

    const targets = SPANISH_VOWEL_FORMANTS[seg.vowel];
    const glottal = new Float64Array(segLen);

    // Fuente glotal Rosenberg aproximada con modulación F0 natural (vibrato 4.5 Hz)
    let phase = 0;
    for (let i = 0; i < segLen; i++) {
      const t = i / sampleRate;
      const f0 = baseF0 + 2.2 * Math.sin(2 * Math.PI * 4.5 * t);
      phase += f0 / sampleRate;
      if (phase >= 1.0) phase -= 1.0;

      // Pulso glotal de Rosenberg continuo (fase de apertura suave 0->1, cierre rápido 1->0)
      const openPhase = 0.6;
      let g = 0;
      if (phase < openPhase) {
        const u = phase / openPhase;
        g =
          u < 0.72
            ? 0.5 * (1 - Math.cos((Math.PI * u) / 0.72))
            : Math.cos((Math.PI * (u - 0.72)) / (2 * 0.28));
      }
      glottal[i] = g;
    }

    // Radiación labial (derivada de primer orden, +6 dB/octava)
    const radiated = new Float64Array(segLen);
    for (let i = 1; i < segLen; i++) {
      radiated[i] = glottal[i] - 0.96 * glottal[i - 1];
    }

    // Cascada de 4 formantes del tracto vocal
    let tract = applyResonator(radiated, sampleRate, targets.f1, targets.b1);
    tract = applyResonator(tract, sampleRate, targets.f2, targets.b2);
    tract = applyResonator(tract, sampleRate, targets.f3, targets.b3);
    tract = applyResonator(tract, sampleRate, targets.f4, targets.b4);

    // Envolvente de ataque y decaimiento suave (25 ms)
    const fadeSamples = Math.min(Math.floor(segLen / 4), Math.round(0.025 * sampleRate));
    let segPeak = 0;
    for (let i = 0; i < segLen; i++) {
      const env =
        i < fadeSamples
          ? i / fadeSamples
          : i > segLen - fadeSamples
            ? (segLen - i) / fadeSamples
            : 1;
      tract[i] *= env;
      const abs = Math.abs(tract[i]);
      if (abs > segPeak) segPeak = abs;
    }

    const scale = segPeak > 1e-9 ? 0.8 / segPeak : 0;
    for (let i = 0; i < segLen && cursor + i < totalSamples; i++) {
      output[cursor + i] = tract[i] * scale;
    }

    cursor += segLen;
  }

  return output;
}

/**
 * Codifica muestras en punto flotante [-1, 1] a un Buffer WAV PCM de 16 bits válido.
 */
export function encodePcm16Wav(samples: Float64Array, sampleRate = 16000): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * blockAlign;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // Subchunk1Size PCM
  buffer.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }

  return buffer;
}

export function buildSampleWav(sampleId: string): { fileName: string; buffer: Buffer } | null {
  const upper = sampleId.toUpperCase();
  if (upper === 'A' || upper === 'E' || upper === 'I' || upper === 'O' || upper === 'U') {
    const samples = synthesizeVowelSamples(
      [
        { vowel: 'SILENCE', durationSec: 0.08 },
        { vowel: upper as VowelSymbol, durationSec: 1.0 },
        { vowel: 'SILENCE', durationSec: 0.08 },
      ],
      16000,
      124
    );
    return {
      fileName: `vocal_${upper.toLowerCase()}.wav`,
      buffer: encodePcm16Wav(samples, 16000),
    };
  }

  if (upper === 'SECUENCIA' || upper === 'AEIOU') {
    const samples = synthesizeVowelSamples(
      [
        { vowel: 'SILENCE', durationSec: 0.06 },
        { vowel: 'A', durationSec: 0.45 },
        { vowel: 'SILENCE', durationSec: 0.08 },
        { vowel: 'E', durationSec: 0.45 },
        { vowel: 'SILENCE', durationSec: 0.08 },
        { vowel: 'I', durationSec: 0.45 },
        { vowel: 'SILENCE', durationSec: 0.08 },
        { vowel: 'O', durationSec: 0.45 },
        { vowel: 'SILENCE', durationSec: 0.08 },
        { vowel: 'U', durationSec: 0.45 },
        { vowel: 'SILENCE', durationSec: 0.06 },
      ],
      16000,
      124
    );
    return {
      fileName: 'secuencia_a_e_i_o_u.wav',
      buffer: encodePcm16Wav(samples, 16000),
    };
  }

  return null;
}
