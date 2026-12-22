import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { AppLang, GenderMode, Point3D, ScanResult, SkinSampleMetrics } from '../types';
import { computeFaceMetrics, extractOverlay } from './faceMath';

const WASM_ROOT = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

let landmarkerPromise: Promise<FaceLandmarker> | null = null;

async function getLandmarker(): Promise<FaceLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(WASM_ROOT);
      try {
        return await FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
          runningMode: 'IMAGE',
          numFaces: 1,
        });
      } catch {
        // Fallback to CPU delegate when headless/WebGL context is unavailable
        return await FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
          runningMode: 'IMAGE',
          numFaces: 1,
        });
      }
    })();
  }
  return landmarkerPromise;
}

/** Resize uploaded/captured image cleanly so both MediaPipe and optional OpenRouter vision stay fast (<400KB). */
export async function prepareScanCanvas(source: HTMLImageElement | HTMLVideoElement): Promise<{
  canvas: HTMLCanvasElement;
  dataUrl: string;
}> {
  const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  if (!srcW || !srcH) {
    throw new Error('Gambar belum siap dibaca.');
  }

  const maxSide = 960;
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const w = Math.round(srcW * scale);
  const h = Math.round(srcH * scale);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D tidak tersedia.');

  ctx.drawImage(source, 0, 0, w, h);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  return { canvas, dataUrl };
}

/**
 * Estimates skin evenness locally from cheek and forehead patches (no server upload).
 * shortcut: 2D pixel luminance/redness variance is sensitive to heavy shadows or beauty filters; upgrade to a dedicated skin segmentation model if clinical accuracy is ever needed.
 */
function sampleSkinQuality(canvas: HTMLCanvasElement, landmarks: Point3D[]): SkinSampleMetrics {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { skinScore: 78, brightness: 128 };

  const patchCenters = [
    landmarks[118], // left cheek
    landmarks[347], // right cheek
    landmarks[151], // forehead
  ];
  const radius = Math.max(8, Math.round(Math.min(canvas.width, canvas.height) * 0.025));

  let totalVar = 0;
  let totalRedSpread = 0;
  let totalLuma = 0;
  let validPatches = 0;

  for (const pt of patchCenters) {
    const cx = Math.round(pt.x * canvas.width);
    const cy = Math.round(pt.y * canvas.height);
    const x0 = Math.max(0, cx - radius);
    const y0 = Math.max(0, cy - radius);
    const pw = Math.min(canvas.width - x0, radius * 2);
    const ph = Math.min(canvas.height - y0, radius * 2);
    if (pw < 4 || ph < 4) continue;

    const { data } = ctx.getImageData(x0, y0, pw, ph);
    const count = data.length / 4;
    let sumL = 0;
    let sumSqL = 0;
    let sumRedIdx = 0;
    let sumSqRed = 0;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const redIdx = r - (g + b) / 2;
      sumL += luma;
      sumSqL += luma * luma;
      sumRedIdx += redIdx;
      sumSqRed += redIdx * redIdx;
    }

    const meanL = sumL / count;
    const stdL = Math.sqrt(Math.max(0, sumSqL / count - meanL * meanL));
    const meanR = sumRedIdx / count;
    const stdR = Math.sqrt(Math.max(0, sumSqRed / count - meanR * meanR));

    totalLuma += meanL;
    totalVar += stdL;
    totalRedSpread += stdR;
    validPatches += 1;
  }

  if (validPatches === 0) return { skinScore: 78, brightness: 128 };

  const avgStdL = totalVar / validPatches;
  const avgStdR = totalRedSpread / validPatches;
  const avgBrightness = totalLuma / validPatches;

  // Lower local texture/redness variance => smoother, more even skin tone
  const penalty = Math.max(0, avgStdL - 7) * 0.95 + Math.max(0, avgStdR - 4) * 1.15;
  const skinScore = Math.max(54, Math.min(95, Math.round(93 - penalty)));
  return { skinScore, brightness: Math.round(avgBrightness) };
}

export async function analyzeFaceImage(
  source: HTMLImageElement | HTMLVideoElement,
  gender: GenderMode,
  lang: AppLang,
): Promise<ScanResult> {
  const { canvas, dataUrl } = await prepareScanCanvas(source);
  const landmarker = await getLandmarker();
  const detection = landmarker.detect(canvas);

  if (!detection.faceLandmarks || detection.faceLandmarks.length === 0) {
    throw new Error(
      lang === 'id'
        ? 'Wajah tidak terdeteksi. Pastikan wajah menghadap depan dengan pencahayaan cukup.'
        : 'No face detected. Please face forward in even lighting and try again.',
    );
  }

  const rawLandmarks: Point3D[] = detection.faceLandmarks[0];
  const skin = sampleSkinQuality(canvas, rawLandmarks);
  const { scores, analysis, recommendations } = computeFaceMetrics(rawLandmarks, skin, gender, lang);
  const overlay = extractOverlay(rawLandmarks);

  let lightingWarning: string | undefined;
  if (skin.brightness < 65) {
    lightingWarning =
      lang === 'id'
        ? 'Foto agak gelap — pencahayaan lebih terang membuat estimasi kulit lebih akurat.'
        : 'Photo is quite dark — brighter even lighting improves skin analysis accuracy.';
  } else if (skin.brightness > 225) {
    lightingWarning =
      lang === 'id'
        ? 'Foto agak overexposed — hindari cahaya langsung terlalu silau.'
        : 'Photo is slightly overexposed — softer indirect lighting works best.';
  }

  return {
    id: `scan_${Date.now()}`,
    createdAt: new Date().toISOString(),
    gender,
    imageDataUrl: dataUrl,
    scores,
    analysis,
    recommendations,
    overlay,
    lightingWarning,
  };
}
