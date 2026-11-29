export const PLAYER_CONFIG = {
  x: 480,
  y: 282,
  radius: 16,
  moveSpeed: 185,
  baseDamage: 16,
  fireRate: 3,
  projectileSpeed: 740,
  attackRange: 360,
  homingTurnRate: 4,
  skillArrows: 14,
  skillDamage: 18,
  skillCooldownMs: 8000,
  invulnerabilityMs: 600,
  shieldCap: 60
} as const;

/** 可玩区域必须与 HUD.ts 绘制的上下信息带错开：带上沿 94、带下沿 486。 */
export const ARENA = { left: 28, right: 932, top: 96, bottom: 486 } as const;
