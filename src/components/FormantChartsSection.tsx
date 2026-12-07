import React, { useMemo, useState } from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DEFAULT_SPANISH_REFERENCES,
  VOWEL_COLORS,
  VOWEL_LIST,
  type VowelReference,
  type VowelSymbol,
  type WindowAnalysis,
} from '../types/acoustic.ts';

interface FormantChartsSectionProps {
  windows: WindowAnalysis[];
  references: VowelReference[];
  activeWindow: WindowAnalysis | null;
  currentTime: number;
  totalDuration: number;
  isAnalyzing: boolean;
  onApplyReferences: (refs: VowelReference[]) => void;
}

interface ScatterPoint {
  f1: number;
  f2: number;
  vowel: string;
  confidence?: number;
  time?: number;
  kind: 'muestra' | 'referencia' | 'actual';
}

const ReferenceDotShape = (props: {
  cx?: number;
  cy?: number;
  payload?: ScatterPoint;
}) => {
  const { cx, cy, payload } = props;
  if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) return null;
  const color = VOWEL_COLORS[payload.vowel as VowelSymbol] ?? '#0F172A';

  return (
    <g>
      <polygon
        points={`${cx},${cy - 9} ${cx + 9},${cy} ${cx},${cy + 9} ${cx - 9},${cy}`}
        fill="#FFFFFF"
        stroke={color}
        strokeWidth={2.5}
      />
      <text
        x={cx}
        y={cy - 13}
        textAnchor="middle"
        fill="#0F172A"
        fontSize={12}
        fontWeight={700}
      >
        {payload.vowel}
      </text>
    </g>
  );
};

const ActivePlaybackDot = (props: { cx?: number; cy?: number }) => {
  const { cx, cy } = props;
  if (typeof cx !== 'number' || typeof cy !== 'number') return null;
  return (
    <g>
      <circle
        cx={cx}
        cy={cy}
        r={9}
        fill="none"
        stroke="#0F172A"
        strokeWidth={2}
      />
      <circle cx={cx} cy={cy} r={4} fill="#0F172A" />
    </g>
  );
};

const ScatterCustomTooltip = ({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: ScatterPoint }>;
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0].payload;
  const color = VOWEL_COLORS[item.vowel as VowelSymbol] ?? '#0F172A';

  return (
    <div className="bg-white border border-slate-200 rounded-md px-3 py-2 shadow-sm text-xs">
      <div className="font-semibold text-slate-900 flex items-center gap-1.5">
        <span
          className="inline-block w-2.5 h-2.5 rounded-xs"
          style={{ backgroundColor: color }}
        />
        <span>
          {item.kind === 'referencia'
            ? `Referencia ${item.vowel}`
            : item.kind === 'actual'
              ? `Posición actual · ${item.vowel}`
              : `Vocal ${item.vowel}`}
        </span>
      </div>
      <div className="mt-1 font-mono tabular-nums text-slate-700 space-y-0.5">
        <div>F1: {item.f1.toFixed(1)} Hz</div>
        <div>F2: {item.f2.toFixed(1)} Hz</div>
        {typeof item.time === 'number' && <div>Tiempo: {item.time.toFixed(3)} s</div>}
        {typeof item.confidence === 'number' && (
          <div>Confianza: {(item.confidence * 100).toFixed(1)}%</div>
        )}
      </div>
    </div>
  );
};

const FrequencyTooltip = ({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{
    payload: {
      midTime: number;
      f1: number | null;
      f2: number | null;
      vowel: string;
    };
  }>;
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0].payload;
  return (
    <div className="bg-white border border-slate-200 rounded-md px-3 py-2 shadow-sm text-xs">
      <div className="font-mono tabular-nums font-semibold text-slate-900">
        t = {row.midTime.toFixed(3)} s · Vocal: {row.vowel}
      </div>
      <div className="mt-1 font-mono tabular-nums text-slate-700 space-y-0.5">
        <div className="text-blue-700">
          F1: {row.f1 !== null ? `${row.f1.toFixed(1)} Hz` : 'Sin datos'}
        </div>
        <div className="text-amber-700">
          F2: {row.f2 !== null ? `${row.f2.toFixed(1)} Hz` : 'Sin datos'}
        </div>
      </div>
    </div>
  );
};

