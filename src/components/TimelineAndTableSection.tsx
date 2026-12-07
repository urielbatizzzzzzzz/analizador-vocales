import React, { useMemo, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import {
  VOWEL_COLORS,
  VOWEL_LIST,
  type ClassificationLabel,
  type FullAnalysisResponse,
  type WindowAnalysis,
} from '../types/acoustic.ts';
import {
  exportAnalysisToCsv,
  exportAnalysisToJson,
} from '../utils/exportResults.ts';

interface TimelineAndTableSectionProps {
  analysis: FullAnalysisResponse;
  windowSizeMs: number;
  hopSizeMs: number;
  currentTime: number;
  isPlaying: boolean;
  isAnalyzing: boolean;
  activeWindow: WindowAnalysis | null;
  onChangeWindowParams: (windowMs: number, hopMs: number) => void;
  onReanalyze: () => void;
  onSeek: (timeSec: number) => void;
}

const ALL_LABELS: ClassificationLabel[] = [...VOWEL_LIST, 'Indeterminado'];

export const TimelineAndTableSection: React.FC<TimelineAndTableSectionProps> = ({
  analysis,
  windowSizeMs,
  hopSizeMs,
  currentTime,
  isPlaying,
  isAnalyzing,
  activeWindow,
  onChangeWindowParams,
  onReanalyze,
  onSeek,
}) => {
  const [vowelFilter, setVowelFilter] = useState<'TODAS' | ClassificationLabel>(
    'TODAS'
  );
  const [syncWithPlayback, setSyncWithPlayback] = useState(false);
  const [hoveredWindow, setHoveredWindow] = useState<WindowAnalysis | null>(null);
  const [page, setPage] = useState(0);

  const pageSize = 40;
  const totalDuration = Math.max(0.01, analysis.summary.totalDuration);

  const filteredWindows = useMemo(() => {
    return analysis.windows.filter((w) => {
      if (vowelFilter !== 'TODAS' && w.vowel !== vowelFilter) return false;
      if (syncWithPlayback && (isPlaying || currentTime > 0)) {
        return w.startTime <= currentTime + 0.005;
      }
      return true;
    });
  }, [analysis.windows, vowelFilter, syncWithPlayback, isPlaying, currentTime]);

  const totalPages = Math.max(1, Math.ceil(filteredWindows.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);

  const visibleRows = useMemo(() => {
    if (syncWithPlayback && isPlaying) {
      // Al reproducir en modo seguimiento, mostrar las ventanas más recientes conforme avanza el audio
      return filteredWindows.slice(-pageSize);
    }
    const start = safePage * pageSize;
    return filteredWindows.slice(start, start + pageSize);
  }, [filteredWindows, safePage, syncWithPlayback, isPlaying]);

  const playheadPct = Math.min(100, Math.max(0, (currentTime / totalDuration) * 100));

  return (
    <section
      aria-labelledby="reconocimiento-tiempo-titulo"
      className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 space-y-6"
    >
      {/* Encabezado y controles de ventana / desplazamiento */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div>
          <h2
            id="reconocimiento-tiempo-titulo"
            className="text-base font-semibold text-slate-900"
          >
            6. RECONOCIMIENTO DE VOCALES EN TIEMPO
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Análisis por intervalos reducidos con ventana de Hamming y clasificación F1/F2 sincronizada con la reproducción
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="block text-xs text-slate-600 mb-1">
              Tamaño de ventana (ms)
            </span>
            <input
              type="number"
              min={15}
              max={100}
              step={5}
              value={windowSizeMs}
              onChange={(e) => {
                const nextWin = Math.max(15, Math.min(100, Number(e.target.value) || 30));
                onChangeWindowParams(nextWin, Math.min(hopSizeMs, nextWin));
              }}
              className="w-28 px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded-md bg-white text-slate-900"
            />
          </label>

          <label className="block">
            <span className="block text-xs text-slate-600 mb-1">
              Desplazamiento (ms)
            </span>
            <input
              type="number"
              min={5}
              max={windowSizeMs}
              step={5}
              value={hopSizeMs}
              onChange={(e) => {
                const nextHop = Math.max(
                  5,
                  Math.min(windowSizeMs, Number(e.target.value) || 10)
                );
                onChangeWindowParams(windowSizeMs, nextHop);
              }}
              className="w-28 px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded-md bg-white text-slate-900"
            />
          </label>

          <button
            type="button"
            disabled={isAnalyzing}
            onClick={onReanalyze}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isAnalyzing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isAnalyzing ? 'Analizando...' : 'Actualizar intervalos'}</span>
          </button>
        </div>
      </div>

      {/* Línea de tiempo por colores */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span className="text-xs font-medium text-slate-700">
            Línea de tiempo acústica (haz clic para saltar en la reproducción)
          </span>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            {ALL_LABELS.map((lbl) => (
              <span key={lbl} className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-2.5 h-2.5 rounded-xs"
                  style={{ backgroundColor: VOWEL_COLORS[lbl] }}
                  aria-hidden="true"
                />
                <span>{lbl}</span>
              </span>
            ))}
          </div>
        </div>

        <div
          className="relative h-12 bg-slate-100 border border-slate-200 rounded-md overflow-hidden cursor-pointer select-none"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            onSeek(ratio * totalDuration);
          }}
          onMouseLeave={() => setHoveredWindow(null)}
        >
          {analysis.windows.map((w) => {
            const leftPct = (w.startTime / totalDuration) * 100;
            const widthPct = Math.max(
              0.25,
              ((w.endTime - w.startTime) / totalDuration) * 100
            );
            return (
              <div
                key={w.index}
                onMouseEnter={() => setHoveredWindow(w)}
                style={{
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                  backgroundColor: VOWEL_COLORS[w.vowel],
                }}
                className="absolute top-0 bottom-0 opacity-85 hover:opacity-100"
              />
            );
          })}

          {/* Indicador vertical de reproducción */}
          <div
            style={{ left: `${playheadPct}%` }}
            className="absolute top-0 bottom-0 w-0.5 bg-slate-950 pointer-events-none"
          />
        </div>

        <div className="mt-1.5 flex items-center justify-between text-xs font-mono tabular-nums text-slate-500">
          <span>0.00 s</span>
          <span className="text-slate-700">
            {hoveredWindow
              ? `${hoveredWindow.startTime.toFixed(3)}–${hoveredWindow.endTime.toFixed(3)} s · ${hoveredWindow.vowel} · F1: ${hoveredWindow.f1 ?? '—'} Hz · F2: ${hoveredWindow.f2 ?? '—'} Hz`
              : activeWindow
                ? `Reproducción: ${activeWindow.midTime.toFixed(3)} s · ${activeWindow.vowel} (${(activeWindow.confidence * 100).toFixed(0)}%)`
                : 'Pasa el cursor sobre la línea de tiempo para inspeccionar cada intervalo'}
          </span>
          <span>{totalDuration.toFixed(2)} s</span>
        </div>
      </div>

      {/* Filtros y modo seguimiento */}
      <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
          <button
            type="button"
            onClick={() => {
              setVowelFilter('TODAS');
              setPage(0);
            }}
            className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
              vowelFilter === 'TODAS'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Todas ({analysis.windows.length})
          </button>
          {ALL_LABELS.map((lbl) => (
            <button
              key={lbl}
              type="button"
              onClick={() => {
                setVowelFilter(lbl);
                setPage(0);
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                vowelFilter === lbl
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={syncWithPlayback}
            onChange={(e) => {
              setSyncWithPlayback(e.target.checked);
              setPage(0);
            }}
            className="accent-blue-600"
          />
          <span>Mostrar ventanas conforme avanza la reproducción</span>
        </label>
      </div>

      {/* Tabla de intervalos */}
      <div className="overflow-x-auto border border-slate-200 rounded-md">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
              <th className="py-2.5 px-3">Tiempo inicial</th>
              <th className="py-2.5 px-3">Tiempo final</th>
              <th className="py-2.5 px-3 text-right">F1 (Hz)</th>
              <th className="py-2.5 px-3 text-right">F2 (Hz)</th>
              <th className="py-2.5 px-3">Vocal detectada</th>
              <th className="py-2.5 px-3 text-right">Confianza</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                  No hay ventanas que coincidan con el filtro o tiempo actual.
                </td>
              </tr>
            ) : (
              visibleRows.map((w) => {
                const isActive = activeWindow?.index === w.index;
                return (
                  <tr
                    key={w.index}
                    onClick={() => onSeek(w.startTime)}
                    className={`cursor-pointer transition-colors ${
                      isActive ? 'bg-blue-50/90' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                      {w.startTime.toFixed(3)} s
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-slate-500">
                      {w.endTime.toFixed(3)} s
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900">
                      {w.f1 !== null ? `${w.f1.toFixed(1)} Hz` : '—'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900">
                      {w.f2 !== null ? `${w.f2.toFixed(1)} Hz` : '—'}
                    </td>
                    <td className="py-2 px-3">
                      <span className="inline-flex items-center gap-2 font-medium text-slate-900">
                        <span
                          className="inline-block w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: VOWEL_COLORS[w.vowel] }}
                          aria-hidden="true"
                        />
                        <span>{w.vowel}</span>
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                      {w.vowel === 'Indeterminado'
                        ? '—'
                        : `${(w.confidence * 100).toFixed(1)}%`}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Paginación y Exportación */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pt-2 border-t border-slate-200">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          {!syncWithPlayback && filteredWindows.length > pageSize && (
            <>
              <button
                type="button"
                disabled={safePage === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-md cursor-pointer"
              >
                Anterior
              </button>
              <span className="font-mono tabular-nums">
                Página {safePage + 1} de {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages - 1}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-md cursor-pointer"
              >
                Siguiente
              </button>
            </>
          )}
        </div>

        {/* Sección de exportación */}
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-semibold text-slate-700 mr-1">
            EXPORTAR RESULTADOS:
          </span>
          <button
            type="button"
            onClick={() => exportAnalysisToCsv(analysis)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Descargar CSV</span>
          </button>
          <button
            type="button"
            onClick={() => exportAnalysisToJson(analysis)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Descargar JSON</span>
          </button>
        </div>
      </div>
    </section>
  );
};
