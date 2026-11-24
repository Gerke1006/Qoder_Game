import * as Phaser from 'phaser';
import { DESIGN_SIZE, SceneKeys, TitleKeys, UiKeys } from '../types';
import { audio } from '../systems/AudioSystem';
import { createArtButton } from '../ui/Button';
import { createArtHeading } from '../ui/Theme';

/** The cover has exactly one interactive entry; all secondary UI lives on Difficulty. */
export class MainMenuScene extends Phaser.Scene {
  private leaving = false;
  private menuKeys: ((event: KeyboardEvent) => void) | null = null;

  constructor() { super(SceneKeys.MainMenu); }

  create(): void {
    this.leaving = false;
    audio.setMood('menu');
    audio.setPaused(false);
    const { width, height } = DESIGN_SIZE;
    const cover = this.add.image(width / 2, height / 2, UiKeys.Cover).setName('menu-cover');
    cover.setScale(Math.max(width / cover.width, height / cover.height));
    createArtHeading(this, width / 2, 150, TitleKeys.Game, 590, 166);
    createArtButton(this, width / 2, 426, '开始游戏', () => this.openDifficulty(), {
      width: 292, height: 76, titleKey: TitleKeys.Start, name: 'start-run'
    });
    this.menuKeys = (event: KeyboardEvent): void => {
      if (event.repeat || event.key !== 'Enter') return;
      event.preventDefault();
      this.openDifficulty();
    };
    window.addEventListener('keydown', this.menuKeys);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.leaving = true;
      if (this.menuKeys) window.removeEventListener('keydown', this.menuKeys);
      this.menuKeys = null;
    });
  }

  private openDifficulty(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.scene.start(SceneKeys.Difficulty);
  }
}
