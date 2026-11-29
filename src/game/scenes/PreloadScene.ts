import * as Phaser from 'phaser';
import { AssetKeys, DESIGN_SIZE, FontKeys, SceneKeys, TitleKeys, UiKeys, type AssetKey } from '../types';
import { assetUrl } from '../utils/assetUrl';
import { createWorldTextures } from '../utils/GeneratedTextures';
import { LoadingBar } from '../ui/LoadingBar';

interface ImageAsset {
  key: AssetKey;
  file: string;
}

interface SpriteSheetAsset extends ImageAsset {
  frameWidth: number;
  frameHeight: number;
}

/** Formal art registry for this scene and the first playable slice. */
const IMAGE_ASSETS: ImageAsset[] = [
  { key: AssetKeys.Player, file: 'player/capybara-front.png' },
  { key: AssetKeys.PlayerSide, file: 'player/capybara-side.png' },
  { key: AssetKeys.PlayerBack, file: 'player/capybara-back.png' },
  { key: AssetKeys.PlayerBody, file: 'player/capybara-body-front.png' },
  { key: AssetKeys.PlayerBodySide, file: 'player/capybara-body-side.png' },
  { key: AssetKeys.PlayerBodyBack, file: 'player/capybara-body-back.png' },
  { key: AssetKeys.PlayerArm, file: 'player/capybara-arm.png' },
  { key: AssetKeys.Naidan, file: 'player/naidan-front.png' },
  { key: AssetKeys.NaidanBody, file: 'player/naidan-body-front.png' },
  { key: AssetKeys.NaidanBodySide, file: 'player/naidan-body-side.png' },
  { key: AssetKeys.NaidanBodyBack, file: 'player/naidan-body-back.png' },
  { key: AssetKeys.NaidanArm, file: 'player/naidan-arm.png' },
  { key: AssetKeys.Projectile, file: 'player/orange.png' },
  { key: AssetKeys.PreloadBarTrack, file: 'preload/bar-track.png' },
  { key: AssetKeys.PreloadBarFill, file: 'preload/bar-fill.png' },
  { key: AssetKeys.PreloadBarFrame, file: 'preload/bar-frame.png' },
  { key: AssetKeys.PreloadIcon, file: 'preload/loading-icon.png' }
];

const SPRITESHEET_ASSETS: SpriteSheetAsset[] = [
  { key: AssetKeys.EnemyBird, file: 'enemies/bird-hop.png', frameWidth: 80, frameHeight: 80 }
];

const UI_IMAGES: Array<[string, string]> = [
  [UiKeys.Cover, 'cover-v1.png'],
  [UiKeys.DifficultyEasy, 'difficulty-easy-v1.png'],
  [UiKeys.DifficultyNormal, 'difficulty-normal-v1.png'],
  [UiKeys.DifficultyHard, 'difficulty-hard-v1.png'],
  [TitleKeys.Start, '../titles/start-v1.png'], [TitleKeys.Difficulty, '../titles/difficulty-v1.png'],
  [TitleKeys.Easy, '../titles/easy-v1.png'], [TitleKeys.Normal, '../titles/normal-v1.png'],
  [TitleKeys.Hard, '../titles/hard-v1.png'], [TitleKeys.Forest, '../titles/forest-v1.png'],
  [TitleKeys.Volcano, '../titles/volcano-v1.png'], [TitleKeys.Polar, '../titles/polar-v1.png'],
  [UiKeys.PanelLarge, 'panel-large.png'], [UiKeys.PanelSmall, 'panel-small.png'],
  [UiKeys.BarTrough, 'bar-trough.png'], [UiKeys.BarFrame, 'bar-frame.png'], [UiKeys.BarFill, 'bar-fill.png'],
  [UiKeys.IconGold, 'icon-gold.png'], [UiKeys.IconHeart, 'icon-heart.png'],
  [UiKeys.IconDamage, 'icon-damage.png'], [UiKeys.IconSpeed, 'icon-speed.png'], [UiKeys.IconTime, 'icon-time.png'],
  [UiKeys.IconWave, 'icon-wave.png'], [UiKeys.FrameCommon, 'frame-common.png'], [UiKeys.FrameRare, 'frame-rare.png'],
  [UiKeys.FrameEpic, 'frame-epic.png'], [UiKeys.Cooldown, 'ui-cooldown.png'],
  [UiKeys.IconDefense, 'icon_defense.png'], [UiKeys.DmgCritBurst, 'dmg_crit_burst.png'],
  [UiKeys.DmgTakenArrow, 'dmg_taken_arrow.png'],
  [TitleKeys.Game, '../titles/game-v1.png'], [TitleKeys.Reward, '../titles/reward-v2.png'],
  [TitleKeys.Victory, '../titles/victory-v2.png'], [TitleKeys.Defeat, '../titles/defeat-v2.png'],
  [TitleKeys.Pause, '../titles/pause-v1.png'], [TitleKeys.Help, '../titles/help-v2.png'],
  [TitleKeys.Upgrade, '../titles/upgrade-v1.png'], [TitleKeys.Boss, '../titles/boss-v1.png'],
  [TitleKeys.Record, '../titles/record-v1.png']
];

