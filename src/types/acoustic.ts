export type VowelSymbol = 'A' | 'E' | 'I' | 'O' | 'U';
export type ClassificationLabel = VowelSymbol | 'Indeterminado';

export interface VowelReference {
  vowel: VowelSymbol;
  f1: number;
  f2: number;
}

export interface AudioMetadata {
  fileName: string;
  fileSizeBytes: number;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  totalSamples: number;
  durationSeconds: number;
  audioFormatName: string;
}

export interface WindowAnalysis {
  index: number;
  startTime: number;
  endTime: number;
  midTime: number;
  f1: number | null;
  f2: number | null;
  f3: number | null;
  f0: number | null;
  rmsDb: number;
  isVoiced: boolean;
  vowel: ClassificationLabel;
  confidence: number;
  distance: number | null;
}

export interface VowelStats {
  vowel: VowelSymbol;
  windowCount: number;
  segmentCount: number;
  durationSeconds: number;
  percentage: number;
  meanF1: number | null;
  meanF2: number | null;
}

export interface AnalysisSummary {
  predominantVowel: ClassificationLabel;
  predominantPercentage: number;
  predominantDuration: number;
  predominantSegments: number;
  totalWindows: number;
  voicedWindows: number;
  classifiedWindows: number;
  indeterminateWindows: number;
  classifiedDuration: number;
  totalDuration: number;
  silenceDuration: number;
  analysisEngine: string;
  windowSizeMs: number;
  hopSizeMs: number;
  diagnosticMessage?: string;
}

export interface FullAnalysisResponse {
  metadata: AudioMetadata;
  summary: AnalysisSummary;
  vowelStats: VowelStats[];
  windows: WindowAnalysis[];
  references: VowelReference[];
  waveformPreview: number[];
}

export const VOWEL_LIST: VowelSymbol[] = ['A', 'E', 'I', 'O', 'U'];

/**
 * Valores de referencia del castellano (muestra masculina, en Hz)
 * especificados para el clasificador de distancia euclidiana normalizada.
 */
export const DEFAULT_SPANISH_REFERENCES: VowelReference[] = [
  { vowel: 'A', f1: 699, f2: 1471 },
  { vowel: 'E', f1: 457, f2: 1926 },
  { vowel: 'I', f1: 313, f2: 2200 },
  { vowel: 'O', f1: 495, f2: 1070 },
  { vowel: 'U', f1: 349, f2: 877 },
];

/**
 * Paleta de colores obligatoria por vocal para gráfica, línea de tiempo y tabla.
 */
export const VOWEL_COLORS: Record<ClassificationLabel, string> = {
  A: '#DC2626', // Rojo
  E: '#EA580C', // Naranja
  I: '#2563EB', // Azul
  O: '#16A34A', // Verde
  U: '#7C3AED', // Morado
  Indeterminado: '#64748B', // Gris
};

export const VOWEL_BG_SOFT: Record<ClassificationLabel, string> = {
  A: '#FEF2F2',
  E: '#FFF7ED',
  I: '#EFF6FF',
  O: '#F0FDF4',
  U: '#F5F3FF',
  Indeterminado: '#F1F5F9',
};
