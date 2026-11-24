import * as Phaser from 'phaser';
import { DESIGN_SIZE, TitleKeys } from '../types';
import { audio } from '../systems/AudioSystem';
import { createArtButton, type ArtButton } from './Button';
import { createArtHeading, createPanel, inkStyle, Palette, prefersReducedMotion } from './Theme';
import { HelpPanel } from './HelpPanel';

/**
 * 暂停面板：继续 / 重新开始 / 返回主菜单 / 静音开关。
 * 遮罩拦截战场点击；ESC 的监听由 BattleScene 持有，这里只负责展示与回调。
 */
export interface PauseCallbacks {
  onResume(): void;
  onRestart(): void;
  onMenu(): void;
  onMute(): void;
}

export class PausePanel {
  private scene: Phaser.Scene;
  private root: Phaser.GameObjects.Container | null = null;
  private muteButton: ArtButton | null = null;
  private help: HelpPanel;
  private leaving = false;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.help = new HelpPanel(scene);
  }

  get visible(): boolean {
    return this.root !== null;
  }

  show(callbacks: PauseCallbacks): void {
    this.hide();
    this.leaving = false;
    const once = (callback: () => void): (() => void) => () => {
      if (this.leaving || this.help.visible) return;
      this.leaving = true;
      callback();
    };
    const root = this.scene.add.container(0, 0).setDepth(90);
    this.root = root;

    const scrim = this.scene.add
      .rectangle(DESIGN_SIZE.width / 2, DESIGN_SIZE.height / 2, DESIGN_SIZE.width, DESIGN_SIZE.height, 0x0c1206, 0.7)
      .setInteractive();
    const block = (_pointer: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData): void => event.stopPropagation();
    scrim.on(Phaser.Input.Events.POINTER_DOWN, block).on(Phaser.Input.Events.POINTER_UP, block);
    const panel = createPanel(this.scene, DESIGN_SIZE.width / 2, 270, 580, 452);
    root.add([scrim, panel]);

    const cx = DESIGN_SIZE.width / 2;
    const title = createArtHeading(this.scene, cx, 121, TitleKeys.Pause, 230, 60);
    const rest = this.scene.add.text(cx, 172, '安心休息 · 生存计时、环境与技能冷却均已暂停', { ...inkStyle(13), color: Palette.inkSoft }).setOrigin(0.5);
    const resume = createArtButton(this.scene, cx, 217, '继续冒险', once(callbacks.onResume), { width: 280, height: 46, fontSize: 18 });
    const restart = createArtButton(this.scene, cx, 267, '重新开始', once(callbacks.onRestart), { width: 280, height: 46, fontSize: 18 });
    const menu = createArtButton(this.scene, cx, 317, '返回主菜单', once(callbacks.onMenu), { width: 280, height: 46, fontSize: 18 });
    this.muteButton = createArtButton(this.scene, cx - 78, 370, '', callbacks.onMute, { width: 148, height: 40, fontSize: 14 });
    const help = createArtButton(this.scene, cx + 78, 370, '生存指南', () => this.help.show(), { width: 148, height: 40, fontSize: 14 });
    const hint = this.scene.add.text(cx, 419, 'WASD / 方向键移动，角色自动攻击\n按 ESC 继续 · 重开保留难度，重新随机地图', {
      ...inkStyle(12), color: Palette.inkSoft, align: 'center', lineSpacing: 7
    }).setOrigin(0.5);
    root.add([title, rest, resume.container, restart.container, menu.container, this.muteButton.container, help.container, hint]);
    this.syncMute();

    if (prefersReducedMotion()) {
      root.setAlpha(1).setScale(1);
    } else {
      // Keep the full-screen input shield fixed even while its appearance fades in.
      root.setAlpha(0).setScale(1);
      this.scene.tweens.add({ targets: root, alpha: 1, duration: 180, ease: 'Quad.easeOut' });
    }
  }

  syncMute(): void {
    this.muteButton?.setLabel(audio.isMuted() ? '声音：关' : '声音：开');
  }

  hide(): void {
    this.help.hide();
    if (this.root) this.scene.tweens.killTweensOf(this.root);
    this.root?.destroy();
    this.root = null;
    this.muteButton = null;
  }

  destroy(): void {
    this.hide();
  }
}
