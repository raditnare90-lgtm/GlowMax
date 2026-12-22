<p align="center">
  <img src="./public/banner.svg" alt="GlowMax Banner" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/raditnare90-lgtm/GlowMax/actions/workflows/ci.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/raditnare90-lgtm/glowmax/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" />
  </a>
  <img src="https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-6-646cff?style=flat-square&logo=vite&logoColor=white" alt="Vite 6" />
  <img src="https://img.shields.io/badge/MediaPipe-478--pt-22c55e?style=flat-square" alt="MediaPipe 478-pt" />
  <img src="https://img.shields.io/badge/License-MIT-f97316?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <strong>GlowMax</strong> is a fast, privacy-first facial geometry analyzer and daily grooming coach built as a mobile-first dark-mode web app (PWA).<br />
  Instant 478-point landmark analysis runs directly on your device — zero paywalls, zero stuck scans, and optional Vision AI coaching.
</p>

<p align="center">
  <a href="https://raditnare90-lgtm.github.io/GlowMax/"><strong>Live Web App (GitHub Pages)</strong></a>
  &nbsp;•&nbsp;
  <a href="#highlights">Features</a>
  &nbsp;•&nbsp;
  <a href="#getting-started">Quick Start</a>
  &nbsp;•&nbsp;
  <a href="#architecture">Architecture</a>
</p>

---

## Highlights

| Feature | Description |
| :--- | :--- |
| **478-Point On-Device Scan** | Uses MediaPipe Face Landmarker in WebAssembly/WebGL with automatic CPU fallback and head-tilt roll correction so identical photos always produce consistent scores. |
| **4 Swipeable Result Views** | Minimal dark-mode carousel: `your scan` (with toggleable geometry mesh), `your ratings` (6 color-coded score cards), `your analysis` (6 structural classifications), and `your recommendations`. |
| **1080×1350 Share Card** | One-tap high-resolution PNG score card generator with native Web Share API support and direct download fallback. |
| **Actionable Daily Routines** | Interactive styling, skincare, posture, and grooming checklists tailored to your face shape and lowest-scoring metrics, saved locally. |
| **Optional AI Vision Coach** | Server-side proxy (`/api/ai-coach`) supporting free vision models on OpenRouter with automatic model fallback — API keys stay server-side in `.env.local`. |
| **Inclusive & Bilingual** | Supports both **Male** (`Masculinity`) and **Female** (`Harmony`) scoring profiles plus instant **Indonesian (`ID`)** and **English (`EN`)** language switching. |

---

## Architecture

```text
Camera / Gallery Photo
        │
        ▼
┌──────────────────────────────────────────┐
│  On-Device Engine (Browser / WASM)       │
│  • MediaPipe FaceLandmarker (478 pts)    │
│  • Roll-invariant facial geometry math   │
│  • Local Canvas cheek/forehead skin scan │
└──────────────────┬───────────────────────┘
                   │ (< 1s, 100% private)
        ┌──────────┴──────────┐
        ▼                     ▼
  4-Slide Dark UI      Optional Local Proxy
  & PNG Share Card     POST /api/ai-coach
  & Local History      (OpenRouter Free Vision)
```

---

## Getting Started

### Prerequisites
- **Node.js 20+** (recommended Node 22+)

### Local Setup

```bash
git clone https://github.com/raditnare90-lgtm/GlowMax.git
cd glowmax
npm install
```

*(Optional)* Enable AI Vision Coach by copying `.env.example` to `.env.local` and adding your OpenRouter API key:

```bash
cp .env.example .env.local
```

```env
OPENROUTER_API_KEY=your_openrouter_api_key_here
```

> Without an API key, GlowMax still runs 100% of its 478-point facial scan, score breakdown, geometry overlay, share cards, routines, and progress history locally.

### Run Development Server

```bash
npm run dev
```

Open `http://localhost:5173` on desktop or mobile.

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Vite dev server with local `/api/ai-coach` proxy |
| `npm run build` | Type-check (`tsc -b`) and build optimized production assets |
| `npm run preview` | Preview production build locally with proxy enabled |
| `npm run test:engine` | Run deterministic facial geometry & roll-invariance unit tests |

---

## Project Structure

```text
glowmax/
├── .github/workflows/ci.yml   # Automated test & build pipeline
├── public/
│   ├── banner.svg             # Repository & social preview banner
│   ├── icon.svg               # App icon & PWA maskable icon
│   └── manifest.json          # Progressive Web App manifest
├── src/
│   ├── engine/
│   │   ├── faceMath.ts        # Roll-corrected geometric & scoring engine
│   │   ├── faceMath.test.ts   # Unit assertions (determinism, roll invariance)
│   │   ├── mediapipeScanner.ts# MediaPipe 478-pt landmarker + skin sampler
│   │   ├── shareCard.ts       # 1080×1350 PNG share card renderer
│   │   └── storage.ts         # Local history, routine checklist & preferences
│   ├── App.tsx                # Mobile-first dark-mode UI & 4-slide carousel
│   ├── index.css              # Design tokens & responsive mobile styling
│   └── types.ts               # Shared TypeScript interfaces
└── vite.config.ts             # Vite config + server-side OpenRouter proxy
```

---

## Disclaimer

GlowMax is a lifestyle, skincare, and grooming utility built for educational and self-improvement purposes. It does not provide medical or dermatological advice.

## License

Released under the [MIT License](./LICENSE).
