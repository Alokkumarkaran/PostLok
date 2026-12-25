"""
PostLok 100% Free Local Voice-Cloning TTS Server (Coqui XTTS-v2)
Implements POST /tts matching PostLok's LOCAL_TTS_URL contract.
Supports Hindi ('hi') and English ('en') zero-shot voice cloning from a 6-15s Brand Voice sample.
"""

import base64
import hashlib
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel

# Reduce PyTorch CPU memory spikes & oversubscription on laptops/desktops
os.environ.setdefault("OMP_NUM_THREADS", "4")
os.environ.setdefault("MKL_NUM_THREADS", "4")

app = FastAPI(title="PostLok Free Local Voice Clone TTS", version="1.0.0")

CACHE_DIR = Path(tempfile.gettempdir()) / "postlok-voice-cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)
DEFAULT_SAMPLE_PATH = os.getenv("DEFAULT_VOICE_SAMPLE_PATH", "").strip()
MODEL_NAME = os.getenv("XTTS_MODEL_NAME", "tts_models/multilingual/multi-dataset/xtts_v2")

_tts_engine = None
_engine_lock = threading.Lock()
_synthesis_lock = threading.Lock()


def _patch_torchaudio_with_soundfile() -> None:
    """Bypass Windows libtorchcodec/shared-FFmpeg DLL failures in torchaudio >=2.9 by loading WAVs via soundfile."""
    import numpy as np
    import soundfile as sf
    import torch
    import torchaudio

    def _sf_load(uri, *args, **kwargs):
        data, sample_rate = sf.read(str(uri), dtype="float32", always_2d=True)
        tensor = torch.from_numpy(np.ascontiguousarray(data.T))
        return tensor, int(sample_rate)

    def _sf_save(uri, src, sample_rate, *args, **kwargs):
        arr = src.detach().cpu().numpy() if hasattr(src, "detach") else np.asarray(src)
        if arr.ndim == 2:
            arr = arr.T
        sf.write(str(uri), arr, int(sample_rate))

    torchaudio.load = _sf_load
    torchaudio.save = _sf_save


def get_tts_engine():
    global _tts_engine
    if _tts_engine is not None:
        return _tts_engine
    # Prevent simultaneous requests from loading duplicate ~2GB XTTS-v2 copies into RAM
    with _engine_lock:
        if _tts_engine is not None:
            return _tts_engine
        try:
            import torch
            _patch_torchaudio_with_soundfile()
            from TTS.api import TTS

            device = "cuda" if torch.cuda.is_available() else "cpu"
            t0 = time.time()
            print(f"[PostLok Voice Clone] Loading {MODEL_NAME} on {device} (locked single instance)...", flush=True)
            _tts_engine = TTS(MODEL_NAME).to(device)
            print(f"[PostLok Voice Clone] Model loaded and ready in {time.time() - t0:.1f}s!", flush=True)
            return _tts_engine
        except Exception as exc:
            print(f"[PostLok Voice Clone] ERROR loading model: {exc}", flush=True)
            raise RuntimeError(
                f"Could not load Coqui XTTS-v2 ({MODEL_NAME}). Install torch/torchaudio/requirements.txt first: {exc}"
            ) from exc


@app.on_event("startup")
def _preload_on_startup():
    """Warm up the single XTTS-v2 instance in the background so Studio requests don't time out loading it."""
    if os.getenv("PRELOAD_TTS_MODEL", "1").strip() == "0":
        return

    def _worker():
        try:
            get_tts_engine()
        except Exception:
            pass

    threading.Thread(target=_worker, daemon=True).start()


class TtsRequest(BaseModel):
    text: str
    language: Optional[str] = "English"
    voice: Optional[str] = "auto"
    pitch: Optional[str] = "warm"
    audioMood: Optional[str] = "Warm Storytelling"
    referenceAudioDataUrl: Optional[str] = None
    referenceAudioBase64: Optional[str] = None
    referenceAudioMime: Optional[str] = None


def _map_lang_code(language: Optional[str]) -> str:
    low = (language or "").strip().lower()
    if "hindi" in low or "hinglish" in low or low == "hi":
        return "hi"
    return "en"


def _resolve_ffmpeg_binary() -> str:
    env_bin = os.getenv("FFMPEG_PATH", "").strip()
    if env_bin and Path(env_bin).exists():
        return env_bin
    on_path = shutil.which("ffmpeg")
    if on_path:
        return on_path
    bundled_name = "ffmpeg.exe" if os.name == "nt" else "ffmpeg"
    bundled = Path(__file__).resolve().parent.parent / "node_modules" / "ffmpeg-static" / bundled_name
    if bundled.exists():
        return str(bundled)
    return "ffmpeg"


