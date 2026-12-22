import type { AppLang, GenderMode, ScanResult } from '../types';

const HISTORY_KEY = 'glowmax_scan_history_v1';
const CHECKLIST_KEY = 'glowmax_routine_checks_v1';
const SETTINGS_KEY = 'glowmax_settings_v1';

export interface StoredSettings {
  lang: AppLang;
  gender: GenderMode;
  customApiKey: string;
  preferredModel: string;
}

const DEFAULT_SETTINGS: StoredSettings = {
  lang: 'id',
  gender: 'male',
  customApiKey: '',
  preferredModel: 'google/gemma-4-26b-a4b-it:free',
};

export function loadSettings(): StoredSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: StoredSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota errors
  }
}

export function loadScanHistory(): ScanResult[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveScanToHistory(scan: ScanResult): ScanResult[] {
  const existing = loadScanHistory().filter((s) => s.id !== scan.id);
  // Keep latest 8 scans to stay comfortably within localStorage 5MB budget
  const next = [scan, ...existing].slice(0, 8);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // If storage is full, keep fewer items
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next.slice(0, 3)));
    } catch {
      // Ignore
    }
  }
  return next;
}

export function deleteScanFromHistory(id: string): ScanResult[] {
  const next = loadScanHistory().filter((s) => s.id !== id);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}

export function loadRoutineChecks(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(CHECKLIST_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveRoutineChecks(checks: Record<string, boolean>): void {
  try {
    localStorage.setItem(CHECKLIST_KEY, JSON.stringify(checks));
  } catch {
    // Ignore
  }
}
