import type { AudioMetadata } from '../../src/types/acoustic.ts';

export class WavValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WavValidationError';
  }
}

export interface ParsedWavAudio {
  samples: Float64Array;
  metadata: AudioMetadata;
}

/**
 * Lee y valida un archivo WAV binario (RIFF/WAVE) y convierte la señal
 * a formato mono normalizado en punto flotante [-1.0, 1.0].
 */
export function parseWavBuffer(
  buffer: Buffer,
  fileName: string,
  fileSizeBytes: number
): ParsedWavAudio {
  if (!buffer || buffer.length < 44) {
    throw new WavValidationError(
      'El archivo es demasiado pequeño o está vacío para ser un WAV válido.'
    );
  }

  const riffHeader = buffer.toString('ascii', 0, 4);
  const waveHeader = buffer.toString('ascii', 8, 12);

  if (riffHeader !== 'RIFF' || waveHeader !== 'WAVE') {
    throw new WavValidationError(
      'Formato inválido: el archivo no posee una cabecera RIFF/WAVE válida.'
    );
  }

  let offset = 12;
  let audioFormat: number | null = null;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const chunkBodyOffset = offset + 8;

    if (chunkBodyOffset > buffer.length) {
      break;
    }

    if (chunkId === 'fmt ') {
      if (chunkSize < 16 || chunkBodyOffset + 16 > buffer.length) {
        throw new WavValidationError(
          'La cabecera de formato (fmt) del archivo WAV está dañada o incompleta.'
        );
      }

      const rawFormat = buffer.readUInt16LE(chunkBodyOffset);
      channels = buffer.readUInt16LE(chunkBodyOffset + 2);
      sampleRate = buffer.readUInt32LE(chunkBodyOffset + 4);
      bitsPerSample = buffer.readUInt16LE(chunkBodyOffset + 14);

      if (rawFormat === 65534 && chunkSize >= 40 && chunkBodyOffset + 40 <= buffer.length) {
        // WAVE_FORMAT_EXTENSIBLE: leer los primeros 2 bytes del SubFormat GUID
        audioFormat = buffer.readUInt16LE(chunkBodyOffset + 24);
      } else {
        audioFormat = rawFormat;
      }
    } else if (chunkId === 'data') {
      dataOffset = chunkBodyOffset;
      dataSize = Math.min(chunkSize, buffer.length - chunkBodyOffset);
      break;
    }

    // Los chunks RIFF están alineados a múltiplos de 2 bytes
    const paddedSize = chunkSize + (chunkSize % 2);
    if (paddedSize <= 0 && chunkSize !== 0) {
      break;
    }
    offset = chunkBodyOffset + paddedSize;
  }

  if (audioFormat === null || channels <= 0 || sampleRate <= 0 || bitsPerSample <= 0) {
    throw new WavValidationError(
      'No se encontró un bloque de formato WAV válido (frecuencia de muestreo o canales inválidos).'
    );
  }

  if (audioFormat !== 1 && audioFormat !== 3) {
    throw new WavValidationError(
      `Códec WAV no soportado (código ${audioFormat}). Utilice audio PCM sin comprimir o IEEE Float.`
    );
  }

  if (channels > 16) {
    throw new WavValidationError(
      `Número de canales no válido (${channels}).`
    );
  }

  if (sampleRate < 4000 || sampleRate > 192000) {
    throw new WavValidationError(
      `Frecuencia de muestreo fuera de rango (${sampleRate} Hz). Debe estar entre 4000 y 192000 Hz.`
    );
  }

  const bytesPerSample = bitsPerSample / 8;
  if (
    (audioFormat === 1 && ![8, 16, 24, 32].includes(bitsPerSample)) ||
    (audioFormat === 3 && ![32, 64].includes(bitsPerSample))
  ) {
    throw new WavValidationError(
      `Profundidad de bits no soportada: ${bitsPerSample} bits.`
    );
  }

  if (dataOffset < 0 || dataSize <= 0) {
    throw new WavValidationError(
      'El archivo WAV está vacío: no contiene muestras de audio en el bloque data.'
    );
  }

  const frameSize = bytesPerSample * channels;
  const totalSamples = Math.floor(dataSize / frameSize);

  if (totalSamples <= 0) {
    throw new WavValidationError(
      'El archivo WAV no contiene tramas de audio suficientes para analizar.'
    );
  }

  const durationSeconds = totalSamples / sampleRate;
  if (durationSeconds < 0.03) {
    throw new WavValidationError(
      'El audio es demasiado corto (menor a 30 ms) para calcular formantes.'
    );
  }

  const monoSamples = new Float64Array(totalSamples);

  for (let i = 0; i < totalSamples; i++) {
    const frameStart = dataOffset + i * frameSize;
    let sum = 0;

    for (let ch = 0; ch < channels; ch++) {
      const samplePos = frameStart + ch * bytesPerSample;
      let val = 0;

      if (audioFormat === 1) {
        if (bitsPerSample === 8) {
          // PCM 8-bit es unsigned [0, 255]
          val = (buffer.readUInt8(samplePos) - 128) / 128.0;
        } else if (bitsPerSample === 16) {
          val = buffer.readInt16LE(samplePos) / 32768.0;
        } else if (bitsPerSample === 24) {
          const b0 = buffer.readUInt8(samplePos);
          const b1 = buffer.readUInt8(samplePos + 1);
          const b2 = buffer.readInt8(samplePos + 2);
          const int24 = (b2 << 16) | (b1 << 8) | b0;
          val = int24 / 8388608.0;
        } else if (bitsPerSample === 32) {
          val = buffer.readInt32LE(samplePos) / 2147483648.0;
        }
      } else if (audioFormat === 3) {
        if (bitsPerSample === 32) {
          val = buffer.readFloatLE(samplePos);
        } else if (bitsPerSample === 64) {
          val = buffer.readDoubleLE(samplePos);
        }
      }

      if (!Number.isFinite(val)) {
        val = 0;
      }
      sum += val;
    }

    // Conversión estéreo/multicanal a mono mediante promedio de canales
    monoSamples[i] = sum / channels;
  }

  const audioFormatName =
    audioFormat === 3 ? `IEEE Float ${bitsPerSample}-bit` : `PCM ${bitsPerSample}-bit`;

  return {
    samples: monoSamples,
    metadata: {
      fileName,
      fileSizeBytes,
      sampleRate,
      channels,
      bitsPerSample,
      totalSamples,
      durationSeconds,
      audioFormatName,
    },
  };
}