def _resolve_speaker_wav(req: TtsRequest) -> Optional[Path]:
    raw_b64 = req.referenceAudioBase64
    raw_mime = req.referenceAudioMime or "audio/webm"

    if not raw_b64 and req.referenceAudioDataUrl:
        match = re.match(r"^data:([^;]+);base64,(.+)$", req.referenceAudioDataUrl, re.S)
        if match:
            raw_mime = match.group(1)
            raw_b64 = match.group(2)

    if raw_b64:
        digest = hashlib.sha256(raw_b64.encode("ascii", errors="ignore")).hexdigest()[:20]
        cached_wav = CACHE_DIR / f"speaker_{digest}.wav"
        if cached_wav.exists() and cached_wav.stat().st_size > 1000:
            return cached_wav

        ext = "webm"
        if "wav" in raw_mime:
            ext = "wav"
        elif "mpeg" in raw_mime or "mp3" in raw_mime:
            ext = "mp3"
        elif "mp4" in raw_mime or "m4a" in raw_mime:
            ext = "m4a"

        raw_path = CACHE_DIR / f"raw_{digest}.{ext}"
        raw_path.write_bytes(base64.b64decode(raw_b64))
        ffmpeg_bin = _resolve_ffmpeg_binary()
        try:
            subprocess.run(
                [
                    ffmpeg_bin,
                    "-y",
                    "-i",
                    str(raw_path),
                    "-t",
                    "12",
                    "-ac",
                    "1",
                    "-ar",
                    "22050",
                    "-af",
                    "highpass=f=70,loudnorm=I=-16:TP=-1.5:LRA=11",
                    str(cached_wav),
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            return cached_wav
        finally:
            raw_path.unlink(missing_ok=True)

    if DEFAULT_SAMPLE_PATH and Path(DEFAULT_SAMPLE_PATH).exists():
        return Path(DEFAULT_SAMPLE_PATH)
    return None


@app.get("/health")
def health():
    return {
        "status": "ok",
        "model": MODEL_NAME,
        "loaded": _tts_engine is not None,
        "defaultSample": bool(DEFAULT_SAMPLE_PATH),
    }


def _smooth_flow_text(text: str) -> str:
    """Convert internal hard stops into smooth comma flow so XTTS-v2 speaks in one confident breath."""
    s = re.sub(r"\.{2,}", ", ", text.strip())
    s = re.sub(r"[;|]+", ", ", s)
    trailing = s[-1] if s and s[-1] in ".!?" else "."
    core = s.rstrip(".।!? ")
    core = re.sub(r"[.।]+\s*", ", ", core)
    core = re.sub(r",\s*,+", ", ", core)
    core = re.sub(r"\s+", " ", core).strip()
    return f"{core}{trailing}" if core else text.strip()


@app.post("/tts")
def synthesize(req: TtsRequest, authorization: Optional[str] = Header(default=None)):
    expected_token = os.getenv("LOCAL_TTS_TOKEN", "").strip()
    if expected_token and authorization != f"Bearer {expected_token}":
        raise HTTPException(status_code=401, detail="Invalid LOCAL_TTS_TOKEN")
    raw_text = (req.text or "").strip()
    if not raw_text:
        raise HTTPException(status_code=400, detail="text is required")
    text = _smooth_flow_text(raw_text)

    speaker_wav = _resolve_speaker_wav(req)
    if speaker_wav is None:
        raise HTTPException(
            status_code=400,
            detail="No Brand Voice reference sample provided and DEFAULT_VOICE_SAMPLE_PATH is unset.",
        )

    tts = get_tts_engine()
    lang_code = _map_lang_code(req.language)
    speed = 1.12 if req.pitch == "energetic" else 1.08 if req.pitch == "natural" else 1.05

    # Cache synthesized WAV by (version, speaker, lang, speed, text) so re-renders finish instantly
    cache_key = hashlib.sha256(
        f"v2|{speaker_wav.name}|{lang_code}|{speed}|{text}".encode("utf-8")
    ).hexdigest()[:24]
    cached_out = CACHE_DIR / f"out_{cache_key}.wav"
    if cached_out.exists() and cached_out.stat().st_size > 1000:
        wav_bytes = cached_out.read_bytes()
        print(
            f"[PostLok Voice Clone] Cache hit ({len(wav_bytes)} bytes).",
            flush=True,
        )
        return Response(
            content=wav_bytes,
            media_type="audio/wav",
            headers={"Content-Length": str(len(wav_bytes))},
        )

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        out_path = Path(tmp.name)

    try:
        t0 = time.time()
        use_single_pass = len(text) <= 380
        print(
            f"[PostLok Voice Clone] Synthesizing ({lang_code}, {len(text)} chars, speed={speed}, single_pass={use_single_pass})...",
            flush=True,
        )
        # Serialize CPU synthesis so parallel requests never thrash RAM/CPU
        with _synthesis_lock:
            try:
                tts.tts_to_file(
                    text=text,
                    speaker_wav=str(speaker_wav),
                    language=lang_code,
                    file_path=str(out_path),
                    speed=speed,
                    split_sentences=not use_single_pass,
                    temperature=0.62,
                    top_p=0.80,
                    top_k=40,
                    repetition_penalty=2.5,
                )
            except TypeError:
                tts.tts_to_file(
                    text=text,
                    speaker_wav=str(speaker_wav),
                    language=lang_code,
                    file_path=str(out_path),
                    speed=speed,
                )
        wav_bytes = out_path.read_bytes()
        if len(wav_bytes) > 1000:
            cached_out.write_bytes(wav_bytes)
        print(
            f"[PostLok Voice Clone] Done in {time.time() - t0:.1f}s ({len(wav_bytes)} bytes).",
            flush=True,
        )
        return Response(
            content=wav_bytes,
            media_type="audio/wav",
            headers={"Content-Length": str(len(wav_bytes))},
        )
    finally:
        out_path.unlink(missing_ok=True)
