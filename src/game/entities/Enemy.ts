import * as Phaser from 'phaser';
import { AssetKeys, type ColdStatus, type Damageable, type EnemyStats } from '../types';
import { createColdStatus } from '../systems/EnvironmentSystem';
import { prefersReducedMotion } from '../ui/Theme';

const SPAWN_WARNING_MS = 700;
const FRAME_MS = 140;

/** 追逐、可躲避的近战前摇与死亡表现；玩家扣血、击杀奖励由场景结算。 */
export class Enemy extends Phaser.GameObjects.Container implements Damageable {
  readonly stats: EnemyStats;
  hp: number;
  readonly maxHp: number;
  alive = true;
  readonly cold: ColdStatus = createColdStatus();
  previousX: number;
  previousY: number;
  spawnRemainingMs = SPAWN_WARNING_MS;

  protected sprite: Phaser.GameObjects.Sprite;
  private hpBar: Phaser.GameObjects.Graphics;
  private telegraph: Phaser.GameObjects.Graphics;
  private seed = Math.random() * Math.PI * 2;
  private speed: number;
  private barWidth: number;
  private baseScaleX: number;
  private baseScaleY: number;
  private windupRemainingMs: number | null = null;
  private cooldownRemainingMs = 0;
  private hurtRemainingMs = 0;
  private frozen = false;
  private animationClock = 0;

  constructor(
    scene: Phaser.Scene,
    stats: EnemyStats,
    x: number,
    y: number,
    speedMult = 1
  ) {
    super(scene, x, y);
    this.stats = stats;
    this.maxHp = stats.maxHp;
    this.hp = stats.maxHp;
    this.previousX = x;
    this.previousY = y;
    this.speed = stats.speed * Math.max(0, speedMult);
    this.barWidth = stats.size * 0.95;

    this.telegraph = scene.add.graphics();
    this.sprite = scene.add.sprite(0, 0, AssetKeys.EnemyBird).setDisplaySize(stats.size, stats.size);
    this.baseScaleX = this.sprite.scaleX;
    this.baseScaleY = this.sprite.scaleY;
    this.hpBar = scene.add.graphics();
    this.add([this.telegraph, this.sprite, this.hpBar]);
    scene.add.existing(this);
    this.setDepth(20);
    this.updateAppearance(0);
  }

  get targetable(): boolean {
    return this.alive && this.spawnRemainingMs === 0;
  }

  get goldReward(): number {
    return this.stats.goldReward;
  }

  /** 本步最多出手一次；只返回原始伤害，不直接修改玩家状态或调用伤害回调。 */
  step(deltaMs: number, timeMs: number, player: { x: number; y: number }, environmentSpeed = 1, frozen = false): number {
    // 包括出生、冻结、死亡分支，均刷新快照，避免弹体扫到上一步的旧轨迹。
    this.previousX = this.x;
    this.previousY = this.y;
    if (!this.alive || !this.active) return 0;

    const elapsed = Math.max(0, deltaMs);
    this.frozen = frozen;
    this.hurtRemainingMs = Math.max(0, this.hurtRemainingMs - elapsed);
    if (this.spawnRemainingMs > 0) {
      this.spawnRemainingMs = Math.max(0, this.spawnRemainingMs - elapsed);
      this.updateAppearance(timeMs);
      return 0;
    }
    this.cooldownRemainingMs = Math.max(0, this.cooldownRemainingMs - elapsed);
    if (frozen || elapsed === 0) {
      this.updateAppearance(timeMs);
      return 0;
    }
    this.animationClock += elapsed;

    if (this.windupRemainingMs !== null) {
      this.windupRemainingMs = Math.max(0, this.windupRemainingMs - elapsed);
      if (this.windupRemainingMs === 0) {
        this.windupRemainingMs = null;
        this.cooldownRemainingMs = this.stats.attackIntervalMs;
        // 前摇期间固定位置，出手重新验距；玩家逃出圆圈就不会被追踪命中。
        const hit = Math.hypot(player.x - this.x, player.y - this.y) <= this.stats.attackRange;
        this.updateAppearance(timeMs);
        return hit ? this.stats.damage : 0;
      }
      this.updateAppearance(timeMs);
      return 0;
    }

    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const distance = Math.hypot(dx, dy);
    const stopDistance = this.stats.attackRange * 0.9;
    if (distance > stopDistance) {
      const travel = Math.min(distance - stopDistance, this.speed * Math.max(0, environmentSpeed) * elapsed / 1000);
      this.x += dx / distance * travel;
      this.y += dy / distance * travel;
    }
    if (this.cooldownRemainingMs === 0 && Math.hypot(player.x - this.x, player.y - this.y) <= this.stats.attackRange) {
      // 不把接近目标所用的整步时间再次扣到前摇，保证预警至少能显示一帧。
      this.windupRemainingMs = this.stats.windupMs;
    }
    this.updateAppearance(timeMs);
    return 0;
  }

