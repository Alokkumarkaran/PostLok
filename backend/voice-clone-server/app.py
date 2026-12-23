"""
PostLok 100% Free Local Voice-Cloning TTS Server (Coqui XTTS-v2)
Implements POST /tts matching PostLok's LOCAL_TTS_URL contract.
Supports Hindi ('hi') and English ('en') zero-shot voice cloning from a 6-15s Brand Voice sample.
"""

import base64
import hashlib
import os
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel

app = FastAPI(title="PostLok Free Local Voice Clone TTS", version="1.0.0")

CACHE_DIR = Path(tempfile.gettempdir()) / "postlok-voice-cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)
DEFAULT_SAMPLE_PATH = os.getenv("DEFAULT_VOICE_SAMPLE_PATH", "").strip()
MODEL_NAME = os.getenv("XTTS_MODEL_NAME", "tts_models/multilingual/multi-dataset/xtts_v2")

_tts_engine = None


def get_tts_engine():
    global _tts_engine
    if _tts_engine is not None:
        return _tts_engine
    try:
        import torch
        from TTS.api import TTS

        device = "cuda" if torch.cuda.is_available() else "cpu"
        print(f"[PostLok Voice Clone] Loading {MODEL_NAME} on {device}...")
        _tts_engine = TTS(MODEL_NAME).to(device)
        return _tts_engine
    except Exception as exc:
        raise RuntimeError(
            f"Could not load Coqui XTTS-v2 ({MODEL_NAME}). Install requirements.txt first: {exc}"
        ) from exc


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
        try:
            subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-i",
                    str(raw_path),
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
    return {"status": "ok", "model": MODEL_NAME, "defaultSample": bool(DEFAULT_SAMPLE_PATH)}


@app.post("/tts")
def synthesize(req: TtsRequest):
    text = (req.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="text is required")

    speaker_wav = _resolve_speaker_wav(req)
    if speaker_wav is None:
        raise HTTPException(
            status_code=400,
            detail="No Brand Voice reference sample provided and DEFAULT_VOICE_SAMPLE_PATH is unset.",
        )

    tts = get_tts_engine()
    lang_code = _map_lang_code(req.language)
    speed = 1.06 if req.pitch == "energetic" else 0.98 if req.pitch == "natural" else 0.95

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        out_path = Path(tmp.name)

    try:
        tts.tts_to_file(
            text=text,
            speaker_wav=str(speaker_wav),
            language=lang_code,
            file_path=str(out_path),
            speed=speed,
        )
        wav_bytes = out_path.read_bytes()
        return Response(content=wav_bytes, media_type="audio/wav")
    finally:
        out_path.unlink(missing_ok=True)
