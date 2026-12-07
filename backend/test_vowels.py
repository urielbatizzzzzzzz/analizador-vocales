"""
Pruebas de verificación acústica para las cinco vocales del español (A, E, I, O, U)
y la secuencia combinada usando los archivos WAV reales en ../public/samples/.
"""

from pathlib import Path
from dsp.analyzer import analyze_wav_formants

SAMPLES_DIR = Path(__file__).resolve().parent.parent / "public" / "samples"


def run_tests() -> None:
    expected = {
        "vocal_a.wav": "A",
        "vocal_e.wav": "E",
        "vocal_i.wav": "I",
        "vocal_o.wav": "O",
        "vocal_u.wav": "U",
    }

    for filename, expected_vowel in expected.items():
        path = SAMPLES_DIR / filename
        assert path.exists(), f"Falta el archivo de prueba: {path}"
        result = analyze_wav_formants(path.read_bytes(), filename)
        pred = result["summary"]["predominantVowel"]
        pct = result["summary"]["predominantPercentage"]
        stat = next(s for s in result["vowelStats"] if s["vowel"] == expected_vowel)
        print(
            f"[OK] {filename}: vocal={pred} ({pct}%), "
            f"F1={stat['meanF1']} Hz, F2={stat['meanF2']} Hz"
        )
        assert pred == expected_vowel, (
            f"Se esperaba {expected_vowel} en {filename}, pero se obtuvo {pred}"
        )

    seq_path = SAMPLES_DIR / "secuencia_a_e_i_o_u.wav"
    if seq_path.exists():
        seq_res = analyze_wav_formants(seq_path.read_bytes(), seq_path.name)
        detected = [s["vowel"] for s in seq_res["vowelStats"] if s["windowCount"] > 0]
        print(f"[OK] secuencia_a_e_i_o_u.wav: vocales detectadas={detected}")
        assert set(detected) == {"A", "E", "I", "O", "U"}


if __name__ == "__main__":
    run_tests()
