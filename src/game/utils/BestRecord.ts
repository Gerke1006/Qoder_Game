import type { Difficulty, MapId, RunSummary } from '../types';

/** Survival records are versioned separately; legacy defense records are never read or removed. */
const STORAGE_KEY = 'qoder-survival-best-v1';

export interface BestRecord {
  mapId: MapId;
  difficulty: Difficulty;
  kills: number;
  elapsedMs: number;
  wins: number;
}

export function loadBest(): BestRecord | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BestRecord> | null;
    if (!parsed || !['forest', 'volcano', 'polar'].includes(parsed.mapId ?? '') ||
      !['easy', 'normal', 'hard'].includes(parsed.difficulty ?? '') ||
      typeof parsed.kills !== 'number' || !Number.isFinite(parsed.kills) || parsed.kills < 0 ||
      typeof parsed.elapsedMs !== 'number' || !Number.isFinite(parsed.elapsedMs) || parsed.elapsedMs < 0 ||
      typeof parsed.wins !== 'number' || !Number.isInteger(parsed.wins) || parsed.wins < 1) return null;
    return {
      mapId: parsed.mapId as MapId,
      difficulty: parsed.difficulty as Difficulty,
      kills: parsed.kills,
      elapsedMs: parsed.elapsedMs,
      wins: parsed.wins
    };
  } catch { return null; }
}

/** Rank won runs by kills, then shortest combat time; metadata comes only from the snapshot. */
export function submitWin(summary: RunSummary): boolean {
  if (!summary.win) return false;
  const prev = loadBest();
  const better = !prev || summary.kills > prev.kills ||
    (summary.kills === prev.kills && summary.elapsedMs < prev.elapsedMs);
  const next: BestRecord = {
    mapId: better ? summary.mapId : prev!.mapId,
    difficulty: better ? summary.difficulty : prev!.difficulty,
    kills: better ? summary.kills : prev!.kills,
    elapsedMs: better ? summary.elapsedMs : prev!.elapsedMs,
    wins: (prev?.wins ?? 0) + 1
  };
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* Storage may be unavailable. */ }
  return better;
}

export function formatTime(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  return `${Math.floor(total / 60).toString().padStart(2, '0')}:${(total % 60).toString().padStart(2, '0')}`;
}
