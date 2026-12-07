import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { analyzeAudioFormants } from './dsp/formantAnalyzer.ts';
import { parseWavBuffer, WavValidationError } from './dsp/wavParser.ts';
import { buildSampleWav, encodePcm16Wav } from './dsp/wavSynthesizer.ts';

const SAMPLES_DIR = path.resolve(process.cwd(), 'public', 'samples');

function main(): void {
  fs.mkdirSync(SAMPLES_DIR, { recursive: true });

  // 1. Generar y verificar los 5 archivos WAV de vocales sostenidas
  const vowels = ['A', 'E', 'I', 'O', 'U'] as const;
  for (const v of vowels) {
    const built = buildSampleWav(v);
    assert.ok(built, `No se pudo sintetizar la vocal ${v}`);

    const outPath = path.join(SAMPLES_DIR, built.fileName);
    fs.writeFileSync(outPath, built.buffer);

    const parsed = parseWavBuffer(built.buffer, built.fileName, built.buffer.length);
    const result = analyzeAudioFormants(parsed.samples, parsed.metadata);

    assert.equal(
      result.summary.predominantVowel,
      v,
      `Vocal predominante esperada ${v}, obtenida ${result.summary.predominantVowel}`
    );
    assert.ok(
      result.summary.predominantPercentage >= 95,
      `Porcentaje bajo para ${v}: ${result.summary.predominantPercentage}%`
    );

    const stat = result.vowelStats.find((s) => s.vowel === v)!;
    console.log(
      `[PASS] ${built.fileName} -> vocal=${result.summary.predominantVowel} (${result.summary.predominantPercentage}%), F1=${stat.meanF1} Hz, F2=${stat.meanF2} Hz, ventanas=${result.summary.classifiedWindows}`
    );
  }

  // 2. Generar y verificar la secuencia combinada A-E-I-O-U
  const seq = buildSampleWav('AEIOU')!;
  const seqPath = path.join(SAMPLES_DIR, seq.fileName);
  fs.writeFileSync(seqPath, seq.buffer);
  const parsedSeq = parseWavBuffer(seq.buffer, seq.fileName, seq.buffer.length);
  const seqResult = analyzeAudioFormants(parsedSeq.samples, parsedSeq.metadata);
  const detectedVowels = seqResult.vowelStats
    .filter((s) => s.windowCount > 0)
    .map((s) => s.vowel);
  assert.deepEqual(
    detectedVowels.sort(),
    ['A', 'E', 'I', 'O', 'U'],
    `No se detectaron todas las vocales en la secuencia: ${detectedVowels.join(', ')}`
  );
  console.log(
    `[PASS] ${seq.fileName} -> vocales detectadas=${detectedVowels.join(',')}, duración clasificada=${seqResult.summary.classifiedDuration}s`
  );

  // 3. Verificar manejo de silencio puro sin divisiones entre cero
  const silentBuf = encodePcm16Wav(new Float64Array(16000), 16000);
  const parsedSilent = parseWavBuffer(silentBuf, 'silencio.wav', silentBuf.length);
  const silentRes = analyzeAudioFormants(parsedSilent.samples, parsedSilent.metadata);
  assert.equal(silentRes.summary.predominantVowel, 'Indeterminado');
  assert.equal(silentRes.summary.classifiedWindows, 0);
  console.log('[PASS] silencio.wav -> Indeterminado controlado sin errores matemáticos');

  // 4. Verificar rechazo de archivos no WAV
  assert.throws(
    () => parseWavBuffer(Buffer.from('NO ES UN WAV'), 'falso.wav', 12),
    WavValidationError
  );
  console.log('[PASS] Archivo inválido rechazado correctamente con WavValidationError');
}

main();
