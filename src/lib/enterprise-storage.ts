'use client';

/**
 * Helper penyimpanan lokal per store_id sebagai fallback aman saat migrasi 019 belum
 * dijalankan di Supabase, sekaligus sinkronisasi lintas modul (PR -> PO -> GRN -> AP).
 */

export function readStoreCollection<T>(storeId: string, key: string, fallback: T[] = []): T[] {
  if (typeof window === 'undefined' || !storeId) return fallback;
  try {
    const raw = window.localStorage.getItem(`poshcash:v1:${storeId}:${key}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export function writeStoreCollection<T>(storeId: string, key: string, data: T[]): void {
  if (typeof window === 'undefined' || !storeId) return;
  try {
    window.localStorage.setItem(`poshcash:v1:${storeId}:${key}`, JSON.stringify(data));
  } catch {
    // Abaikan jika quota storage penuh atau dibatasi browser
  }
}

export function generateDocNumber(prefix: string, dateIso: string): string {
  const cleanDate = dateIso.replace(/-/g, '').slice(0, 8);
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${cleanDate}-${rand}`;
}

export function diffDaysFromToday(targetDateIso: string): number {
  if (!targetDateIso) return 0;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const parts = targetDateIso.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return 0;
  const targetUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  return Math.round((todayUtc - targetUtc) / (24 * 60 * 60 * 1000));
}

export function addDaysIso(baseDateIso: string, days: number): string {
  const parts = baseDateIso.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return baseDateIso;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
