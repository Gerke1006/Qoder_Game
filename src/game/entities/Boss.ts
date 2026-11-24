import * as Phaser from 'phaser';
import { AssetKeys, type EnemyStats } from '../types';
import { BOSS_CONFIG } from '../data/EnemyConfig';
import { Enemy } from './Enemy';

export class Boss extends Enemy {
  /** 主线程选择安全出生点并检查存活上限，只有实际生成成功才返回 true。 */
  onSummon: (() => boolean) | null = null;
  private summonClock = 0;
  private summonsSucceeded = 0;

  constructor(scene: Phaser.Scene, stats: EnemyStats, x: number, y: number, speedMult = 1) {
    super(scene, stats, x, y, AssetKeys.Boss, speedMult);
    this.setDepth(22);
  }

  override step(deltaMs: number, timeMs: number, player: { x: number; y: number }, environmentSpeed = 1, frozen = false): number {
    const wasSpawning = this.spawnRemainingMs > 0;
    const damage = super.step(deltaMs, timeMs, player, environmentSpeed, frozen);
    if (!this.alive || !this.active || damage > 0) return damage;
    if (wasSpawning || frozen || this.summonsSucceeded >= BOSS_CONFIG.summonBudget) return damage;

    this.summonClock += Math.max(0, deltaMs);
    if (this.summonClock >= BOSS_CONFIG.summonIntervalMs) {
      // 长帧也不集中补发多批召唤，避免暂停/卡顿后瞬间围住玩家。
      this.summonClock %= BOSS_CONFIG.summonIntervalMs;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!this.alive || !this.active || !this.onSummon || this.summonsSucceeded >= BOSS_CONFIG.summonBudget) break;
        if (this.onSummon()) this.summonsSucceeded++;
      }
    }
    return damage;
  }
}