  takeDamage(amount: number): void {
    if (!this.targetable || !this.active || !Number.isFinite(amount) || amount <= 0) return;
    this.hp = Math.max(0, this.hp - amount);
    this.hurtRemainingMs = 80;
    this.applyTint();
    if (this.hp === 0) {
      this.alive = false;
      this.windupRemainingMs = null;
      this.playDeath();
    } else {
      this.drawHpBar();
    }
  }

  private updateAppearance(timeMs: number): void {
    const still = this.frozen || this.spawnRemainingMs > 0 || prefersReducedMotion();
    // 队友交付的精灵表最后一帧是落地滑行姿势，循环里排除，只播 0-2 的跳跃三连。
    if (!still) this.sprite.setFrame(Math.floor(this.animationClock / FRAME_MS) % (this.sprite.texture.frameTotal - 1));
    const wobble = still ? 0 : Math.sin(timeMs * 0.005 + this.seed);
    this.sprite.y = wobble * 5;
    this.sprite.setScale(this.baseScaleX * (1 + wobble * 0.05), this.baseScaleY * (1 - wobble * 0.05));
    this.sprite.setAlpha(this.spawnRemainingMs > 0 ? 0.5 : 1);
    this.applyTint();
    this.drawTelegraph();
  }

  private applyTint(): void {
    if (this.hurtRemainingMs > 0) {
      if (prefersReducedMotion()) this.sprite.setTint(0xf0b429);
      else this.sprite.setTintFill(0xffffff);
    } else if (this.frozen) {
      this.sprite.setTint(0x9ee7ff);
    } else {
      this.sprite.clearTint();
    }
  }

  private drawTelegraph(): void {
    this.telegraph.clear();
    if (this.spawnRemainingMs > 0) {
      const radius = this.stats.size * 0.65 + 6;
      const progress = 1 - this.spawnRemainingMs / SPAWN_WARNING_MS;
      this.telegraph.fillStyle(0xf0b429, 0.1);
      this.telegraph.fillCircle(0, 0, radius);
      this.telegraph.lineStyle(2, 0xf0b429, 0.8);
      this.telegraph.strokeCircle(0, 0, radius);
      this.telegraph.lineStyle(2, 0xffdf91, 1);
      this.telegraph.beginPath();
      this.telegraph.arc(0, 0, radius + 4, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      this.telegraph.strokePath();
    } else if (this.windupRemainingMs !== null) {
      const color = this.frozen ? 0x9ee7ff : 0xe04a3a;
      const progress = 1 - this.windupRemainingMs / Math.max(1, this.stats.windupMs);
      this.telegraph.fillStyle(color, 0.08 + progress * 0.08);
      this.telegraph.fillCircle(0, 0, this.stats.attackRange);
      this.telegraph.lineStyle(2, color, 0.85);
      this.telegraph.strokeCircle(0, 0, this.stats.attackRange);
    }
  }

  protected drawHpBar(): void {
    this.hpBar.clear();
    if (this.hp >= this.maxHp || !this.alive) return;
    const y = -this.stats.size * 0.66;
    const ratio = this.hp / this.maxHp;
    const color = ratio > 0.5 ? 0x6fae4e : ratio > 0.25 ? 0xf0b429 : 0xe04a3a;
    this.hpBar.fillStyle(0x141f10, 0.8);
    this.hpBar.fillRoundedRect(-this.barWidth / 2, y, this.barWidth, 6, 3);
    this.hpBar.fillStyle(color, 1);
    this.hpBar.fillRoundedRect(-this.barWidth / 2 + 1, y + 1, Math.max(2, (this.barWidth - 2) * ratio), 4, 2);
  }

  private playDeath(): void {
    this.hpBar.clear();
    this.telegraph.clear();
    this.scene.tweens.killTweensOf(this.sprite);
    if (prefersReducedMotion()) {
      this.scene.tweens.add({
        targets: this.sprite,
        alpha: 0,
        duration: 200,
        onComplete: () => this.destroy()
      });
      return;
    }
    const tint = this.stats.type === 'boss' ? 0xf0b429 : this.stats.type === 'runner' ? 0xffa02f : 0xf6efdd;
    const burst = this.scene.add.particles(this.x, this.y, AssetKeys.Spark, {
      speed: { min: 50, max: 170 },
      lifespan: 420,
      scale: { start: 0.7, end: 0 },
      tint,
      emitting: false
    });
    burst.setDepth(25);
    burst.explode(this.stats.type === 'boss' ? 26 : 12);
    this.scene.time.delayedCall(500, () => burst.destroy());
    this.scene.tweens.add({
      targets: this.sprite,
      scaleX: 0,
      scaleY: 0,
      alpha: 0,
      duration: 200,
      ease: 'Quad.easeIn',
      onComplete: () => this.destroy()
    });
  }

  /** 清场只回收资源，不经由 takeDamage，不产生死亡或奖励事件。 */
  override destroy(fromScene?: boolean): void {
    if (!this.scene) return;
    this.scene.tweens.killTweensOf(this.sprite);
    super.destroy(fromScene);
  }
}
