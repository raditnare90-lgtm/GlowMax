import type { AppLang, ScanResult } from '../types';

const HISTORY_KEY = 'glowmax_scan_history_v1';
const CHECKLIST_KEY = 'glowmax_routine_checks_v1';
const LANG_KEY = 'glowmax_lang_v1';

export function loadLang(): AppLang {
  try {
    return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'id';
  } catch {
    return 'id';
  }
}

export function saveLang(lang: AppLang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // Ignore storage quota issues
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
  const next = [scan, ...existing].slice(0, 8);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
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
