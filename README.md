# PostLok

**PostLok** is a decoupled, production-ready AI Social Media Studio, Autonomous Content Intelligence Agent, & 5-Scene 9:16 FFmpeg Reel Generator supporting **Facebook Page**, **Instagram (Feed & Reels)**, and **YouTube Shorts** structured as two standalone deployable services:

- **`backend/`** — Express + TypeScript REST API, Mongoose (MongoDB Atlas), Google Gemini (`@google/genai`), Cloudflare Workers AI (`flux-1-schnell`), Resvg + Noto Devanagari caption renderer, FFmpeg 9:16 MP4 Reel assembler, Meta Graph API v26.0 publisher, and persistent background Auto-Pilot scheduler.
- **`frontend/`** — Next.js 15 (App Router) + React 19 + Tailwind CSS v4 + Framer Motion UI calling the standalone backend via `NEXT_PUBLIC_API_URL` (with Next.js `rewrites()` fallback via `BACKEND_URL`).

---

## Project Architecture

```text
Post-Automate/
├── package.json                  # Monorepo dev/build/typecheck/lint runner
├── docker-compose.yml            # Multi-container Backend + Frontend deployment
├── render.yaml                   # Render Blueprint (rootDir: backend, /api/health check)
├── .gitignore                    # Protects .env*, node_modules, dist, .next, generated media
├── .dockerignore                 # Root Docker ignore
├── .github/workflows/ci.yml      # GitHub Actions CI (Backend + Frontend typecheck, lint, build)
│
├── backend/                      # Standalone Express API + AI + FFmpeg service
│   ├── package.json
│   ├── tsconfig.json
│   ├── Dockerfile                # Node 22 + FFmpeg + Noto / Noto Devanagari fonts
│   ├── .dockerignore
│   ├── public/generated/         # Rendered JPG scenes & H.264 9:16 MP4 Reels served at /generated/*
│   └── src/
│       ├── server.ts             # Express entry point, CORS, static /generated, scheduler boot
│       ├── config/
│       │   ├── env.ts            # Centralized server env accessors
│       │   └── paths.ts          # Safe backend root & public/generated path resolution
│       ├── db/mongodb.ts         # Mongoose singleton connection manager
│       ├── models/               # GeneratedPost, TrackedSource, AnalyzedSourcePost, AgentRunLog, BrandVoice, AutomationConfig
│       ├── routes/               # /api/health, /api/studio, /api/agent, /api/vault, /api/voices, /api/analytics, /api/cron
│       ├── services/             # agentOrchestrator, automationScheduler, writingEngine, imageService, ffmpegVideoService, facebookPublisher, etc.
│       ├── shared/               # Shared constants & DTO types
│       └── utils/                # Express error/async helpers & readability scoring
│
└── frontend/                     # Standalone Next.js 15 UI service
    ├── package.json
    ├── tsconfig.json
    ├── next.config.ts            # Proxy rewrites (/api/*, /generated/* -> BACKEND_URL) + unoptimized images
    ├── vercel.json               # Vercel deployment config (Root Directory: frontend)
    ├── Dockerfile                # Standalone Next.js Docker build
    ├── .dockerignore
    ├── public/.gitkeep
    └── src/
        ├── lib/apiClient.ts      # Centralized apiUrl(), mediaUrl(), apiFetch() client
        ├── shared/               # Shared constants & DTO types
        ├── components/           # AppShell, Studio cards, VideoStudioCard, AgentReelAssembler, Vault modal
        └── app/                  # App Router pages (/studio, /agent, /analytics, /vault, /voices, /settings)
```

---

## Local Development

### 1. Configure Environment Variables

**Backend (`backend/.env`):**
Create `backend/.env` with only the required server keys:
- `PORT=4000`
- `NODE_ENV=development`
- `CORS_ORIGIN=http://localhost:3000`
- `AUTH_SECRET`, `MONGODB_URI`, `GEMINI_API_KEY`, `CLOUDFLARE_IMAGE_API_URL`, `CLOUDFLARE_IMAGE_API_KEY`, `CRON_SECRET`, `IMAGE_STORAGE_PROVIDER=local`

*(Facebook, Instagram & YouTube credentials are managed per account collection in MongoDB under **Accounts → Edit** — not in `.env`.)*

**Frontend (`frontend/.env.local`):**
Create `frontend/.env.local` with:
- `NEXT_PUBLIC_API_URL=http://localhost:4000`
- `BACKEND_URL=http://localhost:4000`

### 2. Install Dependencies & Run
```bash
npm run install:all
npm run dev
```
- **Frontend UI:** [http://localhost:3000](http://localhost:3000) (redirects to `/studio`)
- **Backend API:** [http://localhost:4000/api/health](http://localhost:4000/api/health)

---

## Separate Production Deployment

### Option 1: GitHub -> Render (Backend) + Vercel (Frontend)

#### Backend on Render (using root `render.yaml` or manual Web Service)
1. Push repository to GitHub (`.gitignore` excludes all `.env*`, `node_modules`, `.next`, `dist`, and `backend/public/generated/*`).
2. Create a Web Service / Blueprint on Render with **Root Directory** set to `backend` (automatically configured in root [render.yaml](render.yaml)).
3. **Build Command:** `npm ci && npm run build` | **Start Command:** `npm start` (or choose **Docker** runtime using `backend/Dockerfile`).
4. Add the required backend environment variables (`AUTH_SECRET`, `CORS_ORIGIN`, `MONGODB_URI`, `GEMINI_API_KEY`, `CLOUDFLARE_IMAGE_API_URL`, `CLOUDFLARE_IMAGE_API_KEY`, `CRON_SECRET`), setting `CORS_ORIGIN` to your Vercel URL (e.g. `https://your-app.vercel.app`). Social credentials (Facebook, Instagram, YouTube) are configured per collection inside the app UI.
5. **Media Persistence:** Mount a persistent disk at `/app/public/generated` OR set `IMAGE_STORAGE_PROVIDER=cloudinary` so generated visuals and MP4 Reels survive container restarts.

#### Frontend on Vercel
1. Import the same GitHub repository into Vercel and set **Root Directory** to `frontend`.
2. Add Environment Variables:
   - `NEXT_PUBLIC_API_URL=https://your-backend.onrender.com`
   - `BACKEND_URL=https://your-backend.onrender.com`
3. Deploy cleanly (`vercel.json` is preconfigured for Next.js).

### Option 2: Docker Compose (VPS / Self-Hosted)
```bash
docker compose up -d --build
```
*(Uses `backend/Dockerfile` with FFmpeg + Devanagari Noto fonts and `frontend/Dockerfile` with Next.js standalone output.)*

---

## Verification Commands
```bash
npm run typecheck
npm run lint
npm run build
```
