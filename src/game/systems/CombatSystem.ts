import type { Damageable, Vec2 } from '../types';
import { damagePlayer, getRunState, setInvulnerability } from '../state/GameState';
import { PLAYER_CONFIG } from '../data/PlayerConfig';

export const CRIT_CHANCE = 0.15;
export const CRIT_MULTIPLIER = 2;
export interface DamageRoll { amount: number; crit: boolean }
export function resolveDamage(value: number): number { return Math.max(1, Math.round(value + getRunState().attackDamageBonus)); }
export function rollDamage(value: number, random = Math.random): DamageRoll {
  const crit = random() < CRIT_CHANCE;
  return { amount: resolveDamage(value) * (crit ? CRIT_MULTIPLIER : 1), crit };
}
export function applyDamage(target: Damageable, value: number): DamageRoll {
  if (!target.alive) return { amount: 0, crit: false };
  const roll = rollDamage(value);
  target.takeDamage(roll.amount);
  return roll;
}
export function hurtPlayer(value: number): { amount: number; absorbed: number; hpDamage: number } | null {
  const s = getRunState();
  if (s.playerHp <= 0 || s.invulnerableMs > 0) return null;
  const amount = Math.max(1, Math.round(value - s.playerDefense));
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
