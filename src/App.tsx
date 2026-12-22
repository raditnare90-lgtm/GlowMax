import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Download,
  History,
  RefreshCw,
  ScanFace,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AiCoachResponse,
  AppLang,
  GenderMode,
  LiveFaceTelemetry,
  Point3D,
  RecommendationCard,
  ScanResult,
  SkinSampleMetrics,
} from './types';
import { computeFaceMetrics } from './engine/faceMath';
import {
  analyzeFaceImage,
  detectLiveVideoFace,
  getVideoLandmarker,
} from './engine/mediapipeScanner';
import { generateShareCardBlob } from './engine/shareCard';
import {
  deleteScanFromHistory,
  loadLang,
  loadRoutineChecks,
  loadScanHistory,
  saveLang,
  saveRoutineChecks,
  saveScanToHistory,
} from './engine/storage';

const APK_DOWNLOAD_URL =
  'https://github.com/raditnare90-lgtm/GlowMax/releases/latest/download/GlowMax-android.apk';

// Production cloud backend for native Android APK & static hosting; local dev uses same-origin /api/analyze.
const DEFAULT_CLOUD_API_BASE = (
  import.meta.env.VITE_API_BASE_URL || 'https://glowmax-eight.vercel.app'
).replace(/\/+$/, '');

function getAnalyzeEndpoint(): string {
  const isNative =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
  const isLocalDev =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    !isNative;

  if (isLocalDev) return '/api/analyze';
  if (DEFAULT_CLOUD_API_BASE) return `${DEFAULT_CLOUD_API_BASE}/api/analyze`;
  return '/api/analyze';
}

const CATEGORY_ACCENT: Record<string, string> = {
  hair: '#facc15',
  skin: '#38bdf8',
  jaw: '#fb923c',
  grooming: '#c084fc',
};

function scoreBarColor(value: number): string {
  if (value >= 75) return '#22c55e';
  if (value >= 60) return '#a3e635';
  if (value >= 45) return '#f59e0b';
  return '#ef4444';
}

