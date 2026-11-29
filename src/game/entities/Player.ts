import * as Phaser from 'phaser';
import { AssetKeys, type ColdStatus } from '../types';
import { ARENA, PLAYER_CONFIG } from '../data/PlayerConfig';
import { createColdStatus } from '../systems/EnvironmentSystem';
import { getSelectedCharacter } from '../state/GameState';
import { type CharacterConfig } from '../data/CharacterConfig';
import { prefersReducedMotion } from '../ui/Theme';

type AttackRequest = {
  x: number;
  y: number;
  duration: number;
  release: (hand: Phaser.Math.Vector2) => void;
};

/** 角色骨架相对 88×110 立绘的原始尺寸，按竞技场比例统一缩小。 */
const RIG_SCALE = 0.72;
const BODY_WIDTH = 88;
const BODY_HEIGHT = 110;

/**
 * 出战角色：移动、瞄准、角色骨架的投掷/拉弓动画；
 * 生命、护盾、无敌与冰冻只由局内 state 与环境系统管理。
 */
export class Player extends Phaser.GameObjects.Container {
  readonly character: CharacterConfig = getSelectedCharacter();
  readonly cold: ColdStatus = createColdStatus();
  private sprite: Phaser.GameObjects.Image;
  private shieldRing: Phaser.GameObjects.Graphics;
  private restingArm: Phaser.GameObjects.Image;
  private shoulder: Phaser.GameObjects.Container;
  private shortArm: Phaser.GameObjects.Container;
  private armImage: Phaser.GameObjects.Image;
  private heldOrange: Phaser.GameObjects.Image;
  private bowRig: Phaser.GameObjects.Container | null = null;
  private bow: Phaser.GameObjects.Graphics | null = null;
  private heldArrow: Phaser.GameObjects.Image | null = null;
  private drawingHand: Phaser.GameObjects.Image | null = null;
  private tintables: Phaser.GameObjects.Image[] = [];
  private attack: AttackRequest | null = null;
  private queuedAttacks: AttackRequest[] = [];
  private attackElapsed = 0;
  private released = false;
  private frozen = false;
  private moving = false;
  private facingSign = 1;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y);
    this.shieldRing = scene.add.graphics();
    const rig = scene.add.container(0, 0).setScale(RIG_SCALE);
    const shadow = scene.add.ellipse(0, 48, 52, 12, 0x102017, 0.35);
    this.setName(this.character.name).setData('characterId', this.character.id);
    this.sprite = scene.add.image(0, 0, this.character.side).setDisplaySize(BODY_WIDTH, BODY_HEIGHT);
    this.restingArm = scene.add.image(-22, 22, this.character.arm).setDisplaySize(25, 12).setAngle(80);
    this.shoulder = scene.add.container(0, 12);
    this.shortArm = scene.add.container(0, 0).setAngle(16);
    this.armImage = scene.add.image(-3, 0, this.character.arm).setOrigin(0, 0.5).setDisplaySize(25, 15);
    this.heldOrange = scene.add.image(19, -4, this.character.projectile).setDisplaySize(16, 16).setVisible(false);
    this.shortArm.add([this.armImage, this.heldOrange]);
    if (this.character.attack === 'bow') {
      this.bow = scene.add.graphics();
      this.heldArrow = scene.add.image(4, 0, AssetKeys.Arrow).setDisplaySize(36, 9).setVisible(false);
      this.drawingHand = scene.add.image(-8, 0, this.character.arm).setDisplaySize(14, 10).setVisible(false);
      this.bowRig = scene.add.container(19, -4, [this.bow, this.heldArrow, this.drawingHand]);
      this.shortArm.add(this.bowRig);
    }
    this.shoulder.add(this.shortArm);
    rig.add([shadow, this.restingArm, this.sprite, this.shoulder]);
    this.add([this.shieldRing, rig]);
    this.tintables = [this.sprite, this.restingArm, this.armImage, this.heldOrange];
    if (this.drawingHand) this.tintables.push(this.drawingHand);
    scene.add.existing(this);
    this.setDepth(24);
    this.aimAt(x + 100, y);
    this.pose(0);
  }

  get isAttacking(): boolean {
    return this.attack !== null;
  }

  stepMovement(dx: number, dy: number, deltaMs: number, speedMult: number, frozen: boolean, timeMs: number): void {
    this.frozen = frozen;
    const length = Math.hypot(dx, dy);
    this.moving = !frozen && length > 0;
    if (this.moving) {
      const distance = PLAYER_CONFIG.moveSpeed * Math.max(0, speedMult) * Math.max(0, deltaMs) / 1000;
      this.x += dx / length * distance;
      this.y += dy / length * distance;
      this.face(dx, dy);
    }
    const radius = PLAYER_CONFIG.radius;
    this.x = Phaser.Math.Clamp(this.x, ARENA.left + radius, ARENA.right - radius);
    this.y = Phaser.Math.Clamp(this.y, ARENA.top + radius, ARENA.bottom - radius);
    this.idle(timeMs);
  }

  aimAt(x: number, y: number): void {
    if (this.attack) return;
    const dx = x - this.x;
    const dy = y - this.y;
    if (this.moving) {
      // 身体锁定在前进方向，只让弓臂转向目标。
      this.bowRig?.setRotation(Math.atan2(dy, dx * this.facingSign) - this.shortArm.rotation);
      return;
    }
    this.face(dx, dy);
  }

  /** 立绘按方向切换：纵向为主用背/正面，横向用侧面并镜像。 */
  private face(dx: number, dy: number): void {
    const isSide = Math.abs(dy) <= Math.abs(dx) * 1.6;
    const texture = isSide ? this.character.side : (dy < 0 ? this.character.back : this.character.front);
    const facing = dx < 0 ? -1 : 1;
    this.facingSign = facing;
    this.sprite.setTexture(texture).setDisplaySize(BODY_WIDTH, BODY_HEIGHT);
    this.sprite.setFlipX(isSide && dx < 0);
    this.shoulder.setPosition(isSide ? 0 : 20 * facing, 12).setScale(facing, 1);
    this.restingArm.setVisible(!isSide).setX(-20 * facing);
    this.bowRig?.setRotation(Math.atan2(dy, dx * facing) - this.shortArm.rotation);
  }

  attackAt(x: number, y: number, release: AttackRequest['release'], duration = 360): void {
    const request = { x, y, release, duration: Math.max(80, duration) };
    if (this.attack) {
      this.queuedAttacks.push(request);
      return;
    }
    this.beginAttack(request);
  }

  private beginAttack(request: AttackRequest): void {
    this.aimAt(request.x, request.y);
    this.attack = request;
    this.attackElapsed = 0;
    this.released = false;
    this.heldOrange.setVisible(this.character.attack === 'orange');
    this.heldArrow?.setVisible(true);
    this.drawingHand?.setVisible(true);
    this.pose(0);
  }

  /** 由战斗帧推进，暂停时持物、拉弦和出手时机一起冻结。 */
  stepAttack(delta: number): void {
    const attack = this.attack;
    if (!attack) return;
    this.attackElapsed = Math.min(attack.duration, this.attackElapsed + delta);
    const progress = this.attackElapsed / attack.duration;
    if (!this.released && progress >= 0.6) {
      this.pose(0.6);
      const hand = this.getHandPosition();
      this.released = true;
      this.heldOrange.setVisible(false);
      this.heldArrow?.setVisible(false);
      attack.release(hand);
      if (this.attack !== attack) return;
    }
    this.pose(progress);
    if (progress >= 1) {
      this.attack = null;
      this.drawingHand?.setVisible(false);
      this.pose(0);
      const next = this.queuedAttacks.shift();
      if (next) this.beginAttack(next);
    }
  }

  private pose(progress: number): void {
    if (this.bow && this.heldArrow && this.drawingHand) {
      const pull = this.attack && !this.released ? 8 * Phaser.Math.SmoothStep(progress, 0, 0.6) : 0;
      this.shortArm.y = 0;
      this.heldArrow.x = 4 - pull;
      this.drawingHand.x = -8 - pull;
      this.bow.clear();
      this.bow.lineStyle(1.5, 0xf7e9c9);
      this.bow.strokePoints([{ x: -7, y: -17 }, { x: -7 - pull, y: 0 }, { x: -7, y: 17 }]);
      const curve = new Phaser.Curves.QuadraticBezier(
        new Phaser.Math.Vector2(-7, -17), new Phaser.Math.Vector2(14, 0), new Phaser.Math.Vector2(-7, 17)
      );
      this.bow.lineStyle(4, 0x50311e).strokePoints(curve.getPoints(24));
      this.bow.lineStyle(2, 0xd9a45a).strokePoints(curve.getPoints(24));
      this.bow.lineStyle(4, 0x6e4930).lineBetween(3, -4, 3, 4);
      return;
    }
    const lift = progress <= 0.4
      ? Phaser.Math.SmoothStep(progress, 0, 0.4)
      : 1 - Phaser.Math.SmoothStep(progress, 0.4, 1);
    this.shortArm.y = -4 * lift;
    this.heldOrange.setAngle(-this.shortArm.angle);
  }

  getHandPosition(): Phaser.Math.Vector2 {
    const hand = new Phaser.Math.Vector2();
    if (this.bowRig) {
      this.bowRig.getWorldTransformMatrix().transformPoint(4, 0, hand);
      return hand;
    }
    this.heldOrange.getWorldTransformMatrix().transformPoint(0, 0, hand);
    return hand;
  }

  cancelAttack(): void {
    this.attack = null;
    this.queuedAttacks = [];
    this.attackElapsed = 0;
    this.released = false;
    this.heldOrange.setVisible(false);
    this.heldArrow?.setVisible(false);
    this.drawingHand?.setVisible(false);
    this.pose(0);
  }

  recoil(): void {
    if (this.frozen || prefersReducedMotion()) return;
    this.scene.tweens.killTweensOf(this.sprite);
    this.sprite.x = 0;
    this.scene.tweens.add({
      targets: this.sprite,
      x: this.sprite.flipX ? 5 : -5,
      duration: 60,
      yoyo: true,
      ease: 'Quad.easeOut'
    });
  }

  /** 呼吸摆动只作用于子图像，不能覆盖移动后的世界坐标。 */
  idle(timeMs: number): void {
    const still = this.frozen || prefersReducedMotion();
    if (still) {
      this.scene.tweens.killTweensOf(this.sprite);
      this.sprite.setPosition(0, 0);
      return;
    }
    this.sprite.y = Math.sin(timeMs * 0.0022) * 2.5;
  }

  updateAppearance(timeMs: number, shield: number, invulnerable: boolean, frozen: boolean): void {
    this.frozen = frozen;
    this.idle(timeMs);
    const tint = frozen ? 0x9ee7ff : invulnerable ? 0xffdf91 : null;
    for (const target of this.tintables) {
      if (tint) target.setTint(tint);
      else target.clearTint();
    }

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
