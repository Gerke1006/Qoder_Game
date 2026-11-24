import type { Difficulty } from '../types';

export interface DifficultyProfile {
  label: string;
  description: string;
  enemyHpMult: number;
  enemySpeedMult: number;
  playerHp: number;
}

export const DIFFICULTY_CONFIGS: Record<Difficulty, DifficultyProfile> = {
  easy: { label: '轻松', description: '敌人更脆更慢 · 初始生命 130\n适合初次探索三种地貌', enemyHpMult: 0.75, enemySpeedMult: 0.85, playerHp: 130 },
  normal: { label: '标准', description: '均衡的生存挑战 · 初始生命 100\n走位、补给与强化缺一不可', enemyHpMult: 1, enemySpeedMult: 1, playerHp: 100 },
  hard: { label: '困难', description: '敌人更强更快 · 初始生命 80\n为熟悉环境的冒险者准备', enemyHpMult: 1.35, enemySpeedMult: 1.15, playerHp: 80 }
};
export const DIFFICULTY_ORDER: Difficulty[] = ['easy', 'normal', 'hard'];
