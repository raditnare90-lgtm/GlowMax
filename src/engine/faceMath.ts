import type {
  AppLang,
  FaceAnalysisAttributes,
  GenderMode,
  Point3D,
  RecommendationCard,
  ScanOverlayData,
  ScoreBreakdown,
  SkinSampleMetrics,
} from '../types.ts';

function dist2D(a: Point3D, b: Point3D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Pure 0-100 proportionality scorer with zero artificial boosts, penalties, or fake floors/ceilings.
 * 0 deviation => 100; 1x tolerance => 50; >= 2x tolerance => 0.
 */
function ratioScore(value: number, ideal: number, tolerance: number): number {
  const normalizedErr = Math.abs(value - ideal) / (tolerance * 2);
  return clamp(Math.round((1 - normalizedErr) * 100), 0, 100);
}

/** Rotate every landmark around the midpoint between the eyes so head roll doesn't skew tilt/symmetry. */
function deskewLandmarks(landmarks: Point3D[]): Point3D[] {
  const leftOuter = landmarks[33];
  const rightOuter = landmarks[263];
  const cx = (leftOuter.x + rightOuter.x) / 2;
  const cy = (leftOuter.y + rightOuter.y) / 2;
  const rollAngle = Math.atan2(rightOuter.y - leftOuter.y, rightOuter.x - leftOuter.x);
  const cos = Math.cos(-rollAngle);
  const sin = Math.sin(-rollAngle);

  return landmarks.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    return {
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos,
      z: p.z,
    };
  });
}

/**
 * Fast on-device structural gender baseline (refined immediately by online GlowMax AI Vision).
 * shortcut: landmark ratios alone have moderate accuracy on androgynous faces; online Vision AI overrides with detectedGender when available.
 */
export function estimateGenderFromLandmarks(rawLandmarks: Point3D[]): GenderMode {
  if (rawLandmarks.length < 468) return 'male';
  const lm = deskewLandmarks(rawLandmarks);

  const cheekWidth = Math.max(dist2D(lm[234], lm[454]), 1e-4);
  const jawWidth = Math.max(dist2D(lm[172], lm[397]), 1e-4);
  const chinWidth = Math.max(dist2D(lm[149], lm[378]), 1e-4);
  const leftEyeW = Math.max(dist2D(lm[33], lm[133]), 1e-4);
  const rightEyeW = Math.max(dist2D(lm[362], lm[263]), 1e-4);
  const leftEyeH = dist2D(lm[159], lm[145]);
  const rightEyeH = dist2D(lm[386], lm[374]);

  const jawToCheek = jawWidth / cheekWidth;
  const chinToJaw = chinWidth / Math.max(jawWidth, 1e-4);
  const browEyeRatio =
    (Math.abs(lm[159].y - lm[105].y) / leftEyeW + Math.abs(lm[386].y - lm[334].y) / rightEyeW) / 2;
  const eyeAspect = (leftEyeH / leftEyeW + rightEyeH / rightEyeW) / 2;

  let maleSignal = 0;
  if (jawToCheek >= 0.805) maleSignal += 1.2;
  else maleSignal -= 1.0;

  if (browEyeRatio <= 0.39) maleSignal += 1.1;
  else maleSignal -= 0.9;

  if (chinToJaw >= 0.53) maleSignal += 0.6;
  else maleSignal -= 0.5;

  if (eyeAspect <= 0.355) maleSignal += 0.5;
  else maleSignal -= 0.5;

  return maleSignal >= 0 ? 'male' : 'female';
}

const JAW_INDICES = [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454];

export function extractOverlay(rawLandmarks: Point3D[]): ScanOverlayData {
  const pt = (idx: number): [number, number] => [rawLandmarks[idx].x, rawLandmarks[idx].y];
  return {
    jawContour: JAW_INDICES.map(pt),
    eyeAxes: [
      [pt(33), pt(133)],
      [pt(362), pt(263)],
    ],
    cheekLine: [pt(234), pt(454)],
    midline: [pt(10), pt(152)],
  };
}

