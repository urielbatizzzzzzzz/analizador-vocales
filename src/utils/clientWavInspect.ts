import type { AudioMetadata } from '../types/acoustic.ts';

/**
 * Inspecciona localmente la cabecera RIFF/WAVE del archivo seleccionado
 * para validar formato y mostrar metadatos reales de inmediato.
 */
export async function inspectWavFileClient(file: File): Promise<AudioMetadata> {
  if (!file.name.toLowerCase().endsWith('.wav')) {
    throw new Error(
      'Archivo inválido: solo se aceptan archivos de audio con extensión .wav.'
    );
  }

  if (file.size < 44) {
    throw new Error(
      'El archivo está vacío o es demasiado pequeño para contener una cabecera WAV válida.'
    );
  }

  const headerSlice = file.slice(0, Math.min(file.size, 65536));
  const buffer = await headerSlice.arrayBuffer();
  const view = new DataView(buffer);

  const readAscii = (start: number, len: number): string => {
    let out = '';
    for (let i = 0; i < len && start + i < buffer.byteLength; i++) {
      out += String.fromCharCode(view.getUint8(start + i));
    }
    return out;
  };

  if (readAscii(0, 4) !== 'RIFF' || readAscii(8, 4) !== 'WAVE') {
    throw new Error(
      'Cabecera WAV inválida: el archivo no corresponde al estándar RIFF/WAVE.'
    );
  }

  let offset = 12;
  let audioFormat: number | null = null;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataSize = 0;

  while (offset + 8 <= buffer.byteLength) {
    const chunkId = readAscii(offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const bodyOffset = offset + 8;

    if (chunkId === 'fmt ') {
      if (chunkSize < 16 || bodyOffset + 16 > buffer.byteLength) {
        throw new Error('La cabecera de formato (fmt) del archivo WAV está corrupta.');
      }
      const rawFmt = view.getUint16(bodyOffset, true);
      channels = view.getUint16(bodyOffset + 2, true);
      sampleRate = view.getUint32(bodyOffset + 4, true);
      bitsPerSample = view.getUint16(bodyOffset + 14, true);

      if (rawFmt === 65534 && chunkSize >= 40 && bodyOffset + 40 <= buffer.byteLength) {
        audioFormat = view.getUint16(bodyOffset + 24, true);
      } else {
        audioFormat = rawFmt;
      }
    } else if (chunkId === 'data') {
      dataSize = chunkSize;
      break;
    }

    const padded = chunkSize + (chunkSize % 2);
    if (padded <= 0 && chunkSize !== 0) break;
    offset = bodyOffset + padded;
  }

  if (audioFormat === null || channels <= 0 || sampleRate <= 0 || bitsPerSample <= 0) {
    throw new Error('No se encontraron parámetros de audio WAV válidos en el archivo.');
  }

  if (audioFormat !== 1 && audioFormat !== 3) {
    throw new Error(
      `Formato de compresión WAV no soportado (código ${audioFormat}). Use PCM o IEEE Float.`
    );
  }

  const bytesPerFrame = (bitsPerSample / 8) * channels;
  const effectiveDataSize = dataSize > 0 ? dataSize : Math.max(0, file.size - 44);
  const totalSamples = bytesPerFrame > 0 ? Math.floor(effectiveDataSize / bytesPerFrame) : 0;
  const durationSeconds = sampleRate > 0 ? totalSamples / sampleRate : 0;

  if (totalSamples <= 0 || durationSeconds < 0.03) {
    throw new Error(
      'El archivo WAV no contiene muestras suficientes (duración menor a 30 ms).'
    );
  }

  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    sampleRate,
    channels,
    bitsPerSample,
    totalSamples,
    durationSeconds,
    audioFormatName:
      audioFormat === 3 ? `IEEE Float ${bitsPerSample}-bit` : `PCM ${bitsPerSample}-bit`,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTimeSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.00';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  const whole = Math.floor(rem);
  const hundredths = Math.floor((rem - whole) * 100);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}
