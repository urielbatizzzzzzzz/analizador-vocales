import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { analyzeAudioFormants } from './server/dsp/formantAnalyzer.ts';
import { parseWavBuffer, WavValidationError } from './server/dsp/wavParser.ts';
import { buildSampleWav } from './server/dsp/wavSynthesizer.ts';
import {
  DEFAULT_SPANISH_REFERENCES,
  VOWEL_LIST,
  type VowelReference,
  type VowelSymbol,
} from './src/types/acoustic.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = 3000;
const SAMPLES_DIR = path.resolve(__dirname, 'public', 'samples');

// Garantizar que existan las muestras reales WAV de prueba al iniciar el servidor
function ensureSampleWavFiles(): void {
  try {
    if (!fs.existsSync(SAMPLES_DIR)) {
      fs.mkdirSync(SAMPLES_DIR, { recursive: true });
    }
    const ids = ['A', 'E', 'I', 'O', 'U', 'AEIOU'];
    for (const id of ids) {
      const built = buildSampleWav(id);
      if (!built) continue;
      const outPath = path.resolve(SAMPLES_DIR, built.fileName);
      if (!outPath.startsWith(SAMPLES_DIR + path.sep)) continue;
      if (!fs.existsSync(outPath)) {
        fs.writeFileSync(outPath, built.buffer);
      }
    }
  } catch (err) {
    console.error('No se pudieron inicializar los archivos WAV de muestra:', err);
  }
}

function parseValidatedReferences(rawJson: unknown): VowelReference[] {
  if (typeof rawJson !== 'string' || !rawJson.trim()) {
    return DEFAULT_SPANISH_REFERENCES;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new WavValidationError(
      'Las frecuencias de referencia enviadas no tienen un formato JSON válido.'
    );
  }

  if (!Array.isArray(parsed) || parsed.length !== 5) {
    throw new WavValidationError(
      'Se requieren exactamente las 5 vocales de referencia (A, E, I, O, U).'
    );
  }

  const seen = new Set<string>();
  const validated: VowelReference[] = [];

  for (const item of parsed) {
    if (!item || typeof item !== 'object') {
      throw new WavValidationError('Entrada de vocal de referencia inválida.');
    }
    const obj = item as Record<string, unknown>;
    const vowel = String(obj.vowel ?? '') as VowelSymbol;
    const f1 = Number(obj.f1);
    const f2 = Number(obj.f2);

    if (!VOWEL_LIST.includes(vowel) || seen.has(vowel)) {
      throw new WavValidationError(`Vocal de referencia inválida o duplicada: ${vowel}`);
    }
    if (!Number.isFinite(f1) || f1 < 150 || f1 > 1500) {
      throw new WavValidationError(
        `Valor F1 fuera de rango para la vocal ${vowel} (debe estar entre 150 y 1500 Hz).`
      );
    }
    if (!Number.isFinite(f2) || f2 < 400 || f2 > 3800 || f2 <= f1) {
      throw new WavValidationError(
        `Valor F2 fuera de rango para la vocal ${vowel} (debe ser mayor que F1 y menor a 3800 Hz).`
      );
    }

    seen.add(vowel);
    validated.push({ vowel, f1, f2 });
  }

  return validated;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 30 * 1024 * 1024, // Máximo 30 MB
    files: 1,
  },
});

async function startServer(): Promise<void> {
  ensureSampleWavFiles();

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Endpoint de estado
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      engine: 'Node DSP Burg LPC (compatible con FastAPI + Parselmouth)',
    });
  });

  // Descarga / lectura de muestras WAV reales (A, E, I, O, U, AEIOU)
  app.get('/api/samples/:sampleId', (req: Request, res: Response) => {
    const sampleId = String(req.params.sampleId || '').trim();
    const built = buildSampleWav(sampleId);
    if (!built) {
      res.status(404).json({ error: 'Muestra de vocal no encontrada.' });
      return;
    }

    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Disposition', `inline; filename="${built.fileName}"`);
    res.send(built.buffer);
  });

  // Endpoint principal REST de análisis de audio WAV mediante formantes F1 y F2
  app.post(
    '/api/analyze',
    upload.single('file'),
    async (req: Request, res: Response) => {
      try {
        const file = req.file;
        if (!file) {
          res.status(400).json({
            error: 'No se recibió ningún archivo WAV para analizar.',
          });
          return;
        }

        const originalName = path.basename(file.originalname || 'audio.wav');
        if (!originalName.toLowerCase().endsWith('.wav')) {
          res.status(400).json({
            error:
              'Archivo rechazado: solo se admiten archivos de audio con extensión .wav.',
          });
          return;
        }

        const rawWindow = Number(req.body?.window_size_ms ?? 30);
        const rawHop = Number(req.body?.hop_size_ms ?? 10);

        if (!Number.isFinite(rawWindow) || rawWindow < 15 || rawWindow > 100) {
          res.status(400).json({
            error: 'El tamaño de ventana debe estar entre 15 ms y 100 ms.',
          });
          return;
        }

        if (!Number.isFinite(rawHop) || rawHop < 5 || rawHop > rawWindow) {
          res.status(400).json({
            error:
              'El desplazamiento entre ventanas debe estar entre 5 ms y el tamaño de ventana.',
          });
          return;
        }

        const references = parseValidatedReferences(req.body?.references_json);

        // Si se configuró explícitamente un backend Python FastAPI local, delegar primero
        const pythonBackendUrl = process.env.PYTHON_BACKEND_URL?.trim();
        if (pythonBackendUrl) {
          try {
            const targetUrl = new URL('/api/analyze', pythonBackendUrl);
            if (targetUrl.protocol === 'http:' || targetUrl.protocol === 'https:') {
              const form = new FormData();
              form.append(
                'file',
                new Blob([new Uint8Array(file.buffer)], { type: 'audio/wav' }),
                originalName
              );
              form.append('window_size_ms', String(rawWindow));
              form.append('hop_size_ms', String(rawHop));
              form.append('references_json', JSON.stringify(references));

              const pyRes = await fetch(targetUrl, {
                method: 'POST',
                body: form,
                signal: AbortSignal.timeout(15000),
              });
              if (pyRes.ok) {
                const payload = await pyRes.json();
                res.json(payload);
                return;
              }
            }
          } catch {
            // Si FastAPI no está levantado, continuar con el motor DSP real en Node.js
          }
        }

        const parsed = parseWavBuffer(file.buffer, originalName, file.size);
        const analysis = analyzeAudioFormants(parsed.samples, parsed.metadata, {
          windowSizeMs: rawWindow,
          hopSizeMs: rawHop,
          references,
        });

        res.json(analysis);
      } catch (err) {
        if (err instanceof WavValidationError) {
          res.status(400).json({ error: err.message });
          return;
        }
        const message =
          err instanceof Error
            ? err.message
            : 'Error inesperado al procesar el archivo WAV.';
        res.status(500).json({
          error: `No se pudo completar el análisis acústico: ${message}`,
        });
      }
    }
  );

  // Manejo de errores de carga de Multer (ej. archivo demasiado grande)
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          error: 'El archivo excede el tamaño máximo permitido de 30 MB.',
        });
        return;
      }
      res.status(400).json({ error: `Error al recibir el archivo: ${err.message}` });
      return;
    }
    next(err);
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor Analizador de Vocales escuchando en http://0.0.0.0:${PORT}`);
  });
}

startServer();
