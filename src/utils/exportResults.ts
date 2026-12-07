import type { FullAnalysisResponse } from '../types/acoustic.ts';

function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Exporta los resultados por intervalos en formato CSV compatible con Excel/LibreOffice.
 */
export function exportAnalysisToCsv(analysis: FullAnalysisResponse): void {
  const header = [
    'Tiempo_Inicial_s',
    'Tiempo_Final_s',
    'F1_Hz',
    'F2_Hz',
    'F3_Hz',
    'F0_Hz',
    'Vocal',
    'Confianza',
  ].join(',');

  const rows = analysis.windows.map((w) =>
    [
      w.startTime.toFixed(3),
      w.endTime.toFixed(3),
      w.f1 !== null ? w.f1.toFixed(1) : '',
      w.f2 !== null ? w.f2.toFixed(1) : '',
      w.f3 !== null ? w.f3.toFixed(1) : '',
      w.f0 !== null ? w.f0.toFixed(1) : '',
      w.vowel,
      (w.confidence * 100).toFixed(1) + '%',
    ].join(',')
  );

  const csvContent = '\uFEFF' + [header, ...rows].join('\n');
  const baseName = analysis.metadata.fileName.replace(/\.wav$/i, '') || 'analisis_vocales';
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `${baseName}_formantes.csv`);
}

/**
 * Exporta los resultados completos (metadatos, resumen, estadísticas y ventanas) en JSON.
 */
export function exportAnalysisToJson(analysis: FullAnalysisResponse): void {
  const baseName = analysis.metadata.fileName.replace(/\.wav$/i, '') || 'analisis_vocales';
  const payload = JSON.stringify(analysis, null, 2);
  const blob = new Blob([payload], { type: 'application/json;charset=utf-8;' });
  triggerDownload(blob, `${baseName}_completo.json`);
}
