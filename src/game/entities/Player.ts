import * as Phaser from 'phaser';
import { AssetKeys, type ColdStatus } from '../types';
import { ARENA, PLAYER_CONFIG } from '../data/PlayerConfig';
import { createColdStatus } from '../systems/EnvironmentSystem';
import { prefersReducedMotion } from '../ui/Theme';

/** 移动、瞄准与外观；生命、护盾消耗和无敌时间只由局内 state 管理。 */
export class Player extends Phaser.GameObjects.Container {
  readonly cold: ColdStatus = createColdStatus();
  private sprite: Phaser.GameObjects.Image;
  private shieldRing: Phaser.GameObjects.Graphics;
  private frozen = false;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y);
    this.shieldRing = scene.add.graphics();
    this.sprite = scene.add.image(0, 0, AssetKeys.Player);
    this.add([this.shieldRing, this.sprite]);
    scene.add.existing(this);
    this.setDepth(24);
  }

  stepMovement(dx: number, dy: number, deltaMs: number, speedMult: number, frozen: boolean, timeMs: number): void {
    this.frozen = frozen;
    const length = Math.hypot(dx, dy);
    if (!frozen && length > 0) {
      const distance = PLAYER_CONFIG.moveSpeed * Math.max(0, speedMult) * Math.max(0, deltaMs) / 1000;
      this.x += dx / length * distance;
      this.y += dy / length * distance;
    }
    const radius = PLAYER_CONFIG.radius;
    this.x = Phaser.Math.Clamp(this.x, ARENA.left + radius, ARENA.right - radius);
    this.y = Phaser.Math.Clamp(this.y, ARENA.top + radius, ARENA.bottom - radius);
    this.idle(timeMs);
  }

  aimAt(x: number, y: number): void {
    const angle = Phaser.Math.Angle.Between(this.x, this.y, x, y);
    const facingLeft = x < this.x;
    this.sprite.setFlipX(facingLeft);
    const localAngle = facingLeft ? Phaser.Math.Angle.Wrap(angle - Math.PI) : angle;
    this.sprite.setRotation(Phaser.Math.Clamp(localAngle, -0.7, 0.7) * 0.55);
  }

  recoil(): void {
    this.scene.tweens.killTweensOf(this.sprite);
    this.sprite.x = 0;
    if (this.frozen || prefersReducedMotion()) return;
    this.scene.tweens.add({
      targets: this.sprite,
      x: this.sprite.flipX ? 5 : -5,
      duration: 60,
      yoyo: true,
      ease: 'Quad.easeOut'
    });
  }

  /** 兼容单独调用 idle；呼吸摆动只能作用于子图像，不能覆盖移动后的世界坐标。 */
  idle(timeMs: number): void {
    const still = this.frozen || prefersReducedMotion();
    this.sprite.y = still ? 0 : Math.sin(timeMs * 0.0022) * 2.5;
    if (still) {
      this.scene.tweens.killTweensOf(this.sprite);
      this.sprite.x = 0;
    }
  }

  updateAppearance(timeMs: number, shield: number, invulnerable: boolean, frozen: boolean): void {
    this.frozen = frozen;
    this.idle(timeMs);
    if (frozen) this.sprite.setTint(0x9ee7ff);
    else if (invulnerable) this.sprite.setTint(0xffdf91);
    else this.sprite.clearTint();

    // 无敌使用稳定色彩和轮廓，不通过明灭表示；低动态下护盾也不脉动。
    this.shieldRing.clear();
    if (shield > 0) {
      const ratio = Phaser.Math.Clamp(shield / PLAYER_CONFIG.shieldCap, 0, 1);
      const pulse = prefersReducedMotion() || frozen ? 0 : Math.sin(timeMs * 0.003) * 0.06;
      this.shieldRing.fillStyle(0x79d7f2, 0.06 + ratio * 0.08);
      this.shieldRing.fillCircle(0, 0, PLAYER_CONFIG.radius + 7);
      this.shieldRing.lineStyle(2, 0x9ee7ff, 0.5 + ratio * 0.35 + pulse);
      this.shieldRing.strokeCircle(0, 0, PLAYER_CONFIG.radius + 7);
    }
    if (invulnerable) {
      this.shieldRing.lineStyle(2, 0xffdf91, 0.8);
      this.shieldRing.strokeCircle(0, 0, PLAYER_CONFIG.radius + 3);
    }
  }

  override destroy(fromScene?: boolean): void {
    if (!this.scene) return;
    this.scene.tweens.killTweensOf(this.sprite);
    super.destroy(fromScene);
  }
}
