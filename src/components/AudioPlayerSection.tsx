import React from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { VOWEL_COLORS, type WindowAnalysis } from '../types/acoustic.ts';
import { formatTimeSec } from '../utils/clientWavInspect.ts';

interface AudioPlayerSectionProps {
  audioUrl: string | null;
  fileName: string | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  waveformPreview: number[];
  activeWindow: WindowAnalysis | null;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
}

export const AudioPlayerSection: React.FC<AudioPlayerSectionProps> = ({
  audioUrl,
  fileName,
  isPlaying,
  currentTime,
  duration,
  volume,
  isMuted,
  waveformPreview,
  activeWindow,
  onTogglePlay,
  onSeek,
  onVolumeChange,
  onToggleMute,
}) => {
  const safeDuration = duration > 0 ? duration : 0;
  const progressPct =
    safeDuration > 0 ? Math.min(100, Math.max(0, (currentTime / safeDuration) * 100)) : 0;

  return (
    <section
      aria-labelledby="reproductor-titulo"
      className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
        <div>
          <h2 id="reproductor-titulo" className="text-base font-semibold text-slate-900">
            2. Reproductor de audio
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {fileName
              ? `Archivo cargado: ${fileName}`
              : 'Cargue un archivo WAV para habilitar la reproducción sincronizada.'}
          </p>
        </div>

        {/* Lectura en tiempo real durante la reproducción */}
        {activeWindow && (
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-700">
            <span>
              Vocal actual:{' '}
              <strong
                className="font-sans font-semibold"
                style={{ color: VOWEL_COLORS[activeWindow.vowel] }}
              >
                {activeWindow.vowel}
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>
              F1: {activeWindow.f1 !== null ? `${activeWindow.f1.toFixed(0)} Hz` : '—'}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>
              F2: {activeWindow.f2 !== null ? `${activeWindow.f2.toFixed(0)} Hz` : '—'}
            </span>
          </div>
        )}
      </div>

      {/* Forma de onda real si ya fue analizada */}
      {waveformPreview.length > 0 && (
        <div
          className="mb-3 h-14 bg-slate-50 border border-slate-200 rounded-md px-2 py-1.5 flex items-center gap-[2px] cursor-pointer overflow-hidden"
          onClick={(e) => {
            if (!audioUrl || safeDuration <= 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            onSeek(ratio * safeDuration);
          }}
          title="Haz clic en la forma de onda para desplazarte"
        >
          {waveformPreview.map((amp, idx) => {
            const barPct = (idx / waveformPreview.length) * 100;
            const passed = barPct <= progressPct;
            const heightPct = Math.max(8, Math.min(100, amp * 100));
            return (
              <div
                key={idx}
                className="flex-1 rounded-xs transition-colors"
                style={{
                  height: `${heightPct}%`,
                  backgroundColor: passed ? '#2563EB' : '#CBD5E1',
                }}
              />
            );
          })}
        </div>
      )}

      {/* Controles principales */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!audioUrl || isPlaying}
            onClick={onTogglePlay}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            <span>Reproducir</span>
          </button>

          <button
            type="button"
            disabled={!audioUrl || !isPlaying}
            onClick={onTogglePlay}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:bg-slate-100 disabled:text-slate-400 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <Pause className="w-4 h-4" aria-hidden="true" />
            <span>Pausar</span>
          </button>
        </div>

        {/* Barra de progreso y tiempos */}
        <div className="flex-1 flex items-center gap-3">
          <span className="text-xs font-mono tabular-nums text-slate-700 w-16 shrink-0">
            {formatTimeSec(currentTime)}
          </span>

          <input
            type="range"
            aria-label="Barra de progreso de reproducción"
            min={0}
            max={safeDuration || 1}
            step={0.01}
            disabled={!audioUrl || safeDuration <= 0}
            value={Math.min(currentTime, safeDuration)}
            onChange={(e) => onSeek(Number(e.target.value))}
            className="flex-1 accent-blue-600 cursor-pointer disabled:cursor-not-allowed"
          />

          <span className="text-xs font-mono tabular-nums text-slate-500 w-16 text-right shrink-0">
            {formatTimeSec(safeDuration)}
          </span>
        </div>

        {/* Control de volumen */}
        <div className="flex items-center gap-2 sm:w-40 shrink-0">
          <button
            type="button"
            disabled={!audioUrl}
            onClick={onToggleMute}
            aria-label={isMuted ? 'Activar sonido' : 'Silenciar'}
            className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md disabled:opacity-40 cursor-pointer"
          >
            {isMuted || volume === 0 ? (
              <VolumeX className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
          <input
            type="range"
            aria-label="Control de volumen"
            min={0}
            max={1}
            step={0.05}
            disabled={!audioUrl}
            value={isMuted ? 0 : volume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            className="w-full accent-slate-800 cursor-pointer disabled:cursor-not-allowed"
          />
        </div>
      </div>
    </section>
  );
};
