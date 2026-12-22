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
  Settings,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AiCoachResponse, RecommendationCard, ScanResult } from './types';
import { analyzeFaceImage } from './engine/mediapipeScanner';
import { generateShareCardBlob } from './engine/shareCard';
import {
  deleteScanFromHistory,
  loadRoutineChecks,
  loadScanHistory,
  loadSettings,
  saveRoutineChecks,
  saveScanToHistory,
  saveSettings,
  type StoredSettings,
} from './engine/storage';

const APK_DOWNLOAD_URL =
  'https://github.com/raditnare90-lgtm/GlowMax/releases/latest/download/GlowMax-android.apk';

const FREE_MODEL_OPTIONS = [
  { id: 'google/gemma-4-26b-a4b-it:free', label: 'Google Gemma 4 26B Vision (Free)' },
  { id: 'google/gemma-4-31b-it:free', label: 'Google Gemma 4 31B Vision (Free)' },
  { id: 'nvidia/nemotron-3.5-super-vl:free', label: 'NVIDIA Nemotron 3.5 Super VL (Free)' },
];

const CATEGORY_ACCENT: Record<string, string> = {
  hair: '#facc15',
  skin: '#38bdf8',
  jaw: '#fb923c',
  grooming: '#c084fc',
};

function scoreBarColor(value: number): string {
  if (value >= 80) return '#22c55e';
  if (value >= 72) return '#a3e635';
  return '#f59e0b';
}

