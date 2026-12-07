import React from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  VOWEL_COLORS,
  type AnalysisSummary,
  type VowelStats,
} from '../types/acoustic.ts';

interface PredominantSummarySectionProps {
  summary: AnalysisSummary;
  vowelStats: VowelStats[];
}

export const PredominantSummarySection: React.FC<PredominantSummarySectionProps> = ({
  summary,
  vowelStats,
}) => {
  const predominantColor = VOWEL_COLORS[summary.predominantVowel];

  return (
    <section
      aria-labelledby="resumen-predominante-titulo"
      className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2 mb-5">
        <h2
          id="resumen-predominante-titulo"
          className="text-base font-semibold text-slate-900"
        >
          3. Resultado del análisis completo
        </h2>
        <div className="text-xs text-slate-500 font-mono tabular-nums">
          Ventana {summary.windowSizeMs} ms · Desplazamiento {summary.hopSizeMs} ms ·{' '}
          {summary.classifiedWindows} de {summary.totalWindows} ventanas con vocal
        </div>
      </div>

      {summary.diagnosticMessage && (
        <div className="mb-5 flex items-start gap-2.5 p-3.5 bg-amber-50 border border-amber-200 rounded-md text-sm text-amber-900">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
          <span>{summary.diagnosticMessage}</span>
        </div>
      )}

      {/* Tarjeta destacada de vocal predominante + tabla de 5 vocales */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 bg-slate-50 border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">
            Vocal predominante detectada
          </div>

          <div className="mt-3 flex items-baseline gap-3">
            <span
              className="text-5xl font-bold tracking-tight"
              style={{ color: predominantColor }}
            >
              {summary.predominantVowel === 'Indeterminado'
                ? '—'
                : summary.predominantVowel}
            </span>
            <span className="text-sm font-medium text-slate-700">
              {summary.predominantVowel === 'Indeterminado'
                ? 'Sin vocal identificable'
                : `Vocal /${summary.predominantVowel.toLowerCase()}/`}
            </span>
          </div>

          <dl className="mt-5 pt-4 border-t border-slate-200 grid grid-cols-3 gap-3">
            <div>
              <dt className="text-xs text-slate-500">Aparición</dt>
              <dd className="text-lg font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                {summary.predominantPercentage.toFixed(1)}%
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Duración acum.</dt>
              <dd className="text-lg font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                {summary.predominantDuration.toFixed(2)} s
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Segmentos</dt>
              <dd className="text-lg font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                {summary.predominantSegments}
              </dd>
            </div>
          </dl>

          <div className="mt-4 pt-3 border-t border-slate-200 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
            <span>Tiempo vocálico: {summary.classifiedDuration.toFixed(2)} s</span>
            <span>Silencio/Indet.: {summary.indeterminateWindows} vent.</span>
          </div>
        </div>

        {/* Tabla con resultados de las cinco vocales */}
        <div className="lg:col-span-8 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 pr-4">Vocal</th>
                <th className="py-2.5 px-3 text-right">Ventanas</th>
                <th className="py-2.5 px-3 text-right">Segmentos</th>
                <th className="py-2.5 px-3 text-right">Duración</th>
                <th className="py-2.5 px-3 text-right">Porcentaje</th>
                <th className="py-2.5 px-3 text-right">F1 medio</th>
                <th className="py-2.5 pl-3 text-right">F2 medio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {vowelStats.map((stat) => {
                const isPred =
                  stat.vowel === summary.predominantVowel && stat.windowCount > 0;
                const color = VOWEL_COLORS[stat.vowel];
                return (
                  <tr
                    key={stat.vowel}
                    className={isPred ? 'bg-slate-50/90 font-medium' : ''}
                  >
                    <td className="py-2.5 pr-4">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="inline-block w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: color }}
                          aria-hidden="true"
                        />
                        <span className="font-semibold text-slate-900">
                          {stat.vowel}
                        </span>
                        {isPred && (
                          <span className="text-xs text-slate-500">(Predominante)</span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {stat.windowCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {stat.segmentCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {stat.durationSeconds.toFixed(3)} s
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {stat.percentage.toFixed(2)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {stat.meanF1 !== null ? `${stat.meanF1.toFixed(1)} Hz` : '—'}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-slate-700">
                      {stat.meanF2 !== null ? `${stat.meanF2.toFixed(1)} Hz` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
