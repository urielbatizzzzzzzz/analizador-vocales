"""
Módulo de Procesamiento Digital de Señales (DSP) para extracción de formantes F1 y F2
y reconocimiento de vocales del español mediante SciPy, NumPy y Parselmouth (Praat Burg).
"""

from __future__ import annotations

import io
import math
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import parselmouth
from scipy.io import wavfile

VOWEL_LIST = ["A", "E", "I", "O", "U"]

DEFAULT_REFERENCES: List[Dict[str, Any]] = [
    {"vowel": "A", "f1": 699.0, "f2": 1471.0},
    {"vowel": "E", "f1": 457.0, "f2": 1926.0},
    {"vowel": "I", "f1": 313.0, "f2": 2200.0},
    {"vowel": "O", "f1": 495.0, "f2": 1070.0},
    {"vowel": "U", "f1": 349.0, "f2": 877.0},
]


class WavProcessingError(ValueError):
    """Error controlado durante la lectura o validación de archivos WAV."""


def read_and_validate_wav(raw_bytes: bytes, file_name: str) -> Tuple[np.ndarray, Dict[str, Any]]:
    """
    Paso 1: Lee el archivo WAV mediante SciPy, extrae metadatos y convierte
    señales estéreo o multicanal a mono en punto flotante [-1.0, 1.0].
    """
    if not raw_bytes or len(raw_bytes) < 44:
        raise WavProcessingError(
            "El archivo es demasiado pequeño o está vacío para ser un WAV válido."
        )

    if raw_bytes[:4] != b"RIFF" or raw_bytes[8:12] != b"WAVE":
        raise WavProcessingError(
            "Formato inválido: el archivo no posee una cabecera RIFF/WAVE válida."
        )

    try:
        sample_rate, data = wavfile.read(io.BytesIO(raw_bytes))
    except Exception as exc:
        raise WavProcessingError(f"No se pudo leer el archivo WAV: {exc}") from exc

    if data.size == 0:
        raise WavProcessingError("El archivo WAV está vacío y no contiene muestras de audio.")

    if data.ndim == 1:
        channels = 1
        total_samples = int(data.shape[0])
        mono_raw = data.astype(np.float64)
    else:
        channels = int(data.shape[1])
        total_samples = int(data.shape[0])
        mono_raw = np.mean(data.astype(np.float64), axis=1)

    if sample_rate < 4000 or sample_rate > 192000:
        raise WavProcessingError(
            f"Frecuencia de muestreo fuera de rango ({sample_rate} Hz)."
        )

    duration_seconds = total_samples / float(sample_rate)
    if duration_seconds < 0.03:
        raise WavProcessingError(
            "El audio es demasiado corto (menor a 30 ms) para calcular formantes."
        )

    # Conversión a valores flotantes normalizados según el tipo de muestra original
    dtype = data.dtype
    if np.issubdtype(dtype, np.integer):
        info = np.iinfo(dtype)
        if dtype == np.uint8:
            samples = (mono_raw - 128.0) / 128.0
        else:
            scale = float(max(abs(info.min), info.max))
            samples = mono_raw / scale
        bits_per_sample = info.bits
        audio_format_name = f"PCM {bits_per_sample}-bit"
    elif np.issubdtype(dtype, np.floating):
        samples = np.nan_to_num(mono_raw, nan=0.0, posinf=0.0, neginf=0.0)
        bits_per_sample = dtype.itemsize * 8
        audio_format_name = f"IEEE Float {bits_per_sample}-bit"
    else:
        raise WavProcessingError(f"Tipo de dato de audio no soportado: {dtype}")

    metadata = {
        "fileName": file_name,
        "fileSizeBytes": len(raw_bytes),
        "sampleRate": int(sample_rate),
        "channels": channels,
        "bitsPerSample": int(bits_per_sample),
        "totalSamples": total_samples,
        "durationSeconds": round(duration_seconds, 4),
        "audioFormatName": audio_format_name,
    }
    return samples, metadata


def preprocess_signal(samples: np.ndarray) -> Tuple[np.ndarray, float]:
    """
    Paso 2: Eliminación de componente DC y normalización de amplitud.
    """
    dc_removed = samples - float(np.mean(samples))
    peak = float(np.max(np.abs(dc_removed))) if dc_removed.size > 0 else 0.0
    if peak < 1e-6:
        return dc_removed, peak
    normalized = dc_removed * (0.95 / peak)
    return normalized, peak


