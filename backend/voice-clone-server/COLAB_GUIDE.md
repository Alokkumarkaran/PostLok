# Free T4 GPU Voice Cloning (Google Colab — ~3s per Reel)

Run Coqui **XTTS-v2** on Google Colab's free **T4 GPU** instead of your laptop CPU — synthesis drops from **210s+ → ~2–5 seconds**, and it costs **₹0**.

## 5-Step Setup

1. Open [Google Colab](https://colab.research.google.com) → **File → Upload notebook** → upload `backend/voice-clone-server/colab_server.ipynb`.
2. Switch to GPU: **Runtime → Change runtime type → Hardware accelerator: `T4 GPU` → Save**.
3. Run **Cell 1** (installs `coqui-tts[codec]`, FastAPI, and free `cloudflared` quick tunnel).
4. Run **Cell 2** (loads XTTS-v2 onto the T4 GPU in ~15–25s and opens a free public HTTPS tunnel).
   - Copy the printed line:
     ```env
     LOCAL_TTS_URL=https://xxxx-xxxx.trycloudflare.com/tts
     ```
5. Paste that line into `backend/.env` and **restart your Node backend** (also works on Render/deployed backends while the Colab tab is active!).

## Tips & Behavior
- **Optional Security Token**: Set `API_TOKEN = "your-random-secret"` in Cell 2 and add `LOCAL_TTS_TOKEN=your-random-secret` in `backend/.env`.
- **When Colab Closes / Idles**: PostLok checks `/health` in `4s` and automatically falls back to the **Bold Male Edge Neural** voice (`hi-IN-MadhurNeural` / `en-IN-PrabhatNeural`) with zero crashes or hangs.
- **New Session URL**: Each time you start a fresh Colab session, copy the new `trycloudflare.com/tts` URL into `backend/.env` and restart.
- **Zero Extra Setup**: Uses the exact same Brand Voice audio sample you already uploaded in **PostLok → Brand Voices** (trimmed to 12s + cached automatically on the GPU server).
