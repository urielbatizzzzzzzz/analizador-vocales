import React, { useRef, useState } from 'react';
import { AlertCircle, FileAudio, Upload } from 'lucide-react';
import type { AudioMetadata } from '../types/acoustic.ts';
import { formatBytes, formatTimeSec } from '../utils/clientWavInspect.ts';

interface FileUploadSectionProps {
  metadata: AudioMetadata | null;
  errorMessage: string | null;
  isLoadingSample: string | null;
  onSelectFile: (file: File) => void;
  onLoadSample: (sampleId: string) => void;
}

const SAMPLE_OPTIONS: Array<{ id: string; label: string }> = [
  { id: 'A', label: 'Muestra A' },
  { id: 'E', label: 'Muestra E' },
  { id: 'I', label: 'Muestra I' },
  { id: 'O', label: 'Muestra O' },
  { id: 'U', label: 'Muestra U' },
  { id: 'AEIOU', label: 'Secuencia A-E-I-O-U' },
];

export const FileUploadSection: React.FC<FileUploadSectionProps> = ({
  metadata,
  errorMessage,
  isLoadingSample,
  onSelectFile,
  onLoadSample,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onSelectFile(files[0]);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    handleFiles(e.dataTransfer.files);
  };

  return (
    <section
      aria-labelledby="carga-archivo-titulo"
      className="bg-white border border-slate-200 rounded-lg p-5 sm:p-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
        <div>
          <h2
            id="carga-archivo-titulo"
            className="text-base font-semibold text-slate-900"
          >
            1. Carga de archivo WAV
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Seleccione o arrastre una grabación en formato WAV sin comprimir (PCM o IEEE Float).
          </p>
        </div>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          <Upload className="w-4 h-4" aria-hidden="true" />
          <span>Seleccionar archivo WAV</span>
        </button>

        <input
          ref={inputRef}
          type="file"
          accept=".wav,audio/wav,audio/x-wav"
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {/* Área para arrastrar y soltar */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
        }}
        onDrop={handleDrop}
        className={`border border-dashed rounded-md px-5 py-6 text-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
          isDragging
            ? 'border-blue-600 bg-blue-50/70'
            : 'border-slate-300 bg-slate-50/70 hover:bg-slate-100/70 hover:border-slate-400'
        }`}
      >
        <div className="flex flex-col items-center gap-2">
          <FileAudio className="w-7 h-7 text-slate-500" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-800">
            Arrastra y suelta tu archivo .wav aquí, o haz clic para examinar
          </p>
          <p className="text-xs text-slate-500">
            Formatos admitidos: WAV mono o estéreo · Muestreo recomendado: 8 kHz a 48 kHz · Máximo 30 MB
          </p>
        </div>
      </div>

      {/* Muestras reales de prueba con vocales sostenidas */}
      <div className="mt-4 pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2.5">
        <span className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
          Pruebas con vocales reales WAV:
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {SAMPLE_OPTIONS.map((opt) => {
            const busy = isLoadingSample === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={isLoadingSample !== null}
                onClick={() => onLoadSample(opt.id)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {busy ? 'Cargando...' : opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Mensajes de error */}
      {errorMessage && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 p-3.5 bg-red-50 border border-red-200 rounded-md text-sm text-red-800"
        >
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Metadatos del archivo WAV cargado */}
      {metadata && (
        <div className="mt-4 pt-4 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-5 gap-4">
          <div className="col-span-2 sm:col-span-1">
            <div className="text-xs text-slate-500">Archivo</div>
            <div
              className="text-sm font-medium text-slate-900 truncate mt-0.5"
              title={metadata.fileName}
            >
              {metadata.fileName}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Duración</div>
            <div className="text-sm font-mono tabular-nums font-medium text-slate-900 mt-0.5">
              {formatTimeSec(metadata.durationSeconds)} ({metadata.durationSeconds.toFixed(2)} s)
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Frecuencia de muestreo</div>
            <div className="text-sm font-mono tabular-nums font-medium text-slate-900 mt-0.5">
              {metadata.sampleRate.toLocaleString('es-ES')} Hz
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Canales</div>
            <div className="text-sm font-mono tabular-nums font-medium text-slate-900 mt-0.5">
              {metadata.channels === 1
                ? '1 (Mono)'
                : metadata.channels === 2
                  ? '2 (Estéreo → Mono)'
                  : `${metadata.channels} canales`}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Tamaño</div>
            <div className="text-sm font-mono tabular-nums font-medium text-slate-900 mt-0.5">
              {formatBytes(metadata.fileSizeBytes)}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
