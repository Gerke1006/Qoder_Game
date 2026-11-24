import * as Phaser from 'phaser';
import { PICKUP_CONFIG } from '../data/PickupConfig';
import { applyPickup } from '../systems/PickupSystem';
import { UiKeys, type PickupKind, type UiKey, type Vec2 } from '../types';
import { Palette, creamStyle, prefersReducedMotion } from '../ui/Theme';

const VISUALS: Record<PickupKind, { icon: UiKey; label: string; color: string }> = {
  heal: { icon: UiKeys.IconHeart, label: '回血', color: Palette.danger },
  haste: { icon: UiKeys.IconSpeed, label: '急速', color: Palette.gold },
  shield: { icon: UiKeys.IconDefense, label: '护盾', color: Palette.info }
};

/** 容器坐标始终是拾取判定点；仅子图标随模拟时间轻微漂浮。 */
export class Pickup extends Phaser.GameObjects.Container {
  remainingMs: number = PICKUP_CONFIG.lifetimeMs;
  private readonly icon: Phaser.GameObjects.Image;
  private readonly label: Phaser.GameObjects.Text;
  private disposed = false;

  constructor(scene: Phaser.Scene, x: number, y: number, readonly kind: PickupKind) {
    const visual = VISUALS[kind];
    if (!scene.textures.exists(visual.icon)) throw new Error(`拾取图标未加载：${visual.icon}`);
    super(scene, x, y);
    const color = Number.parseInt(visual.color.slice(1), 16);
    const backing = scene.add.graphics();
    backing.fillStyle(0x111b20, 0.94).fillCircle(0, 0, 20);
    backing.fillStyle(color, 0.2).fillCircle(0, 0, 18);
    backing.lineStyle(2, color, 1).strokeCircle(0, 0, 20);
    this.icon = scene.add.image(0, -1, visual.icon);
    this.icon.setScale(Math.min(27 / this.icon.width, 27 / this.icon.height));
    this.label = scene.add.text(0, 27, visual.label, creamStyle(11, true)).setOrigin(0.5);
    this.add([backing, this.icon, this.label]);
    this.setDepth(18).setName(`pickup-${kind}`);
    scene.add.existing(this);
  }

  /** 只有战斗模拟调用时才计时，暂停/奖励不会被 Tween 或定时回调偷跑。 */
  step(delta: number): void {
    if (this.disposed || !this.active || !Number.isFinite(delta) || delta < 0) return;
    this.remainingMs = Math.max(0, this.remainingMs - delta);
    if (this.remainingMs <= 0) {
      this.destroy();
      return;
    }
    const elapsed = PICKUP_CONFIG.lifetimeMs - this.remainingMs;
    this.icon.y = -1 + (prefersReducedMotion() ? 0 : Math.sin(elapsed * 0.004) * 3);
    const name = VISUALS[this.kind].label;
    // 即将过期用静态秒数，不用闪烁；三种道具也不仅靠颜色区分。
    this.label.setText(this.remainingMs <= 3000 ? `${name} ${Math.ceil(this.remainingMs / 1000)}s` : name);
  }

  tryCollect(player: Vec2): boolean {
    if (this.disposed || !this.active || this.remainingMs <= 0) return false;
    if ((player.x - this.x) ** 2 + (player.y - this.y) ** 2 > PICKUP_CONFIG.radius ** 2) return false;
    if (!Number.isFinite(player.x) || !Number.isFinite(player.y) || !applyPickup(this.kind)) return false;
    this.destroy();
    return true;
  }

  override destroy(fromScene?: boolean): void {
    if (this.disposed) return;
    this.disposed = true;
    this.remainingMs = 0;
    this.setActive(false);
    super.destroy(fromScene);
  }
}
