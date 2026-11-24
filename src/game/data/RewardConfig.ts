import { UiKeys, type RewardOption, type UiKey, type UpgradeEffect } from '../types';

export const REWARD_CONFIGS: RewardOption[] = [
  { id: 'hearty-meal', title: '旅人干粮', description: '生命上限 +25，并恢复 25 点生命。', rarity: 'common', effect: { kind: 'health', value: 25 } },
  { id: 'trail-armor', title: '轻装护甲', description: '防御 +1，每次受伤最低 1 点。', rarity: 'common', effect: { kind: 'defense', value: 1 } },
  { id: 'sharpened-tips', title: '硬化箭尖', description: '所有攻击伤害 +6。', rarity: 'common', effect: { kind: 'damage', value: 6 } },
  { id: 'quick-draw', title: '速射护腕', description: '永久射速 +0.6 发/秒。', rarity: 'common', effect: { kind: 'fireRate', value: 0.6 } },
  { id: 'oak-heart', title: '橡木之心', description: '生命上限 +50，并恢复 50 点生命。', rarity: 'rare', effect: { kind: 'health', value: 50 } },
  { id: 'war-horn', title: '战争号角', description: '所有攻击伤害 +14。', rarity: 'rare', effect: { kind: 'damage', value: 14 } },
  { id: 'wind-feather', title: '风之羽', description: '永久射速 +1.2 发/秒。', rarity: 'rare', effect: { kind: 'fireRate', value: 1.2 } },
  { id: 'vitality', title: '生命源泉', description: '生命上限 +70，并恢复 70 点生命。', rarity: 'epic', effect: { kind: 'health', value: 70 } },
  { id: 'sun-blessing', title: '烈日祝福', description: '所有攻击伤害 +22。', rarity: 'epic', effect: { kind: 'damage', value: 22 } },
  { id: 'bark-guard', title: '树皮护甲', description: '防御 +2，每次受伤最低 1 点。', rarity: 'rare', effect: { kind: 'defense', value: 2 } },
  { id: 'iron-bark', title: '铁木壁垒', description: '防御 +3，每次受伤最低 1 点。', rarity: 'epic', effect: { kind: 'defense', value: 3 } }
];
export const REWARD_OFFER_COUNT = 3;
export function rewardIcon(effect: UpgradeEffect): UiKey {
  return { health: UiKeys.IconHeart, defense: UiKeys.IconDefense, damage: UiKeys.IconDamage, fireRate: UiKeys.IconSpeed }[effect.kind];
}
export function rarityFrame(rarity: RewardOption['rarity']): UiKey {
  return { common: UiKeys.FrameCommon, rare: UiKeys.FrameRare, epic: UiKeys.FrameEpic }[rarity];
}
export const RARITY_LABEL: Record<RewardOption['rarity'], string> = { common: '普通', rare: '稀有', epic: '史诗' };