export default function App() {
  const [settings, setSettings] = useState<StoredSettings>(() => loadSettings());
  const [hasServerKey, setHasServerKey] = useState(false);
  const [history, setHistory] = useState<ScanResult[]>(() => loadScanHistory());
  const [checks, setChecks] = useState<Record<string, boolean>>(() => loadRoutineChecks());

  const [currentScan, setCurrentScan] = useState<ScanResult | null>(null);
  const [slideIndex, setSlideIndex] = useState(0);
  const [showMesh, setShowMesh] = useState(true);
  const [activeRec, setActiveRec] = useState<RecommendationCard | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [shareBusy, setShareBusy] = useState(false);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const touchStartX = useRef<number | null>(null);

  const isId = settings.lang === 'id';

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.hasServerKey) setHasServerKey(true);
      })
      .catch(() => {
        // Offline / static host without local proxy
      });
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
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

  async function requestAiCoach(scan: ScanResult) {
    if (!hasServerKey && !settings.customApiKey.trim()) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/ai-coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: scan.imageDataUrl,
          scores: scan.scores,
          analysis: scan.analysis,
          gender: scan.gender,
          lang: settings.lang,
          model: settings.preferredModel,
          customApiKey: settings.customApiKey.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.coach) {
        throw new Error(data?.error || 'AI Coach gagal merespons.');
      }
      const coach: AiCoachResponse = {
        model: data.model,
        headline: data.coach.headline || '',
        summary: data.coach.summary || '',
        strengths: Array.isArray(data.coach.strengths) ? data.coach.strengths : [],
        focusAreas: Array.isArray(data.coach.focusAreas) ? data.coach.focusAreas : [],
        recommendations: Array.isArray(data.coach.recommendations)
          ? data.coach.recommendations
          : undefined,
      };

      const mergedRecs: RecommendationCard[] =
        coach.recommendations && coach.recommendations.length >= 3
          ? coach.recommendations.slice(0, 4).map((r, idx) => ({
              id: `ai-rec-${idx}`,
              category: r.category || 'grooming',
              title: r.title,
              description: r.description,
              steps: Array.isArray(r.steps) && r.steps.length > 0 ? r.steps : scan.recommendations[idx]?.steps ?? [],
              accentColor: CATEGORY_ACCENT[r.category] || '#f97316',
            }))
          : scan.recommendations;

      const updated: ScanResult = { ...scan, aiCoach: coach, recommendations: mergedRecs };
      setCurrentScan((prev) => (prev?.id === scan.id ? updated : prev));
      setHistory(saveScanToHistory(updated));
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI Coach sedang sibuk.');
    } finally {
      setAiLoading(false);
    }
  }

  async function runScanFromSource(source: HTMLImageElement | HTMLVideoElement) {
    setScanning(true);
    setScanError(null);
    setAiError(null);
    try {
      const result = await analyzeFaceImage(source, settings.gender, settings.lang);
      stopCamera();
      setCurrentScan(result);
      setSlideIndex(1); // Land straight on "your ratings" for instant wow-factor (slide 0 is "your scan")
      setHistory(saveScanToHistory(result));
      void requestAiCoach(result);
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

  return (
    <div className="app-frame">
      {/* Top Bar */}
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
            onClick={() => setSettings((s) => ({ ...s, lang: s.lang === 'id' ? 'en' : 'id' }))}
            title="Switch Language"
          >
            {settings.lang.toUpperCase()}
          </button>
          <button
            className="icon-btn"
            onClick={() => setShowHistory(true)}
            title={isId ? 'Riwayat Scan' : 'Scan History'}
          >
            <History size={16} />
            {history.length > 0 && <span>{history.length}</span>}
          </button>
          <button
            className="icon-btn"
            onClick={() => setShowSettings(true)}
            title={isId ? 'Pengaturan AI' : 'AI Settings'}
          >
            <Settings size={16} />
          </button>
        </div>
      </header>

      {/* Main View: Home Scanner OR 4-Slide Results */}
      {!currentScan ? (
        <main>
          <div className="hero-header">
            <h1 className="hero-title">
              {isId ? 'Analisis Wajah & Rutin Harian' : 'AI Face Analysis & Routine'}
            </h1>
            <p className="hero-sub">
              {isId
                ? 'Ukur proporsi wajah 478-titik secara instan di perangkat + saran personal AI Coach gratis.'
                : 'Instant 478-point on-device facial geometry + personalized free AI Vision coaching.'}
            </p>
          </div>

          <div className="segmented" role="tablist" aria-label="Profile Mode">
            <button
              className={`seg-btn ${settings.gender === 'male' ? 'active' : ''}`}
              onClick={() => setSettings((s) => ({ ...s, gender: 'male' }))}
            >
              {isId ? 'Mode Pria' : 'Male'}
            </button>
            <button
              className={`seg-btn ${settings.gender === 'female' ? 'active' : ''}`}
              onClick={() => setSettings((s) => ({ ...s, gender: 'female' }))}
            >
              {isId ? 'Mode Wanita' : 'Female'}
            </button>
          </div>

          <div className="scanner-box">
            {cameraActive ? (
              <>
                <video ref={videoRef} className="camera-video" playsInline muted />
                <div className="face-guide">
                  <div className="face-oval" />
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
                    ? 'Hadap lurus ke kamera, ekspresi netral, pencahayaan merata tanpa kacamata.'
                    : 'Face forward with a neutral expression in even lighting without glasses.'}
                </p>
              </div>
            )}

            {scanning && (
              <div className="scan-loader">
                <div className="spinner" />
                <strong>{isId ? 'Memetakan 478 titik wajah...' : 'Mapping 478 facial landmarks...'}</strong>
                <span style={{ fontSize: 12.5, color: '#94a3b8' }}>
                  {isId ? 'Berjalan langsung di perangkatmu' : 'Running locally on your device'}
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
              <ShieldCheck size={13} color="#22c55e" />
              {isId ? 'Tanpa Paywall' : 'No Paywall'}
            </span>
            <span className="trust-pill">
              <ScanFace size={13} color="#38bdf8" />
              MediaPipe 478-pt
            </span>
            <span className="trust-pill">
              <Sparkles size={13} color="#f97316" />
              {hasServerKey || settings.customApiKey
                ? 'OpenRouter AI Aktif'
                : isId
                  ? 'Mode Lokal Gratis'
                  : 'Free On-Device'}
            </span>
          </div>

          {typeof window !== 'undefined' && !(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() && (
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
                    {isId ? 'Simetri' : 'Symmetry'}: <strong style={{ color: '#fff' }}>{currentScan.scores.symmetry}</strong>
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

            {/* SLIDE 3: your recommendations + AI Coach */}
            {slideIndex === 3 && (
              <>
                {(aiLoading || currentScan.aiCoach || aiError) && (
                  <div className="ai-coach-card">
                    <div className="ai-coach-top">
                      <span className="ai-badge">
                        <Sparkles size={13} />
                        {currentScan.aiCoach
                          ? `GlowMax AI • ${currentScan.aiCoach.model.split('/').pop()?.replace(':free', '')}`
                          : 'GlowMax AI Vision Coach'}
                      </span>
                      {!aiLoading && (
                        <button
                          className="small-btn"
                          onClick={() => void requestAiCoach(currentScan)}
                          title="Regenerate AI Coach"
                        >
                          <RefreshCw size={12} />
                        </button>
                      )}
                    </div>

                    {aiLoading ? (
                      <p className="ai-summary">
                        {isId
                          ? 'AI Vision sedang membaca fotomu & meracik saran personal gratis via OpenRouter...'
                          : 'AI Vision is reviewing your photo & tailoring coaching via OpenRouter...'}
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
                        {aiError}
                      </p>
                    )}
                  </div>
                )}

                <div className="rec-stack">
                  {currentScan.recommendations.map((rec) => (
                    <button key={rec.id} className="rec-card" onClick={() => setActiveRec(rec)}>
                      <span className="rec-dot" style={{ backgroundColor: rec.accentColor, color: rec.accentColor }} />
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

          {/* 4 Pagination Dots */}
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
                      • {item.analysis.faceShape}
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

      {/* Settings Modal */}
      {showSettings && (
        <div className="modal-backdrop" onClick={() => setShowSettings(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>{isId ? 'Pengaturan AI & Bahasa' : 'AI & App Settings'}</h3>
              <button className="icon-btn" onClick={() => setShowSettings(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>

            <div className="trust-pill" style={{ width: '100%', justifyContent: 'flex-start', padding: '9px 12px' }}>
              <ShieldCheck size={15} color={hasServerKey ? '#22c55e' : '#94a3b8'} />
              <span>
                {hasServerKey
                  ? isId
                    ? 'Server Proxy OpenRouter aktif (.env.local aman di sisi server)'
                    : 'Local OpenRouter proxy active (.env.local server-side)'
                  : isId
                    ? 'Belum ada key di server — kamu bisa isi key OpenRouter sendiri di bawah'
                    : 'No server key detected — optionally enter your OpenRouter key below'}
              </span>
            </div>

            <label className="field-label">
              {isId ? 'Model Vision Gratis (OpenRouter)' : 'Free Vision Model (OpenRouter)'}
            </label>
            <select
              className="text-input"
              value={settings.preferredModel}
              onChange={(e) => setSettings((s) => ({ ...s, preferredModel: e.target.value }))}
            >
              {FREE_MODEL_OPTIONS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>

            <label className="field-label">
              {isId
                ? 'Override OpenRouter API Key (opsional — kosongkan untuk pakai .env.local)'
                : 'Override OpenRouter API Key (optional — leave blank for server .env.local)'}
            </label>
            <input
              type="password"
              className="text-input"
              placeholder="sk-or-v1-..."
              value={settings.customApiKey}
              onChange={(e) => setSettings((s) => ({ ...s, customApiKey: e.target.value }))}
            />

            <button
              className="btn-primary"
              style={{ marginTop: 18 }}
              onClick={() => setShowSettings(false)}
            >
              {isId ? 'Simpan' : 'Done'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
