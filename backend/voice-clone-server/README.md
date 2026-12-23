# PostLok 100% Free Local Voice Cloning Server

This optional local server lets PostLok Reels (both Studio & Auto-Pilot) speak in **your own cloned real brand voice** in Hindi and English for **$0**, using open-source **Coqui XTTS-v2**.

If this server is not running, PostLok automatically falls back to Studio-Mastered Edge Neural TTS (`hi-IN-MadhurNeural` / `en-IN-PrabhatNeural`).

## Quick Start

1. **Create a Python 3.10/3.11 virtual environment & install dependencies:**
   ```bash
   cd backend/voice-clone-server
   python -m venv .venv
   # Windows:
   .venv\Scripts\activate
   # Linux/macOS:
   # source .venv/bin/activate
   pip install -r requirements.txt
   ```
   *(Make sure `ffmpeg` is available on your `PATH` so `.webm`/`.mp3` Brand Voice samples convert cleanly to 22 kHz WAV.)*

2. **Start the server locally on port 5055:**
   ```bash
   uvicorn app:app --host 127.0.0.1 --port 5055
   ```

3. **Enable it in `backend/.env`:**
   ```env
   LOCAL_TTS_URL=http://127.0.0.1:5055/tts
   ```

4. **Upload or Record a 10–15s Voice Sample in Brand Voices:**
   Open **Brand Voices** in the PostLok web app, click **Record Voice Sample** (or upload `.wav`/`.mp3`), and save. All Reels for that Brand Voice will now clone that voice automatically!
