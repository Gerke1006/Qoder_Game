import type { PickupKind } from '../types';

export const PICKUP_CONFIG = {
  chance: 0.25,
  heal: 25,
  shield: 30,
  hasteMs: 8000,
  lifetimeMs: 15000,
  radius: 28,
  maxAlive: 32
} as const;

/** 掉落成功后的条件权重，不是三次独立掉落。 */
export const PICKUP_WEIGHTS: Record<PickupKind, number> = { heal: 45, haste: 30, shield: 25 };
