"""
API REST en FastAPI para el Analizador de Vocales mediante Formantes F1 y F2.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from dsp.analyzer import DEFAULT_REFERENCES, WavProcessingError, analyze_wav_formants

app = FastAPI(
    title="Analizador de Vocales mediante Formantes F1 y F2",
    description="API acústica con Parselmouth (Burg), NumPy y SciPy para reconocimiento de vocales del español.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

SAMPLES_DIR = Path(__file__).resolve().parent.parent / "public" / "samples"


@app.get("/api/health")
def health_check() -> Dict[str, str]:
    return {"status": "ok", "engine": "FastAPI + Parselmouth (Burg)"}


@app.post("/api/analyze")
async def analyze_audio(
    file: UploadFile = File(...),
    window_size_ms: float = Form(30.0),
    hop_size_ms: float = Form(10.0),
    references_json: Optional[str] = Form(None),
) -> Dict[str, Any]:
    filename = file.filename or "audio.wav"
    if not filename.lower().endswith(".wav"):
        raise HTTPException(
            status_code=400,
            detail="Solo se admiten archivos con extensión .wav.",
        )

    raw_bytes = await file.read()
    if len(raw_bytes) > 50 * 1024 * 1024:
        raise HTTPException(
            status_code=413,
            detail="El archivo excede el límite máximo permitido de 50 MB.",
        )

    references: Optional[List[Dict[str, Any]]] = None
    if references_json:
        try:
            parsed_refs = json.loads(references_json)
            if isinstance(parsed_refs, list) and len(parsed_refs) == 5:
                references = parsed_refs
        except Exception as exc:
            raise HTTPException(
                status_code=400,
                detail=f"Formato inválido en las frecuencias de referencia: {exc}",
            ) from exc

    try:
        result = analyze_wav_formants(
            raw_bytes=raw_bytes,
            file_name=filename,
            window_size_ms=window_size_ms,
            hop_size_ms=hop_size_ms,
            references=references or DEFAULT_REFERENCES,
        )
        return result
    except WavProcessingError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Error interno durante la extracción de formantes: {exc}",
        ) from exc


@app.get("/api/samples/{sample_id}")
def get_sample_wav(sample_id: str) -> Response:
    safe_map = {
        "a": "vocal_a.wav",
        "e": "vocal_e.wav",
        "i": "vocal_i.wav",
        "o": "vocal_o.wav",
        "u": "vocal_u.wav",
        "secuencia": "secuencia_a_e_i_o_u.wav",
        "aeiou": "secuencia_a_e_i_o_u.wav",
    }
    target_name = safe_map.get(sample_id.lower())
    if not target_name:
        raise HTTPException(status_code=404, detail="Muestra de vocal no encontrada.")

    target_path = (SAMPLES_DIR / target_name).resolve()
    if not str(target_path).startswith(str(SAMPLES_DIR.resolve()) + os.sep):
        raise HTTPException(status_code=400, detail="Ruta de muestra inválida.")

    if not target_path.exists():
        raise HTTPException(
            status_code=404,
            detail="El archivo WAV de muestra no está generado en public/samples.",
        )

    return Response(
        content=target_path.read_bytes(),
        media_type="audio/wav",
        headers={"Content-Disposition": f'inline; filename="{target_name}"'},
    )
