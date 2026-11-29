import { AssetKeys, type AssetKey } from '../types';

export type CharacterId = 'lulu' | 'naidan';

export interface CharacterConfig {
  id: CharacterId;
  name: string;
  portrait: AssetKey;
  front: AssetKey;
  side: AssetKey;
  back: AssetKey;
  arm: AssetKey;
  attack: 'orange' | 'bow';
  projectile: AssetKey;
  attackLabel: string;
  skillName: string;
  basicDamageMultiplier: readonly [number, number];
  damageReduction: number;
  traitDescription: string;
}

export const CHARACTERS: CharacterConfig[] = [
  {
    id: 'lulu',
    name: '水豚噜噜',
    portrait: AssetKeys.Player,
    front: AssetKeys.PlayerBody,
    side: AssetKeys.PlayerBodySide,
    back: AssetKeys.PlayerBodyBack,
    arm: AssetKeys.PlayerArm,
    attack: 'orange',
    projectile: AssetKeys.Projectile,
    attackLabel: '丢橘子',
    skillName: '橘子雨',
    basicDamageMultiplier: [1.5, 2],
    damageReduction: 0,
    traitDescription: '橘子普攻造成 1.5～2 倍伤害'
  },
  {
    id: 'naidan',
    name: '奶蛋',
    portrait: AssetKeys.Naidan,
    front: AssetKeys.NaidanBody,
    side: AssetKeys.NaidanBodySide,
    back: AssetKeys.NaidanBodyBack,
    arm: AssetKeys.NaidanArm,
    attack: 'bow',
    projectile: AssetKeys.Arrow,
    attackLabel: '射箭',
    skillName: '箭雨',
    basicDamageMultiplier: [1, 1],
    damageReduction: 0.1,
    traitDescription: '受到的伤害减少 10%'
  }
];

export function getCharacter(id: CharacterId): CharacterConfig {
  return CHARACTERS.find(character => character.id === id) ?? CHARACTERS[0];
}
