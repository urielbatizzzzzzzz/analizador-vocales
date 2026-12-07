# Analizador de Vocales mediante Formantes F1 y F2

Aplicación web completa para leer archivos de audio **WAV**, extraer sus formantes acústicos **F1** y **F2** mediante el método **Burg** y reconocer las cinco vocales del español (**A, E, I, O, U**) tanto de forma global como por intervalos de tiempo.

---

## Arquitectura del proyecto

- `src/`: Frontend en **React + TypeScript + Tailwind CSS + Recharts**.
- `server.ts` y `server/dsp/`: Servidor Express con motor DSP real en TypeScript (lectura binaria RIFF/WAVE, preprocesamiento, ventaneo Hamming, algoritmo LPC de Burg, extracción de raíces complejas Aberth-Ehrlich y clasificador euclidiano normalizado) y proxy opcional hacia FastAPI.
- `backend/`: Implementación completa en **Python + FastAPI + NumPy + SciPy + Parselmouth (Praat)**.
- `public/samples/`: Archivos WAV de ejemplo con vocales sostenidas (`vocal_a.wav` .. `vocal_u.wav` y `secuencia_a_e_i_o_u.wav`).

---

## 1. Instalación y ejecución del Backend (Python / FastAPI / Parselmouth)

Requisitos: **Python 3.10+**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate   # En Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

Para ejecutar las pruebas acústicas del backend sobre los archivos WAV de ejemplo:

```bash
python test_vowels.py
```

Si deseas que el servidor Node/Express delegue las peticiones `/api/*` directamente al backend de Python FastAPI:

```bash
PYTHON_BACKEND_URL=http://127.0.0.1:8000 npm run dev
```

---

## 2. Instalación y ejecución del Frontend y Servidor Integrado

Requisitos: **Node.js 20+**

```bash
npm install
npm run dev
```

La aplicación estará disponible en `http://localhost:3000`.

Para compilar para producción:

```bash
npm run build
npm start
```