export function computeFaceMetrics(
  rawLandmarks: Point3D[],
  skin: SkinSampleMetrics,
  gender: GenderMode,
  lang: AppLang,
): {
  scores: ScoreBreakdown;
  analysis: FaceAnalysisAttributes;
  recommendations: RecommendationCard[];
} {
  if (rawLandmarks.length < 468) {
    throw new Error(`Expected at least 468 face landmarks, received ${rawLandmarks.length}`);
  }

  const lm = deskewLandmarks(rawLandmarks);

  const faceHeight = Math.max(dist2D(lm[10], lm[152]), 1e-4);
  const cheekWidth = Math.max(dist2D(lm[234], lm[454]), 1e-4);
  const foreheadWidth = Math.max(dist2D(lm[54], lm[284]), 1e-4);
  const jawWidth = Math.max(dist2D(lm[172], lm[397]), 1e-4);
  const chinWidth = Math.max(dist2D(lm[149], lm[378]), 1e-4);

  const leftEyeW = Math.max(dist2D(lm[33], lm[133]), 1e-4);
  const leftEyeH = dist2D(lm[159], lm[145]);
  const rightEyeW = Math.max(dist2D(lm[362], lm[263]), 1e-4);
  const rightEyeH = dist2D(lm[386], lm[374]);
  const eyeAspect = (leftEyeH / leftEyeW + rightEyeH / rightEyeW) / 2;

  const leftTiltRad = Math.atan2(lm[133].y - lm[33].y, Math.abs(lm[133].x - lm[33].x) || 1e-4);
  const rightTiltRad = Math.atan2(lm[362].y - lm[263].y, Math.abs(lm[263].x - lm[362].x) || 1e-4);
  const canthalTiltDeg = Number((((leftTiltRad + rightTiltRad) / 2) * (180 / Math.PI)).toFixed(1));

  const leftBrowDist = Math.abs(lm[159].y - lm[105].y) / leftEyeW;
  const rightBrowDist = Math.abs(lm[386].y - lm[334].y) / rightEyeW;
  const browEyeRatio = (leftBrowDist + rightBrowDist) / 2;

  const midX = (lm[168].x + lm[2].x + lm[152].x) / 3;
  const symPairs: Array<[number, number]> = [
    [33, 263],
    [133, 362],
    [234, 454],
    [172, 397],
    [61, 291],
    [105, 334],
    [129, 358],
  ];
  let symPenalty = 0;
  for (const [lIdx, rIdx] of symPairs) {
    const dlx = Math.abs(midX - lm[lIdx].x);
    const drx = Math.abs(lm[rIdx].x - midX);
    const dxDiff = Math.abs(dlx - drx) / cheekWidth;
    const dyDiff = Math.abs(lm[lIdx].y - lm[rIdx].y) / faceHeight;
    symPenalty += dxDiff + dyDiff;
  }
  const avgSymErr = symPenalty / symPairs.length;
  const symmetry = clamp(Math.round((1 - avgSymErr * 4.5) * 100), 0, 100);

  const heightToCheek = faceHeight / cheekWidth;
  const jawToCheek = jawWidth / cheekWidth;
  const foreheadToCheek = foreheadWidth / cheekWidth;
  const chinToJaw = chinWidth / jawWidth;

  const midThird = Math.max(Math.abs(lm[2].y - lm[9].y), 1e-4);
  const lowerThird = Math.max(Math.abs(lm[152].y - lm[2].y), 1e-4);
  const thirdRatio = midThird / lowerThird;

  const cheekDepth = ((lm[234].z + lm[454].z) / 2) - ((lm[118].z + lm[347].z) / 2);
  const maxillaBalanceScore = clamp(
    Math.round(ratioScore(thirdRatio, 0.96, 0.25) * 0.65 + clamp(75 + cheekDepth * 140, 55, 95) * 0.35),
    55,
    95,
  );

  const noseWidth = dist2D(lm[129], lm[358]);
  const noseLength = Math.max(dist2D(lm[6], lm[2]), 1e-4);
  const noseRatio = noseWidth / noseLength;
  const noseToCheek = noseWidth / cheekWidth;

  const idealJawRatio = gender === 'male' ? 0.84 : 0.77;
  const jawline = clamp(
    Math.round(ratioScore(jawToCheek, idealJawRatio, 0.14) * 0.65 + symmetry * 0.35),
    0,
    100,
  );

  const cheekProminence = cheekWidth / Math.max((foreheadWidth + jawWidth) / 2, 1e-4);
  const cheekbones = clamp(
    Math.round(ratioScore(cheekProminence, 1.13, 0.13) * 0.6 + symmetry * 0.4),
    0,
    100,
  );

  const skinQuality = clamp(Math.round(skin.skinScore), 0, 100);

  const sixthScore =
    gender === 'male'
      ? clamp(
          Math.round(
            ratioScore(jawToCheek, 0.86, 0.15) * 0.45 +
              ratioScore(browEyeRatio, 0.34, 0.15) * 0.3 +
              ratioScore(chinToJaw, 0.56, 0.14) * 0.25,
          ),
          0,
          100,
        )
      : clamp(
          Math.round(
            symmetry * 0.45 +
              ratioScore(thirdRatio, 0.98, 0.2) * 0.3 +
              ratioScore(eyeAspect, 0.38, 0.13) * 0.25,
          ),
          0,
          100,
        );

  // Pure weighted average on 0..100 — zero artificial addition or subtraction
  const overall = clamp(
    Math.round(
      symmetry * 0.22 +
        jawline * 0.22 +
        cheekbones * 0.18 +
        skinQuality * 0.2 +
        sixthScore * 0.18,
    ),
    0,
    100,
  );

  // Raw improvable potential from skin & posture headroom only (zero forced minimum boost)
  const skinHeadroom = Math.max(0, 100 - skinQuality) * 0.2;
  const jawHeadroom = Math.max(0, 100 - jawline) * 0.1;
  const potential = clamp(Math.round(overall + skinHeadroom + jawHeadroom), overall, 100);

  const canthalTilt =
    canthalTiltDeg >= 2.2
      ? 'Positive'
      : canthalTiltDeg <= -1.8
        ? 'Negative'
        : 'Neutral';

  const eyeShape =
    eyeAspect >= 0.41
      ? 'Round Eyes'
      : eyeAspect <= 0.29
        ? 'Narrow / Hooded'
        : 'Almond Eyes';

  const eyeType =
    canthalTiltDeg >= 1.8 && browEyeRatio <= 0.42
      ? 'Hunter'
      : canthalTiltDeg <= -1.5 && eyeAspect >= 0.38
        ? 'Soft / Round'
        : browEyeRatio <= 0.34
          ? 'Deep-Set'
          : 'Classic Balanced';

  let faceShape = 'Oval';
  if (heightToCheek >= 1.44) {
    faceShape = 'Oblong';
  } else if (jawToCheek >= 0.87 && heightToCheek <= 1.32) {
    faceShape = 'Square';
  } else if (foreheadToCheek >= 0.91 && jawToCheek <= 0.78) {
    faceShape = 'Heart';
  } else if (cheekProminence >= 1.16 && foreheadToCheek < 0.88 && jawToCheek < 0.8) {
    faceShape = 'Diamond';
  } else if (heightToCheek <= 1.24 && jawToCheek < 0.86) {
    faceShape = 'Round';
  }

  const maxillaDevelopment =
    maxillaBalanceScore >= 82
      ? 'Well-Balanced'
      : maxillaBalanceScore >= 70
        ? 'Neutral'
        : 'Slightly Recessed';

  const noseShape =
    noseRatio <= 0.62
      ? 'Straight / Narrow'
      : noseRatio >= 0.84 || noseToCheek >= 0.28
        ? 'Broad / Button'
        : 'Classic / Aquiline';

  const scores: ScoreBreakdown = {
    overall,
    potential,
    jawline,
    cheekbones,
    skinQuality,
    sixthScore,
    symmetry,
  };

  const analysis: FaceAnalysisAttributes = {
    canthalTilt,
    canthalTiltDeg,
    eyeShape,
    eyeType,
    faceShape,
    maxillaDevelopment,
    noseShape,
  };

  const recommendations = buildRecommendations(scores, analysis, gender, lang);
  return { scores, analysis, recommendations };
}

