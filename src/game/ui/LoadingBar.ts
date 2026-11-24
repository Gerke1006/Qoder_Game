import * as Phaser from 'phaser';
import { AssetKeys, DESIGN_SIZE } from '../types';
import { creamStyle, prefersReducedMotion } from './Theme';

export interface LoadingBarOptions {
  x?: number;
  y?: number;
  width?: number;
  title?: string;
  compact?: boolean;
}

/** Real loader progress only. Graphics are loading chrome, never replacement game art. */
export class LoadingBar {
  private readonly root: Phaser.GameObjects.Container;
  private readonly fallback: Phaser.GameObjects.Graphics;
  private readonly title: Phaser.GameObjects.Text;
  private readonly percent: Phaser.GameObjects.Text;
  private readonly status: Phaser.GameObjects.Text;
  private readonly width: number;
  private readonly compact: boolean;
  private icon: Phaser.GameObjects.Image | null = null;
  private fill: Phaser.GameObjects.Image | null = null;
  private progress = 0;

  constructor(private readonly scene: Phaser.Scene, options: LoadingBarOptions = {}) {
    this.width = options.width ?? 560;
    this.compact = options.compact ?? false;
    this.root = scene.add.container(options.x ?? DESIGN_SIZE.width / 2, options.y ?? 324).setName('loading-bar');
    this.fallback = scene.add.graphics();
    this.title = scene.add.text(0, this.compact ? -30 : -100, options.title ?? '正在加载…', creamStyle(this.compact ? 18 : 34, true)).setOrigin(0.5);
    this.percent = scene.add.text(0, 31, '0%', creamStyle(15, true)).setOrigin(0.5).setName('loading-progress');
    this.status = scene.add.text(0, 57, '正在准备资源', { ...creamStyle(13), align: 'center', wordWrap: { width: this.width + 80 } }).setOrigin(0.5).setName('loading-status');
    this.root.add([this.fallback, this.title, this.percent, this.status]);
    this.drawFallback();
    this.useLoadedTextures();
  }

  setProgress(value: number): void {
    this.progress = Phaser.Math.Clamp(Number.isFinite(value) ? value : 0, 0, 1);
    this.percent.setText(`${Math.round(this.progress * 100)}%`);
    if (this.fill) {
      this.fill.setVisible(this.progress > 0);
      this.fill.setCrop(0, 0, this.fill.width * this.progress, this.fill.height);
    } else this.drawFallback();
  }

  setStatus(message: string, color = '#d8c9a0'): void {
    this.status.setColor(color).setText(message);
  }

  setTitle(message: string): void { this.title.setText(message); }

  setReady(message = '资源已就绪'): void {
    this.setProgress(1);
    this.percent.setText('已就绪');
    this.setStatus(message);
  }

  useLoadedTextures(): void {
    if (!this.compact && !this.icon && this.scene.textures.exists(AssetKeys.PreloadIcon)) {
      this.icon = this.scene.add.image(this.width / 2 - 35, -100, AssetKeys.PreloadIcon).setDisplaySize(60, 60);
      this.root.add(this.icon);
      if (!prefersReducedMotion()) this.scene.tweens.add({ targets: this.icon, angle: 360, duration: 1800, repeat: -1 });
    }
    if (this.fill || ![AssetKeys.PreloadBarTrack, AssetKeys.PreloadBarFill, AssetKeys.PreloadBarFrame].every((key) => this.scene.textures.exists(key))) return;
    this.fallback.setVisible(false);
    const track = this.scene.add.image(0, 0, AssetKeys.PreloadBarTrack).setDisplaySize(this.width, 24);
    this.fill = this.scene.add.image(-this.width / 2, 0, AssetKeys.PreloadBarFill).setOrigin(0, 0.5).setDisplaySize(this.width, 24);
    const frame = this.scene.add.image(0, 0, AssetKeys.PreloadBarFrame).setDisplaySize(this.width, 24);
    this.root.add([track, this.fill, frame]);
    this.setProgress(this.progress);
  }

  destroy(): void {
    if (this.icon) this.scene.tweens.killTweensOf(this.icon);
    this.root.destroy();
  }

  private drawFallback(): void {
    const left = -this.width / 2;
    this.fallback.clear().fillStyle(0x241b15).fillRoundedRect(left, -12, this.width, 24, 10);
    this.fallback.lineStyle(2, 0xd1a151).strokeRoundedRect(left, -12, this.width, 24, 10);
    if (this.progress > 0) this.fallback.fillStyle(0x6eaf42).fillRoundedRect(left + 4, -8, (this.width - 8) * this.progress, 16, 6);
  }
}
