import type { Damageable, Vec2 } from '../types';
import { damagePlayer, getRunState, setInvulnerability } from '../state/GameState';
import { PLAYER_CONFIG } from '../data/PlayerConfig';

export const CRIT_CHANCE = 0.15;
export const CRIT_MULTIPLIER = 2;
export interface DamageRoll { amount: number; crit: boolean }
/** 角色普攻倍率在发射时确定，技能弹体默认 1。 */
export function resolveDamage(value: number, multiplier = 1): number { return Math.max(1, Math.round((value + getRunState().attackDamageBonus) * multiplier)); }
export function rollDamage(value: number, multiplier = 1, random = Math.random): DamageRoll {
  const crit = random() < CRIT_CHANCE;
  return { amount: resolveDamage(value, multiplier) * (crit ? CRIT_MULTIPLIER : 1), crit };
}
export function applyDamage(target: Damageable, value: number, multiplier = 1): DamageRoll {
  if (!target.alive) return { amount: 0, crit: false };
  const roll = rollDamage(value, multiplier);
  target.takeDamage(roll.amount);
  return roll;
}
/** damageReduction 来自出战角色特性（奶蛋减伤 10%），先扣防御再按比例减免。 */
export function hurtPlayer(value: number, damageReduction = 0): { amount: number; absorbed: number; hpDamage: number } | null {
  const s = getRunState();
  if (s.playerHp <= 0 || s.invulnerableMs > 0) return null;
  const amount = Math.max(1, Math.round((value - s.playerDefense) * (1 - damageReduction)));
  const result = damagePlayer(amount);
  setInvulnerability(PLAYER_CONFIG.invulnerabilityMs);
  return { amount, ...result };
}
export function nearestTarget<T extends Vec2 & { alive: boolean; targetable?: boolean }>(origin: Vec2, targets: readonly T[], range: number): T | null {
  let best: T | null = null;
  let distance = range * range;
  for (const target of targets) {
    if (!target.alive || target.targetable === false) continue;
    const d = (target.x - origin.x) ** 2 + (target.y - origin.y) ** 2;
    if (d <= distance) { best = target; distance = d; }
  }
  return best;
}
export function movementVector(x: number, y: number): Vec2 {
  const length = Math.hypot(x, y);
  return length > 1 ? { x: x / length, y: y / length } : { x, y };
}
