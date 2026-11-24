import * as Phaser from 'phaser';
import { DESIGN_SIZE, SceneKeys, TitleKeys, UiKeys, type Difficulty } from '../types';
import { DIFFICULTY_CONFIGS, DIFFICULTY_ORDER } from '../data/DifficultyConfig';
import { MAP_CONFIGS } from '../data/MapConfig';
import { getRunState, setDifficulty } from '../state/GameState';
import { audio } from '../systems/AudioSystem';
import { formatTime, loadBest } from '../utils/BestRecord';
import { createArtButton, createTopButton, type ArtButton } from '../ui/Button';
import { createArtHeading, creamStyle, prefersReducedMotion } from '../ui/Theme';
import { HelpPanel } from '../ui/HelpPanel';

const CARD_ART = {
  easy: { image: UiKeys.DifficultyEasy, title: TitleKeys.Easy, frame: UiKeys.FrameCommon },
  normal: { image: UiKeys.DifficultyNormal, title: TitleKeys.Normal, frame: UiKeys.FrameRare },
  hard: { image: UiKeys.DifficultyHard, title: TitleKeys.Hard, frame: UiKeys.FrameEpic }
} as const;

export class DifficultyScene extends Phaser.Scene {
  private selected: Difficulty = 'normal';
  private leaving = false;
  private cards = new Map<Difficulty, { root: Phaser.GameObjects.Container; border: Phaser.GameObjects.Graphics; marker: Phaser.GameObjects.Container }>();
  private keys: ((event: KeyboardEvent) => void) | null = null;
  private help!: HelpPanel;
  private mute!: ArtButton;

  constructor() { super(SceneKeys.Difficulty); }

  create(): void {
    this.leaving = false;
    this.cards.clear();
    this.selected = getRunState().difficulty;
    audio.setMood('menu');
    audio.setPaused(false);
    const cover = this.add.image(480, 270, UiKeys.Cover);
    cover.setScale(Math.max(DESIGN_SIZE.width / cover.width, DESIGN_SIZE.height / cover.height)).setAlpha(0.28);
    this.add.rectangle(480, 270, 960, 540, 0x081711, 0.52);
    createArtHeading(this, 480, 49, TitleKeys.Difficulty, 292, 70);
    createTopButton(this, 73, 33, '返回', () => this.back(), 106);
    this.mute = createTopButton(this, 883, 33, '', () => {
      audio.toggleMuted();
      this.syncMute();
    }, 124);
    this.syncMute();
    this.help = new HelpPanel(this);

    DIFFICULTY_ORDER.forEach((difficulty, index) => this.buildCard(difficulty, index));
    this.select(this.selected, true);
    createArtButton(this, 480, 459, '开始冒险', () => this.confirm(), { width: 270, height: 54, name: 'confirm-run' });
    createTopButton(this, 130, 459, '玩法说明', () => this.help.show(), 152);
    this.add.text(804, 459, '1 / 2 / 3 或方向键选择\nEnter 确认 · ESC 返回', {
      ...creamStyle(12), align: 'center', lineSpacing: 7
    }).setOrigin(0.5);
    const best = loadBest();
    this.add.text(480, 514, best
      ? `生存纪录 · ${MAP_CONFIGS[best.mapId].name} / ${DIFFICULTY_CONFIGS[best.difficulty].label} · 击杀 ${best.kills} · ${formatTime(best.elapsedMs)} · 通关 ${best.wins} 次`
      : '生存纪录尚未写下 · 完成五回合后击败最终首领', creamStyle(13)).setOrigin(0.5);

    this.keys = (event: KeyboardEvent): void => {
      if (event.repeat || this.leaving || this.help.visible) return;
      if (!['1', '2', '3', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      const numeric = ['1', '2', '3'].indexOf(event.key);
      if (numeric >= 0) this.select(DIFFICULTY_ORDER[numeric]);
      if (event.key.startsWith('Arrow')) {
        const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
        this.select(DIFFICULTY_ORDER[(DIFFICULTY_ORDER.indexOf(this.selected) + direction + 3) % 3]);
      }
      if (event.key === 'Enter') this.confirm();
      if (event.key === 'Escape') this.back();
    };
    window.addEventListener('keydown', this.keys);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.leaving = true;
      this.help.destroy();
      if (this.keys) window.removeEventListener('keydown', this.keys);
      this.keys = null;
      this.cards.clear();
    });
  }

  private buildCard(difficulty: Difficulty, index: number): void {
    const art = CARD_ART[difficulty];
    const root = this.add.container(210 + index * 270, 251).setSize(246, 318).setName(`difficulty-${difficulty}`).setData('difficulty', difficulty);
    const image = this.add.image(0, 0, art.image);
    // Crop the illustration, rather than stretching it to the card's aspect ratio.
    const scale = Math.max(222 / image.width, 294 / image.height);
    image.setCrop((image.width - 222 / scale) / 2, (image.height - 294 / scale) / 2, 222 / scale, 294 / scale).setScale(scale);
    const shade = this.add.graphics().fillStyle(0x071511, 0.85).fillRoundedRect(-110, 45, 220, 103, 10);
    const frame = this.add.image(0, 0, art.frame).setDisplaySize(246, 318);
    const title = createArtHeading(this, 0, -105, art.title, 148, 56);
    const number = this.add.text(-89, -136, `${index + 1}`, creamStyle(15, true));
    const description = this.add.text(0, 61, DIFFICULTY_CONFIGS[difficulty].description, {
      ...creamStyle(13), align: 'center', lineSpacing: 7, wordWrap: { width: 200, useAdvancedWrap: true }
    }).setOrigin(0.5, 0);
    const border = this.add.graphics();
    const badge = this.add.circle(80, -125, 18, 0xf0c96f);
    const check = this.add.graphics().lineStyle(3, 0x233421).beginPath().moveTo(72, -125).lineTo(78, -119).lineTo(89, -132).strokePath();
    const marker = this.add.container(0, 0, [badge, check, this.add.text(0, 129, '已选择', creamStyle(12, true)).setOrigin(0.5)]);
    root.add([image, shade, frame, title, number, description, border, marker]);
    root.setInteractive({ useHandCursor: true });
    root.on(Phaser.Input.Events.POINTER_DOWN, (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      if (!this.leaving && !this.help.visible) this.select(difficulty);
    });
    root.on(Phaser.Input.Events.POINTER_OVER, () => { if (!prefersReducedMotion()) root.setScale(1.025); });
    root.on(Phaser.Input.Events.POINTER_OUT, () => root.setScale(1));
    this.cards.set(difficulty, { root, border, marker });
  }

  private select(difficulty: Difficulty, silent = false): void {
    this.selected = difficulty;
    setDifficulty(difficulty);
    for (const [key, card] of this.cards) {
      const selected = key === difficulty;
      card.root.setData('selected', selected);
      card.marker.setVisible(selected);
      card.border.clear();
      if (selected) card.border.lineStyle(3, 0xf6d47c).strokeRoundedRect(-121, -157, 242, 314, 14);
    }
    if (!silent) audio.play('click');
  }

  private confirm(): void {
    if (this.leaving || this.help.visible) return;
    this.leaving = true;
    this.scene.start(SceneKeys.RunLoading, { difficulty: this.selected });
  }
  private back(): void {
    if (this.leaving || this.help.visible) return;
    this.leaving = true;
    this.scene.start(SceneKeys.MainMenu);
  }
  private syncMute(): void { this.mute.setLabel(audio.isMuted() ? '声音：关' : '声音：开'); }
}