export default function App() {
  const [lang, setLang] = useState<AppLang>(() => loadLang());
  const [history, setHistory] = useState<ScanResult[]>(() => loadScanHistory());
  const [checks, setChecks] = useState<Record<string, boolean>>(() => loadRoutineChecks());

  const [currentScan, setCurrentScan] = useState<ScanResult | null>(null);
  const activeArtifactsRef = useRef<{
    scanId: string;
    rawLandmarks: Point3D[];
    skin: SkinSampleMetrics;
  } | null>(null);

  const [slideIndex, setSlideIndex] = useState(0);
  const [showMesh, setShowMesh] = useState(true);
  const [activeRec, setActiveRec] = useState<RecommendationCard | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [liveTrack, setLiveTrack] = useState<LiveFaceTelemetry>({ detected: false });
  const [trackerReady, setTrackerReady] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [shareBusy, setShareBusy] = useState(false);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const touchStartX = useRef<number | null>(null);

  const isId = lang === 'id';

  useEffect(() => {
    saveLang(lang);
  }, [lang]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  useEffect(() => {
    if (!cameraActive) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      setLiveTrack({ detected: false });
      setTrackerReady(false);
      return;
    }

    let cancelled = false;
    let lastTs = 0;

    getVideoLandmarker()
      .then((landmarker) => {
        if (cancelled) return;
        setTrackerReady(true);

        const tick = (now: number) => {
          if (cancelled) return;
          // ~15fps live tracking keeps mobile devices responsive and cool
          if (now - lastTs >= 65 && videoRef.current) {
            lastTs = now;
            try {
              const telemetry = detectLiveVideoFace(landmarker, videoRef.current, now);
              setLiveTrack(telemetry);
            } catch {
              // Ignore transient video frame read errors
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      })
      .catch(() => {
        if (!cancelled) setTrackerReady(false);
      });

    return () => {
      cancelled = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [cameraActive]);

  function stopCamera() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setLiveTrack({ detected: false });
  }

  async function startCamera() {
    setScanError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 960 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setScanError(
        isId
          ? 'Kamera tidak bisa diakses. Izinkan akses kamera atau pilih Upload Foto.'
          : 'Unable to access camera. Allow camera permission or upload a photo.',
      );
    }
  }

  function applyGenderCalibration(scan: ScanResult, nextGender: GenderMode, source: 'ai' | 'manual'): ScanResult {
    const cached = activeArtifactsRef.current;
    if (cached && cached.scanId === scan.id) {
      const recalc = computeFaceMetrics(cached.rawLandmarks, cached.skin, nextGender, lang);
      return {
        ...scan,
        gender: nextGender,
        genderSource: source,
        scores: recalc.scores,
        analysis: recalc.analysis,
        recommendations: scan.aiCoach?.recommendations?.length ? scan.recommendations : recalc.recommendations,
      };
    }
    return { ...scan, gender: nextGender, genderSource: source };
  }

  async function requestCloudAi(scan: ScanResult) {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch(getAnalyzeEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: scan.imageDataUrl,
          scores: scan.scores,
          analysis: scan.analysis,
          lang,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.coach) {
        throw new Error(
          data?.error ||
            (isId
              ? 'GlowMax AI sedang padat. Ketuk muat ulang sebentar.'
              : 'GlowMax AI is momentarily busy. Tap retry shortly.'),
        );
      }

      const detectedGender: GenderMode = data.coach.detectedGender === 'female' ? 'female' : 'male';
      const coach: AiCoachResponse = {
        detectedGender,
        visualScores: data.coach.visualScores,
        headline: data.coach.headline || '',
        summary: data.coach.summary || '',
        strengths: Array.isArray(data.coach.strengths) ? data.coach.strengths : [],
        focusAreas: Array.isArray(data.coach.focusAreas) ? data.coach.focusAreas : [],
        recommendations: Array.isArray(data.coach.recommendations) ? data.coach.recommendations : undefined,
      };

      const calibrated = applyGenderCalibration(scan, detectedGender, 'ai');
      // 100% raw honest AI scores with zero artificial addition, subtraction, or caps
      const finalScores = coach.visualScores
        ? {
            ...calibrated.scores,
            overall: coach.visualScores.overall,
            potential: coach.visualScores.potential,
            jawline: coach.visualScores.jawline,
            cheekbones: coach.visualScores.cheekbones,
            skinQuality: coach.visualScores.skinQuality,
            sixthScore: coach.visualScores.sixthScore,
          }
        : calibrated.scores;

      const mergedRecs: RecommendationCard[] =
        coach.recommendations && coach.recommendations.length >= 3
          ? coach.recommendations.slice(0, 4).map((r, idx) => ({
              id: `ai-rec-${idx}`,
              category: r.category || 'grooming',
              title: r.title,
              description: r.description,
              steps:
                Array.isArray(r.steps) && r.steps.length > 0
                  ? r.steps
                  : calibrated.recommendations[idx]?.steps ?? [],
              accentColor: CATEGORY_ACCENT[r.category] || '#f97316',
            }))
          : calibrated.recommendations;

      const updated: ScanResult = {
        ...calibrated,
        scores: finalScores,
        aiCoach: coach,
        recommendations: mergedRecs,
      };
      setCurrentScan((prev) => (prev?.id === scan.id ? updated : prev));
      setHistory(saveScanToHistory(updated));
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : isId
            ? 'Koneksi ke GlowMax AI terputus. Cek internet lalu coba lagi.'
            : 'Unable to reach GlowMax AI. Check your connection and retry.',
      );
    } finally {
      setAiLoading(false);
    }
  }

  async function runScanFromSource(source: HTMLImageElement | HTMLVideoElement) {
    setScanning(true);
    setScanError(null);
    setAiError(null);
    try {
      const { result, rawLandmarks, skin } = await analyzeFaceImage(source, lang);
      activeArtifactsRef.current = { scanId: result.id, rawLandmarks, skin };
      stopCamera();
      setCurrentScan(result);
      setSlideIndex(1);
      setHistory(saveScanToHistory(result));
      void requestCloudAi(result);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Gagal menganalisis foto.');
    } finally {
      setScanning(false);
    }
  }

  function handleCameraCapture() {
    if (!videoRef.current) return;
    void runScanFromSource(videoRef.current);
  }

  function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      void runScanFromSource(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setScanError(isId ? 'File gambar tidak valid.' : 'Invalid image file.');
    };
    img.src = url;
  }

  async function handleShareCard() {
    if (!currentScan || shareBusy) return;
    setShareBusy(true);
    try {
      const blob = await generateShareCardBlob(currentScan);
      const file = new File([blob], 'glowmax-ratings.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'My GlowMax Ratings',
          text: `Overall ${currentScan.scores.overall} • Potential ${currentScan.scores.potential}`,
        });
      } else {
        const dlUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = dlUrl;
        a.download = `glowmax-${currentScan.scores.overall}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
      }
    } catch {
      // User canceled share sheet
    } finally {
      setShareBusy(false);
    }
  }

  function toggleChecklist(stepKey: string) {
    setChecks((prev) => {
      const next = { ...prev, [stepKey]: !prev[stepKey] };
      saveRoutineChecks(next);
      return next;
    });
  }

  function onTouchStart(e: React.TouchEvent) {
    touchStartX.current = e.touches[0].clientX;
  }

  function onTouchEnd(e: React.TouchEvent) {
    if (touchStartX.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;
    if (dx < -45) setSlideIndex((i) => Math.min(3, i + 1));
    if (dx > 45) setSlideIndex((i) => Math.max(0, i - 1));
  }

  const slideTitles = ['your scan', 'your ratings', 'your analysis', 'your recommendations'];
  const isNativeApp =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());

  return (
    <div className="app-frame">
      {/* Top Bar (Clean & Private — no AI settings exposed) */}
      <header className="topbar">
        <button
          className="brand"
          onClick={() => {
            setCurrentScan(null);
            setScanError(null);
          }}
        >
          <span className="brand-mark">G</span>
          <span className="brand-name">GlowMax</span>
        </button>

        <div className="topbar-actions">
          <button
            className="icon-btn"
            onClick={() => setLang((l) => (l === 'id' ? 'en' : 'id'))}
            title="Switch Language"
          >
            {lang.toUpperCase()}
          </button>
          <button
            className="icon-btn"
            onClick={() => setShowHistory(true)}
            title={isId ? 'Riwayat Scan' : 'Scan History'}
          >
            <History size={16} />
            {history.length > 0 && <span>{history.length}</span>}
          </button>
        </div>
      </header>

      {/* Main View */}
      {!currentScan ? (
        <main>
          <div className="hero-header">
            <h1 className="hero-title">
              {isId ? 'Analisis Wajah & Rutin Harian' : 'AI Face Analysis & Routine'}
            </h1>
            <p className="hero-sub">
              {isId
                ? 'Deteksi otomatis profil wajah 478-titik + rekomendasi personal langsung oleh GlowMax AI.'
                : 'Automatic 478-point facial profiling + personalized coaching powered by GlowMax AI.'}
            </p>
          </div>

          <div className="scanner-box">
            {cameraActive ? (
              <>
                <video ref={videoRef} className="camera-video" playsInline muted />
                <div className="face-guide">
                  <div
                    className="face-oval"
                    style={{
                      borderColor: liveTrack.ready
                        ? 'rgba(34, 197, 94, 0.85)'
                        : liveTrack.detected
                          ? 'rgba(249, 115, 22, 0.75)'
                          : 'rgba(255, 255, 255, 0.32)',
                    }}
                  />
                </div>
                {liveTrack.detected && liveTrack.overlay && (
                  <svg
                    className="mesh-svg"
                    viewBox="0 0 1 1"
                    preserveAspectRatio="none"
                    style={{ transform: 'scaleX(-1)' }}
                  >
                    <polyline
                      points={liveTrack.overlay.jawContour.map(([x, y]) => `${x},${y}`).join(' ')}
                      fill="none"
                      stroke={liveTrack.ready ? '#22c55e' : '#f97316'}
                      strokeWidth="0.0048"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity="0.9"
                    />
                    <line
                      x1={liveTrack.overlay.cheekLine[0][0]}
                      y1={liveTrack.overlay.cheekLine[0][1]}
                      x2={liveTrack.overlay.cheekLine[1][0]}
                      y2={liveTrack.overlay.cheekLine[1][1]}
                      stroke="#38bdf8"
                      strokeWidth="0.003"
                      strokeDasharray="0.014 0.01"
                      opacity="0.8"
                    />
                    <line
                      x1={liveTrack.overlay.midline[0][0]}
                      y1={liveTrack.overlay.midline[0][1]}
                      x2={liveTrack.overlay.midline[1][0]}
                      y2={liveTrack.overlay.midline[1][1]}
                      stroke="rgba(255,255,255,0.6)"
                      strokeWidth="0.0025"
                      strokeDasharray="0.012 0.012"
                    />
                    {liveTrack.overlay.eyeAxes.map(([[x1, y1], [x2, y2]], idx) => (
                      <line
                        key={idx}
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="#facc15"
                        strokeWidth="0.005"
                        strokeLinecap="round"
                      />
                    ))}
                  </svg>
                )}
                <div className="live-hud-top">
                  <span className={`live-pill ${liveTrack.ready ? 'ok' : liveTrack.detected ? 'warn' : ''}`}>
                    <span className="live-dot" />
                    {!trackerReady
                      ? isId
                        ? 'Memuat Pelacak 478-Titik...'
                        : 'Loading 478-Pt Tracker...'
                      : liveTrack.ready
                        ? isId
                          ? `Wajah Terkunci • ${liveTrack.gender === 'female' ? 'Wanita' : 'Pria'}`
                          : `Face Locked • ${liveTrack.gender === 'female' ? 'Female' : 'Male'}`
                        : liveTrack.detected
                          ? Math.abs(liveTrack.rollDeg ?? 0) > 10
                            ? isId
                              ? 'Luruskan posisi kepala'
                              : 'Keep head level'
                            : isId
                              ? 'Posisikan wajah di tengah'
                              : 'Center your face'
                          : isId
                            ? 'Mencari wajah real-time...'
                            : 'Scanning for face...'}
                  </span>
                </div>
              </>
            ) : (
              <div className="scanner-placeholder">
                <div className="scan-icon-ring">
                  <ScanFace size={36} />
                </div>
                <h3>{isId ? 'Ambil atau Upload Selfie Depan' : 'Take or Upload a Front Selfie'}</h3>
                <p>
                  {isId
                    ? 'Hadap lurus ke kamera, ekspresi netral, pencahayaan merata. Profil pria/wanita terdeteksi otomatis.'
                    : 'Face forward with a neutral expression in even lighting. Male/female profile is detected automatically.'}
                </p>
              </div>
            )}

            {scanning && (
              <div className="scan-loader">
                <div className="spinner" />
                <strong>{isId ? 'Memindai 478 titik wajah...' : 'Scanning 478 facial landmarks...'}</strong>
                <span style={{ fontSize: 12.5, color: '#94a3b8' }}>
                  {isId ? 'Auto-detect profil & menghubungkan GlowMax AI' : 'Auto-detecting profile & connecting GlowMax AI'}
                </span>
              </div>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={handleFileSelected}
          />

          <div className="action-stack">
            {cameraActive ? (
              <>
                <button className="btn-primary" onClick={handleCameraCapture} disabled={scanning}>
                  <Camera size={18} />
                  {isId ? 'Jepret & Analisis Sekarang' : 'Capture & Analyze Now'}
                </button>
                <button className="btn-secondary" onClick={stopCamera} disabled={scanning}>
                  <X size={17} />
                  {isId ? 'Tutup Kamera' : 'Close Camera'}
                </button>
              </>
            ) : (
              <>
                <button className="btn-primary" onClick={startCamera} disabled={scanning}>
                  <Camera size={18} />
                  {isId ? 'Buka Kamera Selfie' : 'Open Selfie Camera'}
                </button>
                <button
                  className="btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={scanning}
                >
                  <Upload size={17} />
                  {isId ? 'Upload Foto dari Galeri' : 'Upload Photo from Gallery'}
                </button>
              </>
            )}
          </div>

          {scanError && <div className="error-banner">{scanError}</div>}

          <div className="trust-row">
            <span className="trust-pill">
              <UserCheck size={13} color="#22c55e" />
              {isId ? 'Auto-Detect Pria/Wanita' : 'Auto Gender Detect'}
            </span>
            <span className="trust-pill">
              <Sparkles size={13} color="#f97316" />
              GlowMax AI
            </span>
            <span className="trust-pill">
              <ShieldCheck size={13} color="#38bdf8" />
              {isId ? 'Tanpa Paywall' : 'Free Access'}
            </span>
          </div>

          {!isNativeApp && (
            <a
              href={APK_DOWNLOAD_URL}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary"
              style={{ marginTop: 14, textDecoration: 'none' }}
            >
              <Download size={16} color="#22c55e" />
              {isId ? 'Unduh APK Android (Gratis)' : 'Download Android APK (Free)'}
            </a>
          )}

          <p className="disclaimer">
            {isId
              ? 'Catatan: GlowMax adalah alat gaya hidup & grooming, bukan saran medis.'
              : 'Note: GlowMax is a lifestyle & grooming tool and does not provide medical advice.'}
          </p>
        </main>
      ) : (
        <main className="results-shell" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
          <div className="slide-header">
            <button
              className="slide-nav-btn"
              onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}
              disabled={slideIndex === 0}
              aria-label="Previous slide"
            >
              <ChevronLeft size={18} />
            </button>
            <h2 className="slide-title">{slideTitles[slideIndex]}</h2>
            <button
              className="slide-nav-btn"
              onClick={() => setSlideIndex((i) => Math.min(3, i + 1))}
              disabled={slideIndex === 3}
              aria-label="Next slide"
            >
              <ChevronRight size={18} />
            </button>
          </div>

          {/* Subtle Auto-Detected Profile Strip */}
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 14 }}>
            <span className="trust-pill" style={{ gap: 6 }}>
              <UserCheck size={13} color="#22c55e" />
              {isId ? 'Terdeteksi:' : 'Detected:'}{' '}
              <strong style={{ color: '#fff' }}>
                {currentScan.gender === 'male' ? (isId ? 'Pria' : 'Male') : isId ? 'Wanita' : 'Female'}
              </strong>
              {aiLoading && (
                <span style={{ color: '#fdba74' }}>
                  • {isId ? 'Menyempurnakan AI...' : 'Refining AI...'}
                </span>
              )}
            </span>
          </div>

          <div className="slide-body">
            {/* SLIDE 0: your scan */}
            {slideIndex === 0 && (
              <>
                <div className="scan-preview-card">
                  <img
                    src={currentScan.imageDataUrl}
                    alt="Your face scan"
                    className="scan-preview-img"
                  />
                  {showMesh && (
                    <svg className="mesh-svg" viewBox="0 0 1 1" preserveAspectRatio="none">
                      <polyline
                        points={currentScan.overlay.jawContour.map(([x, y]) => `${x},${y}`).join(' ')}
                        fill="none"
                        stroke="#22c55e"
                        strokeWidth="0.0045"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.85"
                      />
                      <line
                        x1={currentScan.overlay.cheekLine[0][0]}
                        y1={currentScan.overlay.cheekLine[0][1]}
                        x2={currentScan.overlay.cheekLine[1][0]}
                        y2={currentScan.overlay.cheekLine[1][1]}
                        stroke="#38bdf8"
                        strokeWidth="0.003"
                        strokeDasharray="0.014 0.01"
                        opacity="0.8"
                      />
                      <line
                        x1={currentScan.overlay.midline[0][0]}
                        y1={currentScan.overlay.midline[0][1]}
                        x2={currentScan.overlay.midline[1][0]}
                        y2={currentScan.overlay.midline[1][1]}
                        stroke="rgba(255,255,255,0.55)"
                        strokeWidth="0.0025"
                        strokeDasharray="0.012 0.012"
                      />
                      {currentScan.overlay.eyeAxes.map(([[x1, y1], [x2, y2]], idx) => (
                        <line
                          key={idx}
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke="#f97316"
                          strokeWidth="0.005"
                          strokeLinecap="round"
                        />
                      ))}
                    </svg>
                  )}
                </div>

                <div className="mesh-toggle-row">
                  <button
                    className={`chip-toggle ${showMesh ? 'active' : ''}`}
                    onClick={() => setShowMesh((v) => !v)}
                  >
                    <ScanFace size={14} />
                    {showMesh
                      ? isId
                        ? 'Overlay Geometri: ON'
                        : 'Geometry Mesh: ON'
                      : isId
                        ? 'Overlay Geometri: OFF'
                        : 'Geometry Mesh: OFF'}
                  </button>
                  <span style={{ fontSize: 12, color: '#94a3b8' }}>
                    {isId ? 'Simetri' : 'Symmetry'}:{' '}
                    <strong style={{ color: '#fff' }}>{currentScan.scores.symmetry}</strong>
                  </span>
                </div>

                {currentScan.lightingWarning && (
                  <div className="warn-banner">{currentScan.lightingWarning}</div>
                )}
              </>
            )}

            {/* SLIDE 1: your ratings */}
            {slideIndex === 1 && (
              <>
                <div className="ratings-grid">
                  {[
                    { label: 'Overall', value: currentScan.scores.overall },
                    { label: 'Potential', value: currentScan.scores.potential },
                    { label: 'Jawline', value: currentScan.scores.jawline },
                    { label: 'Cheekbones', value: currentScan.scores.cheekbones },
                    { label: 'Skin quality', value: currentScan.scores.skinQuality },
                    {
                      label: currentScan.gender === 'male' ? 'Masculinity' : 'Harmony',
                      value: currentScan.scores.sixthScore,
                    },
                  ].map((item) => (
                    <div key={item.label} className="score-card">
                      <span className="score-label">{item.label}</span>
                      <span className="score-value">{item.value}</span>
                      <div className="score-bar-track">
                        <div
                          className="score-bar-fill"
                          style={{
                            width: `${item.value}%`,
                            backgroundColor: scoreBarColor(item.value),
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <button className="share-link-btn" onClick={handleShareCard} disabled={shareBusy}>
                  <Share2 size={15} />
                  {shareBusy
                    ? isId
                      ? 'Menyiapkan kartu...'
                      : 'Preparing card...'
                    : isId
                      ? 'bagikan kartu skor ke teman'
                      : 'tap to share with your friends'}
                </button>
              </>
            )}

            {/* SLIDE 2: your analysis */}
            {slideIndex === 2 && (
              <>
                <div className="analysis-stack">
                  {[
                    {
                      key: 'Canthal Tilt',
                      val: `${currentScan.analysis.canthalTilt} (${currentScan.analysis.canthalTiltDeg > 0 ? '+' : ''}${currentScan.analysis.canthalTiltDeg}°)`,
                    },
                    { key: 'Eye Shape', val: currentScan.analysis.eyeShape },
                    { key: 'Eye Type', val: currentScan.analysis.eyeType },
                    { key: 'Face Shape', val: currentScan.analysis.faceShape },
                    { key: 'Maxilla Development', val: currentScan.analysis.maxillaDevelopment },
                    { key: 'Nose Shape', val: currentScan.analysis.noseShape },
                  ].map((row) => (
                    <div key={row.key} className="analysis-row">
                      <span className="analysis-key">{row.key}</span>
                      <span className="analysis-val">{row.val}</span>
                    </div>
                  ))}
                </div>

                <button className="share-link-btn" onClick={handleShareCard} disabled={shareBusy}>
                  <Share2 size={15} />
                  {isId ? 'bagikan kartu skor ke teman' : 'tap to share with your friends'}
                </button>
              </>
            )}

            {/* SLIDE 3: your recommendations + Private GlowMax AI */}
            {slideIndex === 3 && (
              <>
                <div className="ai-coach-card">
                  <div className="ai-coach-top">
                    <span className="ai-badge">
                      <Sparkles size={13} />
                      GlowMax AI Engine
                    </span>
                    {!aiLoading && (
                      <button
                        className="small-btn"
                        onClick={() => void requestCloudAi(currentScan)}
                        title="Refresh GlowMax AI"
                      >
                        <RefreshCw size={12} />
                      </button>
                    )}
                  </div>

                  {aiLoading ? (
                    <p className="ai-summary">
                      {isId
                        ? 'GlowMax AI sedang menganalisis fotomu secara online & menyusun saran personal...'
                        : 'GlowMax AI is analyzing your photo online & tailoring your routine...'}
                    </p>
                  ) : currentScan.aiCoach ? (
                    <>
                      <p className="ai-headline">{currentScan.aiCoach.headline}</p>
                      <p className="ai-summary">{currentScan.aiCoach.summary}</p>
                      {currentScan.aiCoach.strengths.length > 0 && (
                        <div className="ai-tags">
                          {currentScan.aiCoach.strengths.slice(0, 3).map((s, i) => (
                            <span key={i} className="ai-tag">
                              ✦ {s}
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="ai-summary" style={{ color: '#fde68a' }}>
                      {aiError ||
                        (isId
                          ? 'Ketuk tombol muat ulang untuk menyambungkan ke GlowMax AI.'
                          : 'Tap refresh to connect to GlowMax AI.')}
                    </p>
                  )}
                </div>

                <div className="rec-stack">
                  {currentScan.recommendations.map((rec) => (
                    <button key={rec.id} className="rec-card" onClick={() => setActiveRec(rec)}>
                      <span
                        className="rec-dot"
                        style={{ backgroundColor: rec.accentColor, color: rec.accentColor }}
                      />
                      <div className="rec-text">
                        <h4 className="rec-title">{rec.title}</h4>
                        <p className="rec-desc">{rec.description}</p>
                      </div>
                      <ChevronRight size={18} color="#64748b" />
                    </button>
                  ))}
                </div>

                <button
                  className="btn-primary"
                  onClick={() => {
                    setCurrentScan(null);
                    setSlideIndex(0);
                  }}
                >
                  {isId ? 'Scan Baru' : 'Continue'}
                </button>
              </>
            )}
          </div>

          <div className="dots-row" role="tablist" aria-label="Result slides">
            {slideTitles.map((title, idx) => (
              <button
                key={title}
                className={`dot ${slideIndex === idx ? 'active' : ''}`}
                onClick={() => setSlideIndex(idx)}
                aria-label={title}
              />
            ))}
          </div>
        </main>
      )}

      {/* Routine Detail Checklist Sheet */}
      {activeRec && (
        <div className="modal-backdrop" onClick={() => setActiveRec(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>{activeRec.title}</h3>
              <button className="icon-btn" onClick={() => setActiveRec(null)} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <p style={{ margin: '0 0 14px', fontSize: 13.5, color: '#94a3b8', lineHeight: 1.5 }}>
              {activeRec.description}
            </p>
            {activeRec.steps.map((step, idx) => {
              const key = `${activeRec.id}_${idx}`;
              const done = Boolean(checks[key]);
              return (
                <div
                  key={key}
                  className={`checklist-item ${done ? 'done' : ''}`}
                  onClick={() => toggleChecklist(key)}
                >
                  {done ? (
                    <CheckCircle2 size={18} color="#22c55e" style={{ flexShrink: 0, marginTop: 1 }} />
                  ) : (
                    <Circle size={18} color="#64748b" style={{ flexShrink: 0, marginTop: 1 }} />
                  )}
                  <span>{step}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* History Modal */}
      {showHistory && (
        <div className="modal-backdrop" onClick={() => setShowHistory(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>{isId ? 'Riwayat Progress' : 'Progress History'}</h3>
              <button className="icon-btn" onClick={() => setShowHistory(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>

            {history.length === 0 ? (
              <p style={{ color: '#94a3b8', fontSize: 13.5 }}>
                {isId
                  ? 'Belum ada riwayat scan. Lakukan scan pertamamu untuk mulai melacak progres!'
                  : 'No scans yet. Take your first scan to start tracking progress!'}
              </p>
            ) : (
              history.map((item) => (
                <div key={item.id} className="history-item">
                  <img src={item.imageDataUrl} alt="" className="history-thumb" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>
                      Overall {item.scores.overall} • Potential {item.scores.potential}
                    </div>
                    <div style={{ fontSize: 12, color: '#94a3b8' }}>
                      {new Date(item.createdAt).toLocaleDateString(isId ? 'id-ID' : 'en-US', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      • {item.gender === 'male' ? (isId ? 'Pria' : 'Male') : isId ? 'Wanita' : 'Female'} •{' '}
                      {item.analysis.faceShape}
                    </div>
                  </div>
                  <button
                    className="small-btn"
                    onClick={() => {
                      setCurrentScan(item);
                      setSlideIndex(1);
                      setShowHistory(false);
                    }}
                  >
                    {isId ? 'Buka' : 'Open'}
                  </button>
                  <button
                    className="small-btn"
                    onClick={() => setHistory(deleteScanFromHistory(item.id))}
                    aria-label="Delete scan"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
