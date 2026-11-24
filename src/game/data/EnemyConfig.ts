import type { EnemyStats, EnemyType } from '../types';

export const ENEMY_CONFIGS: Record<EnemyType, EnemyStats> = {
  grunt: { type: 'grunt', name: '史莱姆', maxHp: 30, speed: 62, damage: 9, goldReward: 3, size: 34, attackRange: 35, windupMs: 400, attackIntervalMs: 1100 },
  runner: { type: 'runner', name: '疾行史莱姆', maxHp: 22, speed: 110, damage: 7, goldReward: 4, size: 28, attackRange: 31, windupMs: 320, attackIntervalMs: 900 },
  boss: { type: 'boss', name: '史莱姆王', maxHp: 780, speed: 57, damage: 24, goldReward: 60, size: 76, attackRange: 90, windupMs: 900, attackIntervalMs: 2300 }
};

export const BOSS_CONFIG = { summonIntervalMs: 6500, maxSummonsAlive: 6, summonBudget: 12, introMs: 1800 } as const;

export function getEnemyStats(type: EnemyType): EnemyStats { return ENEMY_CONFIGS[type]; }
