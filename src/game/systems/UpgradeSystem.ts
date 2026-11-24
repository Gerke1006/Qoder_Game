import type { RewardOption } from '../types';
import { addAttackDamageBonus, addPlayerDefense, addFireRateBonus, addMaxHealth, getRunState, recordReward } from '../state/GameState';

export function applyReward(reward: RewardOption): boolean {
  if (getRunState().takenRewardIds.includes(reward.id)) return false;
  switch (reward.effect.kind) {
    case 'health': addMaxHealth(reward.effect.value); break;
    case 'damage': addAttackDamageBonus(reward.effect.value); break;
    case 'fireRate': addFireRateBonus(reward.effect.value); break;
    case 'defense': addPlayerDefense(reward.effect.value); break;
  }
  recordReward(reward.id);
  return true;
}