export const FormantChartsSection: React.FC<FormantChartsSectionProps> = ({
  windows,
  references,
  activeWindow,
  currentTime,
  totalDuration,
  isAnalyzing,
  onApplyReferences,
}) => {
  const [draftRefs, setDraftRefs] = useState<VowelReference[]>(references);
  const [showCalibration, setShowCalibration] = useState(false);
  const [invertF2, setInvertF2] = useState(false);
  const [calibrationError, setCalibrationError] = useState<string | null>(null);

  React.useEffect(() => {
    setDraftRefs(references);
  }, [references]);

  const pointsByVowel = useMemo(() => {
    const grouped: Record<VowelSymbol, ScatterPoint[]> = {
      A: [],
      E: [],
      I: [],
      O: [],
      U: [],
    };
    for (const w of windows) {
      if (w.vowel !== 'Indeterminado' && w.f1 !== null && w.f2 !== null) {
        grouped[w.vowel].push({
          f1: w.f1,
          f2: w.f2,
          vowel: w.vowel,
          confidence: w.confidence,
          time: w.midTime,
          kind: 'muestra',
        });
      }
    }
    return grouped;
  }, [windows]);

  const refScatterData: ScatterPoint[] = useMemo(
    () =>
      references.map((r) => ({
        f1: r.f1,
        f2: r.f2,
        vowel: r.vowel,
        kind: 'referencia',
      })),
    [references]
  );

  const activePointData: ScatterPoint[] = useMemo(() => {
    if (!activeWindow || activeWindow.f1 === null || activeWindow.f2 === null) {
      return [];
    }
    return [
      {
        f1: activeWindow.f1,
        f2: activeWindow.f2,
        vowel: activeWindow.vowel,
        confidence: activeWindow.confidence,
        time: activeWindow.midTime,
        kind: 'actual',
      },
    ];
  }, [activeWindow]);

  const { f1Domain, f2Domain } = useMemo(() => {
    const allF1: number[] = references.map((r) => r.f1);
    const allF2: number[] = references.map((r) => r.f2);
    for (const w of windows) {
      if (w.f1 !== null && w.f2 !== null) {
        allF1.push(w.f1);
        allF2.push(w.f2);
      }
    }
    const minF1 = Math.max(150, Math.floor((Math.min(...allF1) - 80) / 50) * 50);
    const maxF1 = Math.min(1200, Math.ceil((Math.max(...allF1) + 80) / 50) * 50);
    const minF2 = Math.max(400, Math.floor((Math.min(...allF2) - 150) / 100) * 100);
    const maxF2 = Math.min(3200, Math.ceil((Math.max(...allF2) + 150) / 100) * 100);
    return {
      f1Domain: [minF1, maxF1] as [number, number],
      f2Domain: [minF2, maxF2] as [number, number],
    };
  }, [windows, references]);

  const timeSeriesData = useMemo(
    () =>
      windows.map((w) => ({
        midTime: w.midTime,
        f1: w.f1,
        f2: w.f2,
        vowel: w.vowel,
      })),
    [windows]
  );

  const handleUpdateDraft = (
    vowel: VowelSymbol,
    field: 'f1' | 'f2',
    value: string
  ) => {
    const num = Number(value);
    setDraftRefs((prev) =>
      prev.map((item) =>
        item.vowel === vowel
          ? { ...item, [field]: Number.isFinite(num) ? num : 0 }
          : item
      )
    );
  };

  const handleSaveCalibration = () => {
    for (const item of draftRefs) {
      if (item.f1 < 150 || item.f1 > 1500) {
        setCalibrationError(
          `El valor F1 de la vocal ${item.vowel} debe estar entre 150 y 1500 Hz.`
        );
        return;
      }
      if (item.f2 < 400 || item.f2 > 3800 || item.f2 <= item.f1) {
        setCalibrationError(
          `El valor F2 de la vocal ${item.vowel} debe ser mayor que F1 y menor a 3800 Hz.`
        );
        return;
      }
    }
    setCalibrationError(null);
    onApplyReferences(draftRefs);
  };

  const handleRestoreDefaults = () => {
    setCalibrationError(null);
    setDraftRefs(DEFAULT_SPANISH_REFERENCES);
    onApplyReferences(DEFAULT_SPANISH_REFERENCES);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      {/* E. Carta de formantes */}
      <section
        aria-labelledby="carta-formantes-titulo"
        className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 flex flex-col"
      >
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
          <div>
            <h2
              id="carta-formantes-titulo"
              className="text-base font-semibold text-slate-900"
            >
              4. Carta de formantes (F1 vs F2)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Eje Y invertido (F1 bajo arriba) · Rombos: referencias del castellano · Puntos: ventanas detectadas
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setInvertF2((v) => !v)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {invertF2 ? 'Eje F2 normal' : 'Invertir eje F2'}
            </button>
            <button
              type="button"
              onClick={() => setShowCalibration((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Calibrar referencias</span>
            </button>
          </div>
        </div>

        <div className="w-full h-[360px]">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 20, right: 20, bottom: 24, left: 10 }}>
              <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" />
              <XAxis
                type="number"
                dataKey="f2"
                name="F2"
                unit=" Hz"
                domain={f2Domain}
                reversed={invertF2}
                tick={{ fontSize: 11, fill: '#475569' }}
                label={{
                  value: 'Segundo formante F2 (Hz)',
                  position: 'insideBottom',
                  offset: -14,
                  fontSize: 12,
                  fill: '#334155',
                }}
              />
              <YAxis
                type="number"
                dataKey="f1"
                name="F1"
                unit=" Hz"
                domain={f1Domain}
                reversed={true}
                tick={{ fontSize: 11, fill: '#475569' }}
                label={{
                  value: 'Primer formante F1 (Hz)',
                  angle: -90,
                  position: 'insideLeft',
                  fontSize: 12,
                  fill: '#334155',
                }}
              />
              <Tooltip content={<ScatterCustomTooltip />} cursor={{ strokeDasharray: '3 3' }} />
              <Legend verticalAlign="top" height={32} wrapperStyle={{ fontSize: '12px' }} />

              {VOWEL_LIST.map((v) => (
                <Scatter
                  key={v}
                  name={`Vocal ${v}`}
                  data={pointsByVowel[v]}
                  fill={VOWEL_COLORS[v]}
                  fillOpacity={0.65}
                  isAnimationActive={false}
                />
              ))}

              <Scatter
                name="Referencias"
                data={refScatterData}
                fill="#0F172A"
                shape={<ReferenceDotShape />}
                isAnimationActive={false}
              />

              {activePointData.length > 0 && (
                <Scatter
                  name="Instante actual"
                  data={activePointData}
                  fill="#0F172A"
                  shape={<ActivePlaybackDot />}
                  isAnimationActive={false}
                />
              )}
            </ScatterChart>
          </ResponsiveContainer>
        </div>

        {/* Panel de calibración de frecuencias de referencia */}
        {showCalibration && (
          <div className="mt-4 pt-4 border-t border-slate-200 bg-slate-50 rounded-md p-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
              <div className="text-xs font-semibold text-slate-800">
                Calibración de frecuencias de referencia (Hz)
              </div>
              <button
                type="button"
                onClick={handleRestoreDefaults}
                disabled={isAnalyzing}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Restaurar valores del castellano</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {draftRefs.map((ref) => (
                <div
                  key={ref.vowel}
                  className="bg-white border border-slate-200 rounded-md p-2.5 space-y-2"
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    <span
                      className="inline-block w-2.5 h-2.5 rounded-xs"
                      style={{ backgroundColor: VOWEL_COLORS[ref.vowel] }}
                    />
                    <span>Vocal {ref.vowel}</span>
                  </div>
                  <label className="block">
                    <span className="text-[11px] text-slate-500">F1 (Hz)</span>
                    <input
                      type="number"
                      min={150}
                      max={1500}
                      value={ref.f1}
                      onChange={(e) =>
                        handleUpdateDraft(ref.vowel, 'f1', e.target.value)
                      }
                      className="mt-0.5 w-full px-2 py-1 text-xs font-mono tabular-nums border border-slate-300 rounded-sm bg-white text-slate-900"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-500">F2 (Hz)</span>
                    <input
                      type="number"
                      min={400}
                      max={3800}
                      value={ref.f2}
                      onChange={(e) =>
                        handleUpdateDraft(ref.vowel, 'f2', e.target.value)
                      }
                      className="mt-0.5 w-full px-2 py-1 text-xs font-mono tabular-nums border border-slate-300 rounded-sm bg-white text-slate-900"
                    />
                  </label>
                </div>
              ))}
            </div>

            {calibrationError && (
              <p className="mt-2 text-xs text-red-700">{calibrationError}</p>
            )}

            <div className="mt-3 flex justify-end">
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={handleSaveCalibration}
                className="px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isAnalyzing ? 'Recalculando...' : 'Aplicar calibración y reanalizar'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* F. Gráfica de evolución temporal de F1 y F2 */}
      <section
        aria-labelledby="grafica-frecuencias-titulo"
        className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6 flex flex-col"
      >
        <div className="mb-4">
          <h2
            id="grafica-frecuencias-titulo"
            className="text-base font-semibold text-slate-900"
          >
            5. Evolución temporal de F1 y F2
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Trayectoria de los dos primeros formantes en Hz a lo largo de la grabación
          </p>
        </div>

        <div className="w-full h-[360px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={timeSeriesData}
              margin={{ top: 20, right: 20, bottom: 24, left: 10 }}
            >
              <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" />
              <XAxis
                type="number"
                dataKey="midTime"
                domain={[0, Math.max(0.1, totalDuration)]}
                tickFormatter={(v: number) => `${v.toFixed(2)}s`}
                tick={{ fontSize: 11, fill: '#475569' }}
                label={{
                  value: 'Tiempo (s)',
                  position: 'insideBottom',
                  offset: -14,
                  fontSize: 12,
                  fill: '#334155',
                }}
              />
              <YAxis
                domain={[0, 'auto']}
                tick={{ fontSize: 11, fill: '#475569' }}
                label={{
                  value: 'Frecuencia (Hz)',
                  angle: -90,
                  position: 'insideLeft',
                  fontSize: 12,
                  fill: '#334155',
                }}
              />
              <Tooltip content={<FrequencyTooltip />} />
              <Legend verticalAlign="top" height={32} wrapperStyle={{ fontSize: '12px' }} />

              {currentTime > 0 && (
                <ReferenceLine
                  x={currentTime}
                  stroke="#0F172A"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                />
              )}

              <Line
                type="monotone"
                dataKey="f1"
                name="F1 (Primer formante)"
                stroke="#2563EB"
                strokeWidth={2}
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="f2"
                name="F2 (Segundo formante)"
                stroke="#EA580C"
                strokeWidth={2}
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
};