def classify_vowel_euclidean(
    f1: float,
    f2: float,
    references: List[Dict[str, Any]],
) -> Tuple[str, float, float]:
    """
    Paso 5: Clasificador de distancia euclidiana normalizada respecto a las
    vocales de referencia del castellano.
    """
    ref_f1 = np.array([float(r["f1"]) for r in references], dtype=np.float64)
    ref_f2 = np.array([float(r["f2"]) for r in references], dtype=np.float64)

    mean_f1 = float(np.mean(ref_f1))
    mean_f2 = float(np.mean(ref_f2))
    std_f1 = max(50.0, float(np.std(ref_f1)))
    std_f2 = max(100.0, float(np.std(ref_f2)))

    nf1 = (f1 - mean_f1) / std_f1
    nf2 = (f2 - mean_f2) / std_f2

    dists: List[Tuple[str, float]] = []
    for ref in references:
        rf1 = (float(ref["f1"]) - mean_f1) / std_f1
        rf2 = (float(ref["f2"]) - mean_f2) / std_f2
        d = math.hypot(nf1 - rf1, nf2 - rf2)
        dists.append((str(ref["vowel"]), d))

    dists.sort(key=lambda item: item[1])
    best_vowel, best_dist = dists[0]

    if best_dist > 2.85:
        return "Indeterminado", 0.0, round(best_dist, 3)

    weights = [math.exp(-d * 2.4) for _, d in dists]
    w_sum = sum(weights)
    softmax_prob = weights[0] / w_sum if w_sum > 1e-12 else 0.0
    proximity = math.exp(-0.12 * best_dist * best_dist)
    confidence = max(0.0, min(0.999, softmax_prob * proximity))

    return best_vowel, round(confidence, 3), round(best_dist, 3)


def apply_temporal_smoothing(windows: List[Dict[str, Any]]) -> None:
    """
    Suavizado temporal por ventana deslizante sobre segmentos sonoros consecutivos.
    """
    original = [w["vowel"] for w in windows]
    radius = 2
    n = len(windows)

    for i in range(n):
        if original[i] == "Indeterminado":
            continue
        scores = {v: 0.0 for v in VOWEL_LIST}
        for j in range(max(0, i - radius), min(n, i + radius + 1)):
            lbl = original[j]
            if lbl == "Indeterminado":
                continue
            penalty = 1.35 if j == i else 1.0 / (1.0 + 0.35 * abs(j - i))
            scores[lbl] += max(0.2, float(windows[j]["confidence"])) * penalty

        best_vowel = max(VOWEL_LIST, key=lambda v: scores[v])
        windows[i]["vowel"] = best_vowel