function buildRecommendations(
  scores: ScoreBreakdown,
  analysis: FaceAnalysisAttributes,
  gender: GenderMode,
  lang: AppLang,
): RecommendationCard[] {
  const hairTips: Record<string, { id: string[]; en: string[] }> = {
    Oval: {
      id: [
        'Hampir semua potongan cocok — coba textured crop, curtain, atau medium flow.',
        'Jaga volume ringan di bagian atas agar proporsi wajah tetap seimbang.',
        'Rapikan bagian samping setiap 3–4 minggu.',
      ],
      en: [
        'Most cuts suit oval proportions — try a textured crop, curtains, or layered flow.',
        'Keep light natural volume on top without over-elongating the silhouette.',
        'Trim sides every 3–4 weeks to maintain clean framing.',
      ],
    },
    Heart: {
      id: [
        'Pilih potongan dengan volume lembut di sekitar rahang/dagu (layered atau textured fringe).',
        'Hindari potongan terlalu tinggi di puncak kepala agar dahi tidak terlihat makin lebar.',
        'Gunakan sea salt spray ringan untuk tekstur natural di area pelipis.',
      ],
      en: [
        'Add soft texture around the temples and jawline (textured fringe or medium layers).',
        'Avoid overly tall pompadours that accentuate forehead width.',
        'Use lightweight sea-salt spray for natural movement.',
      ],
    },
    Square: {
      id: [
        'Taper fade rapi di samping menonjolkan struktur rahang yang sudah tegas.',
        'Tambahkan sedikit tekstur atau tinggi di bagian atas (quiff lembut / side part).',
        'Hindari poni rata tebal yang memotong proporsi wajah.',
      ],
      en: [
        'Clean taper fades highlight your naturally defined jaw angles.',
        'Add subtle top height (textured quiff or soft side part) to elongate slightly.',
        'Avoid blunt heavy bangs that compress facial height.',
      ],
    },
    Round: {
      id: [
        'Tambahkan tinggi & sudut di atas kepala (textured quiff / high fade / layer panjang).',
        'Jaga sisi samping tetap ramping agar wajah terlihat lebih tirus.',
        'Belah rambut agak menyamping untuk menciptakan garis diagonal.',
      ],
      en: [
        'Create vertical height on top (textured quiff, mid-high fade, or long face-framing layers).',
        'Keep sides slim to visually lengthen facial proportions.',
        'Try an off-center part to introduce angular framing.',
      ],
    },
    Diamond: {
      id: [
        'Pilih gaya yang memberi sedikit lebar di dahi (fringe/curtain) untuk menyeimbangkan tulang pipi.',
        'Hindari sisi yang terlalu botak tinggi agar tulang pipi tidak terkesan tajam berlebihan.',
        'Gunakan matte clay ringan agar rambut jatuh natural.',
      ],
      en: [
        'Use textured fringe or curtain layers to add balanced width at the forehead.',
        'Avoid ultra-high skin fades that exaggerate cheekbone width.',
        'Style with lightweight matte clay for soft edges.',
      ],
    },
    Oblong: {
      id: [
        'Pilih potongan berponi ringan atau curtain untuk menyeimbangkan panjang wajah.',
        'Sisakan sedikit ketebalan di sisi samping agar wajah tampak lebih proporsional.',
        'Hindari gaya terlalu menjulang tinggi di bagian atas.',
      ],
      en: [
        'Try textured fringe or curtains to visually balance face length.',
        'Keep moderate side fullness rather than ultra-tight shaved sides.',
        'Avoid tall spikes or high-volume crowns.',
      ],
    },
  };

  const selectedHair = hairTips[analysis.faceShape] ?? hairTips.Oval;

  if (lang === 'en') {
    return [
      {
        id: 'hair-styling',
        category: 'hair',
        title: `${analysis.faceShape} face styling`,
        description: `Choosing the right haircut for a ${analysis.faceShape.toLowerCase()} face shape creates the biggest instant visual upgrade.`,
        steps: selectedHair.en,
        accentColor: '#facc15',
      },
      {
        id: 'skincare-routine',
        category: 'skin',
        title: scores.skinQuality < 78 ? 'Upgrade your skincare' : 'Maintain clear skin',
        description:
          scores.skinQuality < 78
            ? 'Improving skin texture and tone evenness is the fastest way to boost your overall score.'
            : 'Your skin tone looks fairly even — lock in a simple daily barrier & SPF routine.',
        steps: [
          'Gentle pH-balanced cleanser morning & night.',
          'Lightweight moisturizer + broad-spectrum SPF 30+ every morning.',
          'Stay hydrated (2L+ water) and sleep 7–8 hours to reduce puffiness.',
        ],
        accentColor: '#38bdf8',
      },
      {
        id: 'jaw-posture',
        category: 'jaw',
        title: gender === 'male' ? 'Define jawline & posture' : 'De-bloat & posture alignment',
        description:
          'Neck posture, low sodium retention, and resting tongue posture noticeably sharpen your lower-third profile.',
        steps: [
          'Chin-tuck neck posture check 3× daily (ears aligned over shoulders).',
          'Keep resting tongue gently on the palate with nasal breathing.',
          'Cut excess evening sodium & drink water on waking to reduce facial bloat.',
        ],
        accentColor: '#fb923c',
      },
      {
        id: 'eyebrow-grooming',
        category: 'grooming',
        title: 'Frame your eye area',
        description: `Clean eyebrow framing complements your ${analysis.eyeShape.toLowerCase()} and ${analysis.canthalTilt.toLowerCase()} tilt.`,
        steps: [
          'Clean stray hairs between the brows without over-thinning the natural arch.',
          'Brush brows upward and outward daily with a spoolie.',
          'Use cold compress for 2 minutes in the morning if under-eyes look tired.',
        ],
        accentColor: '#c084fc',
      },
    ];
  }

  return [
    {
      id: 'hair-styling',
      category: 'hair',
      title: `Styling wajah ${analysis.faceShape}`,
      description: `Potongan rambut yang pas untuk bentuk wajah ${analysis.faceShape} memberi perubahan visual tercepat.`,
      steps: selectedHair.id,
      accentColor: '#facc15',
    },
    {
      id: 'skincare-routine',
      category: 'skin',
      title: scores.skinQuality < 78 ? 'Perbaiki rutin skincare' : 'Jaga kualitas kulitmu',
      description:
        scores.skinQuality < 78
          ? 'Meratakan tekstur dan warna kulit adalah cara paling cepat menaikkan skor keseluruhan.'
          : 'Kualitas kulitmu cukup merata — kunci hasilnya dengan basic skincare dan sunscreen.',
      steps: [
        'Cuci muka dengan gentle cleanser pagi & malam (jangan over-wash).',
        'Pakai pelembap ringan + sunscreen minimal SPF 30 setiap pagi.',
        'Minum air 2L+/hari dan tidur 7–8 jam untuk kurangi wajah sembab.',
      ],
      accentColor: '#38bdf8',
    },
    {
      id: 'jaw-posture',
      category: 'jaw',
      title: gender === 'male' ? 'Pertajam rahang & postur' : 'Kurangi sembab & postur leher',
      description:
        'Postur leher tegak, hidrasi cukup, dan posisi lidah rileks bikin garis rahang lebih tegas.',
      steps: [
        'Latihan chin-tuck 2 menit (telinga sejajar bahu, hindari leher maju saat main HP).',
        'Biasakan bernapas lewat hidung dengan lidah rileks menempel langit-langit mulut.',
        'Kurangi garam/gula larut malam agar pipi tidak bengkak di pagi hari.',
      ],
      accentColor: '#fb923c',
    },
    {
      id: 'eyebrow-grooming',
      category: 'grooming',
      title: 'Rapikan area mata & alis',
      description: `Bingkai alis yang rapi menonjolkan karakter ${analysis.eyeShape} (${analysis.canthalTilt} tilt) kamu.`,
      steps: [
        'Bersihkan bulu halus di tengah alis (unibrow) tanpa menipiskan bentuk alaminya.',
        'Sisir alis ke arah luar-atas setiap pagi agar tampak rapi dan terstruktur.',
        'Kompres dingin 2 menit di pagi hari untuk mengurangi kantung mata.',
      ],
      accentColor: '#c084fc',
    },
  ];
}
