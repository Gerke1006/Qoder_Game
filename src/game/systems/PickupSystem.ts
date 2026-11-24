import { PICKUP_CONFIG, PICKUP_WEIGHTS } from '../data/PickupConfig';
import { addShield, getRunState, healPlayer, setHaste } from '../state/GameState';
import type { PickupKind } from '../types';

/** 每次有效击杀只调用一次；先抽总概率，再按 45/30/25 抽一个种类。 */
export function rollPickup(random: () => number = Math.random): PickupKind | null {
  if (!(random() < PICKUP_CONFIG.chance)) return null;
  const total = PICKUP_WEIGHTS.heal + PICKUP_WEIGHTS.haste + PICKUP_WEIGHTS.shield;
  const roll = random() * total;
  if (roll < PICKUP_WEIGHTS.heal) return 'heal';
  if (roll < PICKUP_WEIGHTS.heal + PICKUP_WEIGHTS.haste) return 'haste';
  return 'shield';
}

/** false 表示未应用，地上道具应保留；不能用同帧回血覆盖玩家死亡。 */
export function applyPickup(kind: PickupKind): boolean {
  const state = getRunState();
  if (state.playerHp <= 0) return false;
  switch (kind) {
    case 'heal':
      if (state.playerHp >= state.playerMaxHp) return false;
      healPlayer(PICKUP_CONFIG.heal);
      return true;
    case 'shield':
      if (state.shield >= state.shieldCap) return false;
      addShield(PICKUP_CONFIG.shield);
      return true;
    case 'haste':
      setHaste(PICKUP_CONFIG.hasteMs);
      return true;
  }
}
