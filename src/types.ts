export type GenderMode = 'male' | 'female';
export type GenderSource = 'geometry' | 'ai' | 'manual';
export type AppLang = 'id' | 'en';

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface SkinSampleMetrics {
  /** Raw 0..100 evenness score from cheek + forehead patches */
  skinScore: number;
  /** Average lighting brightness 0..255 */
  brightness: number;
}

export interface ScoreBreakdown {
  overall: number;
  potential: number;
  jawline: number;
  cheekbones: number;
  skinQuality: number;
  /** Masculinity (male) or Harmony (female) */
  sixthScore: number;
  symmetry: number;
}

export interface FaceAnalysisAttributes {
  canthalTilt: string;
  canthalTiltDeg: number;
  eyeShape: string;
  eyeType: string;
  faceShape: string;
  maxillaDevelopment: string;
  noseShape: string;
}

export type RecommendationCategory = 'hair' | 'skin' | 'jaw' | 'grooming';

export interface RecommendationCard {
  id: string;
  category: RecommendationCategory;
  title: string;
  description: string;
  steps: string[];
  accentColor: string;
}

export interface AiVisualScores {
  overall: number;
  potential: number;
  jawline: number;
  cheekbones: number;
  skinQuality: number;
  sixthScore: number;
}

export interface AiCoachResponse {
  detectedGender: GenderMode;
  visualScores?: AiVisualScores;
  headline: string;
  summary: string;
  strengths: string[];
  focusAreas: string[];
  recommendations?: Array<{
    category: RecommendationCategory;
    title: string;
    description: string;
    steps: string[];
  }>;
}

export interface ScanOverlayData {
  jawContour: Array<[number, number]>;
  eyeAxes: Array<[[number, number], [number, number]]>;
  cheekLine: [[number, number], [number, number]];
  midline: [[number, number], [number, number]];
}

export interface LiveFaceTelemetry {
  detected: boolean;
  overlay?: ScanOverlayData;
  gender?: GenderMode;
  rollDeg?: number;
  faceWidthRatio?: number;
  centered?: boolean;
  ready?: boolean;
}

export interface ScanResult {
  id: string;
  createdAt: string;
  gender: GenderMode;
  genderSource: GenderSource;
  imageDataUrl: string;
  scores: ScoreBreakdown;
  analysis: FaceAnalysisAttributes;
  recommendations: RecommendationCard[];
  overlay: ScanOverlayData;
  lightingWarning?: string;
  aiCoach?: AiCoachResponse;
}

export interface LocalScanArtifacts {
  result: ScanResult;
  rawLandmarks: Point3D[];
  skin: SkinSampleMetrics;
}
