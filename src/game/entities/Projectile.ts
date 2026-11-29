import * as Phaser from 'phaser';
import { AssetKeys, DESIGN_SIZE, type AssetKey } from '../types';
import { segmentCircleFraction } from '../utils/Geometry';

// 弹体只计算飞行与轨迹相交，目标选择、伤害和回收由场景结算。
export class Projectile extends Phaser.GameObjects.Image {
  velocity = new Phaser.Math.Vector2(0, 0);
  /** 命中时造成的基础伤害，最终伤害由 CombatSystem 叠加本局加成、角色倍率与暴击。 */
  damage = 10;
  /** 发射时确定的普攻特性倍率，技能弹体默认为 1。 */
  damageMultiplier = 1;
  /** 轻微追踪：让连射能咬住移动目标；目标死亡后弹道保持直线。 */
  target: { x: number; y: number; alive: boolean; targetable?: boolean } | null = null;
  previousX: number;
  previousY: number;
  private turnRate = 0;
  private readonly spinning: boolean;

  constructor(scene: Phaser.Scene, x: number, y: number, damage: number, texture: AssetKey = AssetKeys.Projectile) {
    super(scene, x, y, texture);
    this.spinning = texture === AssetKeys.Projectile;
    this.previousX = x;
    this.previousY = y;
    this.damage = damage;
    scene.add.existing(this);
    this.setDepth(26);
    this.setDisplaySize(this.spinning ? 16 : 36, this.spinning ? 16 : 9);
  }

  launch(angle: number, speed: number, turnRate = 0): void {
    this.previousX = this.x;
    this.previousY = this.y;
    this.velocity.set(Math.cos(angle) * speed, Math.sin(angle) * speed);
    this.turnRate = Math.max(0, turnRate);
    this.setRotation(this.spinning ? 0 : angle);
  }

  step(deltaMs: number): void {
    this.previousX = this.x;
    this.previousY = this.y;
    deltaMs = Math.max(0, deltaMs);
    if (this.target && this.target.alive && this.target.targetable !== false && this.turnRate > 0) {
      const desired = Phaser.Math.Angle.Between(this.x, this.y, this.target.x, this.target.y);
      const current = this.velocity.angle();
      const delta = Phaser.Math.Angle.Wrap(desired - current);
      const maxTurn = (this.turnRate * deltaMs) / 1000;
      const next = current + Phaser.Math.Clamp(delta, -maxTurn, maxTurn);
      const speed = this.velocity.length();
      this.velocity.set(Math.cos(next) * speed, Math.sin(next) * speed);
    }
    this.x += (this.velocity.x * deltaMs) / 1000;
    this.y += (this.velocity.y * deltaMs) / 1000;
    this.rotation = this.spinning ? this.rotation + deltaMs * 0.012 : this.velocity.angle();
  }

  /**
   * 相对运动扫圆：目标的 previous 必须来自同一步的 Enemy.step（静止分支也会刷新）。
   * 普通坐标对象视为静止目标。场景先移动敌人和旧弹，再发射新弹；新弹下步才扫掠。
   * 返回首次接触比例，场景在所有 targetable 敌人中选最小值后再处理越界回收。
   */
  hitFraction(target: { x: number; y: number; previousX?: number; previousY?: number }, radius: number): number | null {
    return segmentCircleFraction(
      { x: this.previousX - (target.previousX ?? target.x), y: this.previousY - (target.previousY ?? target.y) },
      { x: this.x - target.x, y: this.y - target.y },
      { x: 0, y: 0 },
      radius
    );
  }

  // 场景必须先结算沿途命中，再回收已越界的弹体。
  get outOfBounds(): boolean {
    return this.x < -40 || this.x > DESIGN_SIZE.width + 40 || this.y < -40 || this.y > DESIGN_SIZE.height + 40;
  }
}