const UI_FONTS: Array<[string, string]> = [
  [FontKeys.Normal, 'dmg-normal'], [FontKeys.Crit, 'dmg-crit'], [FontKeys.Hit, 'dmg-hit']
];

const MIN_DISPLAY_MS = 500;

/** Public art only. Selected-map assets belong exclusively to RunLoadingScene. */
export class PreloadScene extends Phaser.Scene {
  private loadingBar: LoadingBar | null = null;
  private startedAt = 0;
  private loadFailed = false;
  private entering = false;
  private enterTimer: Phaser.Time.TimerEvent | null = null;
  private retryKeys: ((event: KeyboardEvent) => void) | null = null;

  constructor() {
    super(SceneKeys.Preload);
  }

  preload(): void {
    this.startedAt = performance.now();
    this.loadFailed = false;
    this.entering = false;
    this.drawBackdrop();
    this.loadingBar = new LoadingBar(this);

    const handleFileComplete = () => {
      this.loadingBar?.useLoadedTextures();
      const images = [...IMAGE_ASSETS, ...SPRITESHEET_ASSETS, ...UI_IMAGES.map(([key, file]) => ({ key, file }))];
      const ready = images.filter(({ key }) => this.textures.exists(key)).length + UI_FONTS.filter(([key]) => this.cache.bitmapFont.exists(key)).length;
      this.loadingBar?.setProgress(ready / (images.length + UI_FONTS.length));
    };
    const handleLoadError = () => {
      this.loadFailed = true;
      this.loadingBar?.setStatus('公共素材加载失败，请稍后重试', '#f5c26b');
    };
    const handleComplete = () => {
      handleFileComplete();
      if (!this.loadFailed) this.loadingBar?.setReady('公共资源已就绪');
    };

    handleFileComplete();
    this.load.on('filecomplete', handleFileComplete);
    this.load.on('loaderror', handleLoadError);
    this.load.once('complete', handleComplete);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.entering = true;
      this.load.off('filecomplete', handleFileComplete);
      this.load.off('loaderror', handleLoadError);
      this.load.off('complete', handleComplete);
      this.enterTimer?.remove(false);
      this.enterTimer = null;
      if (this.retryKeys) window.removeEventListener('keydown', this.retryKeys);
      this.retryKeys = null;
      this.loadingBar?.destroy();
      this.loadingBar = null;
    });

    for (const { key, file } of IMAGE_ASSETS) {
      if (!this.textures.exists(key)) this.load.image(key, assetUrl('images', file));
    }
    for (const { key, file, frameWidth, frameHeight } of SPRITESHEET_ASSETS) {
      if (!this.textures.exists(key)) this.load.spritesheet(key, assetUrl('images', file), { frameWidth, frameHeight });
    }
    for (const [key, file] of UI_IMAGES) {
      if (!this.textures.exists(key)) this.load.image(key, assetUrl('images', `ui/${file}`));
    }
    for (const [key, base] of UI_FONTS) {
      if (!this.cache.bitmapFont.exists(key)) this.load.bitmapFont(key, assetUrl('images', `ui/${base}.png`), assetUrl('fonts', `${base}.xml`));
    }
  }

  create(): void {
    const allReady = IMAGE_ASSETS.every(({ key }) => this.textures.exists(key)) &&
      SPRITESHEET_ASSETS.every(({ key }) => this.textures.exists(key)) &&
      UI_IMAGES.every(([key]) => this.textures.exists(key)) && UI_FONTS.every(([key]) => this.cache.bitmapFont.exists(key));
    if (this.loadFailed || !allReady) {
      this.loadingBar?.setTitle('素材尚未就绪');
      this.loadingBar?.setStatus('公共资源未全部加载成功，不会使用替代图片进入游戏', '#f5c26b');
      const retry = (): void => {
        if (this.entering) return;
        this.entering = true;
        this.scene.restart();
      };
      this.add.text(480, 460, '重试加载  ·  Enter', { fontFamily: '"Microsoft YaHei", sans-serif', fontSize: '20px', color: '#ffe8b0', backgroundColor: '#3a2b1b', padding: { x: 32, y: 12 } })
        .setOrigin(0.5).setName('retry-preload').setInteractive({ useHandCursor: true }).on('pointerup', retry);
      this.retryKeys = (event: KeyboardEvent): void => {
        if (event.key === 'Enter' && !event.repeat) { event.preventDefault(); retry(); }
      };
      window.addEventListener('keydown', this.retryKeys);
      return;
    }
    this.loadingBar?.setReady('公共资源已就绪');
    // 交付立绘存在时 bake 会跳过同名键，但地面、火花等纯代码贴图仍必须在这里生成。
    createWorldTextures(this);
    const remaining = Math.max(0, MIN_DISPLAY_MS - (performance.now() - this.startedAt));
    this.enterTimer = this.time.delayedCall(remaining, () => {
      if (this.entering) return;
      this.entering = true;
      this.scene.start(SceneKeys.MainMenu);
    });
  }

  private drawBackdrop(): void {
    const { width, height } = DESIGN_SIZE;
    const backdrop = this.add.graphics();

    backdrop.fillStyle(0x15291f, 1).fillRect(0, 0, width, height);
    backdrop.fillStyle(0x21402c, 1).fillRect(0, 0, width, 170);
    backdrop.fillStyle(0x1b3526, 1).fillRect(0, 170, width, 210);
    backdrop.fillStyle(0x12231d, 1).fillRect(0, 380, width, 160);

    // Distant hills and castle silhouettes establish the requested fantasy mood.
    backdrop.fillStyle(0x315333, 1);
    backdrop.fillTriangle(0, 360, 180, 160, 380, 360);
    backdrop.fillTriangle(240, 360, 500, 135, 760, 360);
    backdrop.fillTriangle(600, 360, 820, 180, width, 360);
    backdrop.fillStyle(0x1a2e24, 1);
    backdrop.fillRect(754, 185, 28, 175);
    backdrop.fillRect(810, 220, 32, 140);
    backdrop.fillRect(784, 255, 74, 105);
    backdrop.fillTriangle(748, 185, 768, 150, 788, 185);
    backdrop.fillTriangle(804, 220, 826, 185, 848, 220);

    // Dark vignette bands keep the loading copy readable without adding a new asset.
    backdrop.fillStyle(0x0b1712, 0.32).fillRect(0, 0, width, 72);
    backdrop.fillStyle(0x0b1712, 0.42).fillRect(0, height - 62, width, 62);

    // Central wooden plaque with a gold edge, matching the reference UI language.
    backdrop.fillStyle(0x25170f, 0.78).fillRoundedRect(154, 112, 652, 314, 28);
    backdrop.lineStyle(5, 0x9c6b35, 0.95).strokeRoundedRect(154, 112, 652, 314, 28);
    backdrop.lineStyle(2, 0xe2b75d, 0.55).strokeRoundedRect(166, 124, 628, 290, 22);
    backdrop.fillStyle(0x5d371f, 1).fillRoundedRect(238, 163, 484, 96, 22);
    backdrop.lineStyle(3, 0xf0c96f, 0.95).strokeRoundedRect(238, 163, 484, 96, 22);
    backdrop.lineStyle(2, 0x2a180f, 0.8).strokeRoundedRect(248, 173, 464, 76, 16);

    // Small leafy ornaments frame the plaque without competing with the progress bar.
    for (const leaf of [
      { x: 208, y: 164, angle: -28 },
      { x: 228, y: 145, angle: -12 },
      { x: 752, y: 164, angle: 28 },
      { x: 732, y: 145, angle: 12 }
    ]) {
      backdrop.save();
      backdrop.translateCanvas(leaf.x, leaf.y);
      backdrop.rotateCanvas(Phaser.Math.DegToRad(leaf.angle));
      backdrop.fillStyle(0x6ba647, 1).fillEllipse(0, 0, 30, 13);
      backdrop.lineStyle(2, 0x274827, 0.8).strokeEllipse(0, 0, 30, 13);
      backdrop.restore();
    }
  }
}
