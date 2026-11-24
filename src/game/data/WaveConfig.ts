import type { WaveDefinition } from '../types';

export const WAVE_CONFIGS: readonly WaveDefinition[] = [
  { index: 0, label: '第 1 回合', durationMs: 45000, weights: { grunt: 1, runner: 0 }, spawnIntervalMs: 1900, maxAlive: 12, breakMs: 3000 },
  { index: 1, label: '第 2 回合', durationMs: 50000, weights: { grunt: 4, runner: 1 }, spawnIntervalMs: 1600, maxAlive: 15, breakMs: 3000 },
  { index: 2, label: '第 3 回合', durationMs: 55000, weights: { grunt: 3, runner: 2 }, spawnIntervalMs: 1300, maxAlive: 18, breakMs: 3000 },
  { index: 3, label: '第 4 回合', durationMs: 60000, weights: { grunt: 1, runner: 1 }, spawnIntervalMs: 1100, maxAlive: 22, breakMs: 3000 },
  { index: 4, label: '最终回合', durationMs: 60000, weights: { grunt: 2, runner: 3 }, spawnIntervalMs: 950, maxAlive: 24, breakMs: 0 }
];
export const TOTAL_WAVES = WAVE_CONFIGS.length;
