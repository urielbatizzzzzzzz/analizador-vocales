/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Activity } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioPlayerSection } from './components/AudioPlayerSection.tsx';
import { FileUploadSection } from './components/FileUploadSection.tsx';
import { FormantChartsSection } from './components/FormantChartsSection.tsx';
import { PredominantSummarySection } from './components/PredominantSummarySection.tsx';
import { TimelineAndTableSection } from './components/TimelineAndTableSection.tsx';
import {
  DEFAULT_SPANISH_REFERENCES,
  type AudioMetadata,
  type FullAnalysisResponse,
  type VowelReference,
  type WindowAnalysis,
} from './types/acoustic.ts';
import { inspectWavFileClient } from './utils/clientWavInspect.ts';

export default function App() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [metadata, setMetadata] = useState<AudioMetadata | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoadingSample, setIsLoadingSample] = useState<string | null>(null);

  const [windowSizeMs, setWindowSizeMs] = useState<number>(30);
  const [hopSizeMs, setHopSizeMs] = useState<number>(10);
  const [references, setReferences] = useState<VowelReference[]>(
    DEFAULT_SPANISH_REFERENCES
  );

  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysis, setAnalysis] = useState<FullAnalysisResponse | null>(null);

  // Estado del reproductor HTML5
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [playerDuration, setPlayerDuration] = useState<number>(0);
  const [volume, setVolume] = useState<number>(0.85);
  const [isMuted, setIsMuted] = useState<boolean>(false);

  // Limpiar URL de objeto al cambiar de archivo
  useEffect(() => {
    return () => {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  // Sincronización suave de tiempo durante la reproducción
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;

    const tick = () => {
      const el = audioRef.current;
      if (el) {
        setCurrentTime(el.currentTime);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const handleSelectFile = useCallback(async (file: File) => {
    setErrorMessage(null);
    setIsPlaying(false);
    setCurrentTime(0);

    try {
      const inspected = await inspectWavFileClient(file);
      const nextUrl = URL.createObjectURL(file);

      setSelectedFile(file);
      setMetadata(inspected);
      setPlayerDuration(inspected.durationSeconds);
      setAudioUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
      setAnalysis(null);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo validar el archivo WAV seleccionado.';
      setErrorMessage(msg);
      setSelectedFile(null);
      setMetadata(null);
      setAnalysis(null);
      setAudioUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    }
  }, []);

  const runAnalysis = useCallback(
    async (
      fileToAnalyze: File,
      winMs: number,
      hopMs: number,
      refs: VowelReference[]
    ) => {
      setIsAnalyzing(true);
      setErrorMessage(null);

      try {
        const formData = new FormData();
        formData.append('file', fileToAnalyze, fileToAnalyze.name);
        formData.append('window_size_ms', String(winMs));
        formData.append('hop_size_ms', String(hopMs));
        formData.append('references_json', JSON.stringify(refs));

        const res = await fetch('/api/analyze', {
          method: 'POST',
          body: formData,
        });

        const body = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(
            body?.error || body?.detail || 'Error al analizar el archivo WAV en el servidor.'
          );
        }

        const result = body as FullAnalysisResponse;
        setAnalysis(result);
        setMetadata(result.metadata);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'No se pudo completar el análisis acústico.';
        setErrorMessage(msg);
      } finally {
        setIsAnalyzing(false);
      }
    },
    []
  );

  const handleLoadSample = useCallback(
    async (sampleId: string) => {
      setIsLoadingSample(sampleId);
      setErrorMessage(null);
      try {
        const res = await fetch(`/api/samples/${encodeURIComponent(sampleId)}`);
        if (!res.ok) {
          throw new Error('No se pudo descargar la muestra de audio WAV.');
        }
        const blob = await res.blob();
        const fileName =
          sampleId === 'AEIOU'
            ? 'secuencia_a_e_i_o_u.wav'
            : `vocal_${sampleId.toLowerCase()}.wav`;
        const file = new File([blob], fileName, { type: 'audio/wav' });

        await handleSelectFile(file);
        await runAnalysis(file, windowSizeMs, hopSizeMs, references);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Error al cargar la muestra WAV.';
        setErrorMessage(msg);
      } finally {
        setIsLoadingSample(null);
      }
    },
    [handleSelectFile, runAnalysis, windowSizeMs, hopSizeMs, references]
  );

  const handleAnalyzeClick = () => {
    if (!selectedFile) {
      setErrorMessage('Primero debes cargar un archivo WAV válido.');
      return;
    }
    runAnalysis(selectedFile, windowSizeMs, hopSizeMs, references);
  };

  const handleApplyReferences = (nextRefs: VowelReference[]) => {
    setReferences(nextRefs);
    if (selectedFile) {
      runAnalysis(selectedFile, windowSizeMs, hopSizeMs, nextRefs);
    }
  };

  const handleReanalyzeIntervals = () => {
    if (selectedFile) {
      runAnalysis(selectedFile, windowSizeMs, hopSizeMs, references);
    }
  };

  // Controles del reproductor
  const handleTogglePlay = () => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (el.paused) {
      el.play().catch(() => {
        setErrorMessage('No se pudo iniciar la reproducción del audio en el navegador.');
      });
    } else {
      el.pause();
    }
  };

  const handleSeek = (timeSec: number) => {
    const el = audioRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(playerDuration || 0, timeSec));
    el.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    setIsMuted(val === 0);
    if (audioRef.current) {
      audioRef.current.volume = val;
      audioRef.current.muted = val === 0;
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (audioRef.current) {
      audioRef.current.muted = nextMuted;
    }
  };

  // Ventana acústica activa según el tiempo actual de reproducción
  const activeWindow: WindowAnalysis | null = useMemo(() => {
    if (!analysis || analysis.windows.length === 0) return null;
    if (!isPlaying && currentTime === 0) return null;
    const exact = analysis.windows.find(
      (w) => currentTime >= w.startTime && currentTime <= w.endTime
    );
    if (exact) return exact;
    // Si está entre desplazamientos, devolver la más cercana por midTime
    let closest = analysis.windows[0];
    let minDiff = Math.abs(closest.midTime - currentTime);
    for (const w of analysis.windows) {
      const diff = Math.abs(w.midTime - currentTime);
      if (diff < minDiff) {
        minDiff = diff;
        closest = w;
      }
    }
    return minDiff <= 0.05 ? closest : null;
  }, [analysis, currentTime, isPlaying]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Elemento de audio nativo sincronizado */}
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const dur = e.currentTarget.duration;
            if (Number.isFinite(dur) && dur > 0) {
              setPlayerDuration(dur);
            }
            e.currentTarget.volume = volume;
            e.currentTarget.muted = isMuted;
          }}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentTime(playerDuration);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        />
      )}

      {/* Encabezado */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            ANALIZADOR DE VOCALES
          </h1>
          <p className="mt-1 text-sm sm:text-base text-slate-600 max-w-3xl">
            Identificación de vocales mediante el análisis de formantes acústicos F1 y F2
          </p>
        </div>
      </header>

      <main className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* A. Carga de archivo */}
        <FileUploadSection
          metadata={metadata}
          errorMessage={errorMessage}
          isLoadingSample={isLoadingSample}
          onSelectFile={handleSelectFile}
          onLoadSample={handleLoadSample}
        />

        {/* B. Reproductor de audio */}
        <AudioPlayerSection
          audioUrl={audioUrl}
          fileName={metadata?.fileName ?? null}
          isPlaying={isPlaying}
          currentTime={currentTime}
          duration={playerDuration}
          volume={volume}
          isMuted={isMuted}
          waveformPreview={analysis?.waveformPreview ?? []}
          activeWindow={activeWindow}
          onTogglePlay={handleTogglePlay}
          onSeek={handleSeek}
          onVolumeChange={handleVolumeChange}
          onToggleMute={handleToggleMute}
        />

        {/* C. Botón de análisis completo */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white border border-slate-200 rounded-lg px-5 py-4">
          <div className="text-sm text-slate-600">
            {selectedFile
              ? `Listo para analizar "${selectedFile.name}" con ventanas de ${windowSizeMs} ms y desplazamiento de ${hopSizeMs} ms.`
              : 'Carga un archivo WAV o selecciona una muestra de prueba para ejecutar el análisis de formantes.'}
          </div>

          <button
            type="button"
            disabled={!selectedFile || isAnalyzing}
            onClick={handleAnalyzeClick}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <Activity className="w-4 h-4" aria-hidden="true" />
            <span>
              {isAnalyzing ? 'ANALIZANDO FORMANTES...' : 'ANALIZAR AUDIO COMPLETO'}
            </span>
          </button>
        </div>

        {/* Resultados completos tras ejecutar el análisis real */}
        {analysis && (
          <>
            {/* Tarjeta de vocal predominante + tabla de las 5 vocales */}
            <PredominantSummarySection
              summary={analysis.summary}
              vowelStats={analysis.vowelStats}
            />

            {/* Gráficas: Carta de formantes + Evolución temporal F1 y F2 */}
            <FormantChartsSection
              windows={analysis.windows}
              references={analysis.references}
              activeWindow={activeWindow}
              currentTime={currentTime}
              totalDuration={analysis.summary.totalDuration}
              isAnalyzing={isAnalyzing}
              onApplyReferences={handleApplyReferences}
            />

            {/* Reconocimiento por intervalos, línea de tiempo, tabla y exportación */}
            <TimelineAndTableSection
              analysis={analysis}
              windowSizeMs={windowSizeMs}
              hopSizeMs={hopSizeMs}
              currentTime={currentTime}
              isPlaying={isPlaying}
              isAnalyzing={isAnalyzing}
              activeWindow={activeWindow}
              onChangeWindowParams={(winMs, hopMs) => {
                setWindowSizeMs(winMs);
                setHopSizeMs(hopMs);
              }}
              onReanalyze={handleReanalyzeIntervals}
              onSeek={handleSeek}
            />
          </>
        )}
      </main>
    </div>
  );
}
