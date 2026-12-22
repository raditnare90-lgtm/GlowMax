<p align="center">
  <img src="./public/banner.svg" alt="GlowMax Banner" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/raditnare90-lgtm/GlowMax/releases/latest/download/GlowMax-android.apk">
    <img src="https://img.shields.io/badge/Download_Android_APK-v1.0.0-22c55e?style=for-the-badge&logo=android&logoColor=white" alt="Download Android APK" />
  </a>
  &nbsp;
  <a href="https://raditnare90-lgtm.github.io/GlowMax/">
    <img src="https://img.shields.io/badge/Launch_Web_App-PWA-f97316?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Launch Web App" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/raditnare90-lgtm/GlowMax/actions/workflows/ci.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/raditnare90-lgtm/GlowMax/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" />
  </a>
  <a href="https://github.com/raditnare90-lgtm/GlowMax/actions/workflows/release-apk.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/raditnare90-lgtm/GlowMax/release-apk.yml?branch=main&style=flat-square&label=Android%20APK" alt="Android APK Build" />
  </a>
  <img src="https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Capacitor-Android-119eff?style=flat-square&logo=capacitor&logoColor=white" alt="Capacitor Android" />
  <img src="https://img.shields.io/badge/MediaPipe-478--pt-22c55e?style=flat-square" alt="MediaPipe 478-pt" />
  <img src="https://img.shields.io/badge/License-MIT-f97316?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <strong>GlowMax</strong> is a fast, privacy-first facial geometry analyzer and daily grooming coach built for Android (APK) and mobile web (PWA).<br />
  Instant 478-point landmark analysis runs directly on your device — zero paywalls, zero stuck scans, and optional Vision AI coaching.
</p>

<p align="center">
  <a href="https://github.com/raditnare90-lgtm/GlowMax/releases/latest"><strong>Download APK (Releases)</strong></a>
  &nbsp;•&nbsp;
  <a href="https://raditnare90-lgtm.github.io/GlowMax/"><strong>Live Web App</strong></a>
  &nbsp;•&nbsp;
  <a href="#highlights">Features</a>
  &nbsp;•&nbsp;
  <a href="#getting-started">Build from Source</a>
</p>

---

## Download Android APK

1. Tap **[Download Android APK (`GlowMax-android.apk`)](https://github.com/raditnare90-lgtm/GlowMax/releases/latest/download/GlowMax-android.apk)** *(or open [GitHub Releases](https://github.com/raditnare90-lgtm/GlowMax/releases))*.
2. Open the downloaded `.apk` on Android 8.0+ and allow installation from your browser if prompted.
3. Launch **GlowMax** — runs directly on-device with camera & gallery support.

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