def analyze_wav_formants(
    raw_bytes: bytes,
    file_name: str,
    window_size_ms: float = 30.0,
    hop_size_ms: float = 10.0,
    references: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Ejecuta el análisis acústico completo mediante Parselmouth (método Burg),
    ventaneo Hamming para detección de energía/silencios, validación de F0 y
    cálculo de estadísticas basadas en duración acumulada.
    """
    window_size_ms = max(15.0, min(100.0, float(window_size_ms)))
    hop_size_ms = max(5.0, min(window_size_ms, float(hop_size_ms)))
    active_refs = references if references and len(references) == 5 else DEFAULT_REFERENCES

    samples, metadata = read_and_validate_wav(raw_bytes, file_name)
    normalized, peak = preprocess_signal(samples)
    sr = metadata["sampleRate"]
    duration = metadata["durationSeconds"]

    # Envolvente de forma de onda de 220 puntos
    step_wave = max(1, len(samples) // 220)
    waveform_preview = [
        round(float(np.max(np.abs(samples[i : i + step_wave]))), 3)
        for i in range(0, len(samples), step_wave)
    ][:220]

    if peak < 1e-6:
        return {
            "metadata": metadata,
            "summary": {
                "predominantVowel": "Indeterminado",
                "predominantPercentage": 0.0,
                "predominantDuration": 0.0,
                "predominantSegments": 0,
                "totalWindows": 0,
                "voicedWindows": 0,
                "classifiedWindows": 0,
                "indeterminateWindows": 0,
                "classifiedDuration": 0.0,
                "totalDuration": round(duration, 3),
                "silenceDuration": round(duration, 3),
                "analysisEngine": "Parselmouth (Praat Burg LPC)",
                "windowSizeMs": window_size_ms,
                "hopSizeMs": hop_size_ms,
                "diagnosticMessage": (
                    "El archivo contiene únicamente silencio o amplitud imperceptible."
                ),
            },
            "vowelStats": [
                {
                    "vowel": v,
                    "windowCount": 0,
                    "segmentCount": 0,
                    "durationSeconds": 0.0,
                    "percentage": 0.0,
                    "meanF1": None,
                    "meanF2": None,
                }
                for v in VOWEL_LIST
            ],
            "windows": [],
            "references": active_refs,
            "waveformPreview": waveform_preview,
        }

    # Paso 3 & 4: Objeto Sound de Parselmouth con preénfasis desde 50 Hz y método Burg
    sound = parselmouth.Sound(normalized, sampling_frequency=float(sr))
    max_formant = min(5500.0, 0.49 * sr)
    formant_obj = sound.to_formant_burg(
        time_step=hop_size_ms / 1000.0,
        max_number_of_formants=5.0,
        maximum_formant=max_formant,
        window_length=window_size_ms / 1000.0,
        pre_emphasis_from=50.0,
    )
    pitch_obj = sound.to_pitch(
        time_step=hop_size_ms / 1000.0,
        pitch_floor=65.0,
        pitch_ceiling=450.0,
    )

    win_samples = max(32, int(round((window_size_ms / 1000.0) * sr)))
    hop_samples = max(16, int(round((hop_size_ms / 1000.0) * sr)))
    hamming = np.hamming(win_samples)

    frame_starts = list(range(0, max(1, len(normalized) - win_samples + 1), hop_samples))
    rms_values = []
    for start in frame_starts:
        seg = normalized[start : start + win_samples] * hamming
        rms_values.append(float(np.sqrt(np.mean(seg * seg))))

    noise_floor = float(np.percentile(rms_values, 10)) if rms_values else 0.0
    vad_threshold = max(0.012, noise_floor * 1.8)

    windows: List[Dict[str, Any]] = []
    for idx, start in enumerate(frame_starts):
        start_time = start / float(sr)
        end_time = min(duration, (start + win_samples) / float(sr))
        mid_time = 0.5 * (start_time + end_time)
        rms = rms_values[idx]
        rms_db = round(20.0 * math.log10(max(rms, 1e-6)), 1)

        if rms < vad_threshold:
            windows.append(
                {
                    "index": idx,
                    "startTime": round(start_time, 3),
                    "endTime": round(end_time, 3),
                    "midTime": round(mid_time, 3),
                    "f1": None,
                    "f2": None,
                    "f3": None,
                    "f0": None,
                    "rmsDb": rms_db,
                    "isVoiced": False,
                    "vowel": "Indeterminado",
                    "confidence": 0.0,
                    "distance": None,
                }
            )
            continue

        f0_val = float(pitch_obj.get_value_at_time(mid_time))
        is_voiced = not math.isnan(f0_val) and 60.0 <= f0_val <= 460.0

        if not is_voiced:
            windows.append(
                {
                    "index": idx,
                    "startTime": round(start_time, 3),
                    "endTime": round(end_time, 3),
                    "midTime": round(mid_time, 3),
                    "f1": None,
                    "f2": None,
                    "f3": None,
                    "f0": None,
                    "rmsDb": rms_db,
                    "isVoiced": False,
                    "vowel": "Indeterminado",
                    "confidence": 0.0,
                    "distance": None,
                }
            )
            continue

        f1 = float(formant_obj.get_value_at_time(1, mid_time))
        f2 = float(formant_obj.get_value_at_time(2, mid_time))
        f3 = float(formant_obj.get_value_at_time(3, mid_time))

        valid_formants = (
            not math.isnan(f1)
            and not math.isnan(f2)
            and 190.0 <= f1 <= 1050.0
            and 550.0 <= f2 <= 3050.0
            and (f2 - f1) >= 120.0
            and abs(f1 - f0_val) >= 35.0
        )

        if not valid_formants:
            windows.append(
                {
                    "index": idx,
                    "startTime": round(start_time, 3),
                    "endTime": round(end_time, 3),
                    "midTime": round(mid_time, 3),
                    "f1": None,
                    "f2": None,
                    "f3": None,
                    "f0": round(f0_val, 1),
                    "rmsDb": rms_db,
                    "isVoiced": True,
                    "vowel": "Indeterminado",
                    "confidence": 0.0,
                    "distance": None,
                }
            )
            continue

        vowel, confidence, distance = classify_vowel_euclidean(f1, f2, active_refs)
        windows.append(
            {
                "index": idx,
                "startTime": round(start_time, 3),
                "endTime": round(end_time, 3),
                "midTime": round(mid_time, 3),
                "f1": round(f1, 1),
                "f2": round(f2, 1),
                "f3": None if math.isnan(f3) else round(f3, 1),
                "f0": round(f0_val, 1),
                "rmsDb": rms_db,
                "isVoiced": True,
                "vowel": vowel,
                "confidence": confidence,
                "distance": distance,
            }
        )

    apply_temporal_smoothing(windows)

    # Paso 6: Estadísticas basadas en duración acumulada
    hop_sec = hop_samples / float(sr)
    counts = {v: 0 for v in VOWEL_LIST}
    durations = {v: 0.0 for v in VOWEL_LIST}
    segments = {v: 0 for v in VOWEL_LIST}
    f1_acc: Dict[str, List[float]] = {v: [] for v in VOWEL_LIST}
    f2_acc: Dict[str, List[float]] = {v: [] for v in VOWEL_LIST}

    voiced_windows = 0
    classified_windows = 0
    indeterminate_windows = 0
    prev_vowel = "Indeterminado"

    for idx, w in enumerate(windows):
        if w["isVoiced"]:
            voiced_windows += 1
        step_dur = (
            min(hop_sec, max(0.0, w["endTime"] - w["startTime"]))
            if idx == len(windows) - 1
            else hop_sec
        )
        lbl = w["vowel"]
        if lbl == "Indeterminado":
            indeterminate_windows += 1
            prev_vowel = "Indeterminado"
        else:
            classified_windows += 1
            counts[lbl] += 1
            durations[lbl] += step_dur
            if lbl != prev_vowel:
                segments[lbl] += 1
            if w["f1"] is not None:
                f1_acc[lbl].append(float(w["f1"]))
            if w["f2"] is not None:
                f2_acc[lbl].append(float(w["f2"]))
            prev_vowel = lbl

    classified_duration = sum(durations.values())
    silence_duration = max(0.0, duration - classified_duration)

    vowel_stats = []
    for v in VOWEL_LIST:
        dur = durations[v]
        pct = (dur / classified_duration * 100.0) if classified_duration > 0 else 0.0
        vowel_stats.append(
            {
                "vowel": v,
                "windowCount": counts[v],
                "segmentCount": segments[v],
                "durationSeconds": round(dur, 3),
                "percentage": round(pct, 2),
                "meanF1": round(float(np.mean(f1_acc[v])), 1) if f1_acc[v] else None,
                "meanF2": round(float(np.mean(f2_acc[v])), 1) if f2_acc[v] else None,
            }
        )

    predominant_vowel = "Indeterminado"
    predominant_duration = 0.0
    predominant_percentage = 0.0
    predominant_segments = 0

    if classified_duration > 0:
        best_stat = max(vowel_stats, key=lambda s: s["durationSeconds"])
        if best_stat["durationSeconds"] > 0:
            predominant_vowel = best_stat["vowel"]
            predominant_duration = best_stat["durationSeconds"]
            predominant_percentage = best_stat["percentage"]
            predominant_segments = best_stat["segmentCount"]

    return {
        "metadata": metadata,
        "summary": {
            "predominantVowel": predominant_vowel,
            "predominantPercentage": predominant_percentage,
            "predominantDuration": predominant_duration,
            "predominantSegments": predominant_segments,
            "totalWindows": len(windows),
            "voicedWindows": voiced_windows,
            "classifiedWindows": classified_windows,
            "indeterminateWindows": indeterminate_windows,
            "classifiedDuration": round(classified_duration, 3),
            "totalDuration": round(duration, 3),
            "silenceDuration": round(silence_duration, 3),
            "analysisEngine": "Parselmouth (Praat Burg LPC)",
            "windowSizeMs": window_size_ms,
            "hopSizeMs": hop_size_ms,
            "diagnosticMessage": (
                "No se detectaron segmentos vocálicos válidos en el audio."
                if classified_windows == 0
                else None
            ),
        },
        "vowelStats": vowel_stats,
        "windows": windows,
        "references": active_refs,
        "waveformPreview": waveform_preview,
    }
