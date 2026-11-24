import * as Phaser from 'phaser';
import { SceneKeys, type Difficulty, type MapId } from '../types';
import { MAP_IDS, MAP_CONFIGS, mapAssets } from '../data/MapConfig';
import { DIFFICULTY_CONFIGS } from '../data/DifficultyConfig';
import { getRunState, resetRun, setMapId, setPhase } from '../state/GameState';
import { assetUrl } from '../utils/assetUrl';
import { audio } from '../systems/AudioSystem';
import { createArtButton, createTopButton, type ArtButton } from '../ui/Button';
import { createArtHeading, creamStyle, createPlaque } from '../ui/Theme';
import { LoadingBar } from '../ui/LoadingBar';

const PREVIEW_MS = 1200;

/** No gameplay mutation occurs until both the actual assets and the visible preview are ready. */
export class RunLoadingScene extends Phaser.Scene {
  private difficulty: Difficulty = 'normal';
  private mapId: MapId = 'forest';
  private activeRun = false;
  private entered = false;
  private loading = false;
  private failed = false;
  private resourcesReady = false;
  private previewShown = false;
  private previewElapsed = false;
  private previewStartedAt = 0;
  private previewTimer: Phaser.Time.TimerEvent | null = null;
  private preview: Phaser.GameObjects.Image | null = null;
  private previewHint!: Phaser.GameObjects.Text;
  private bar: LoadingBar | null = null;
  private retry!: ArtButton;
  private required: Array<{ key: string; file: string }> = [];
  private ownedFiles = new Set<Phaser.Loader.File>();
  private keys: ((event: KeyboardEvent) => void) | null = null;

  constructor() { super(SceneKeys.RunLoading); }

  init(data: { difficulty?: Difficulty; mapId?: MapId } = {}): void {
    this.difficulty = data.difficulty ?? getRunState().difficulty;
    // Retry never re-enters init. Restart callers intentionally omit mapId.
    this.mapId = data.mapId ?? MAP_IDS[Math.floor(Math.random() * MAP_IDS.length)];
    setMapId(this.mapId);
    setPhase('loading');
    this.activeRun = true;
    this.entered = false;
    this.loading = false;
    this.failed = false;
    this.resourcesReady = false;
    this.previewShown = false;
    this.previewElapsed = false;
    this.preview = null;
    this.previewTimer = null;
    this.ownedFiles.clear();
    this.required = mapAssets(this.mapId);
  }

  create(): void {
    const map = MAP_CONFIGS[this.mapId];
    audio.setMood('menu');
    audio.setPaused(false);
    this.cameras.main.setBackgroundColor('#0b1918');
    createTopButton(this, 86, 32, '返回难度', () => this.back(), 136);
    createArtHeading(this, 480, 57, map.title, 296, 78);
    this.add.text(849, 32, `${DIFFICULTY_CONFIGS[this.difficulty].label}难度`, creamStyle(15, true)).setOrigin(0.5);
    createPlaque(this, 316, 272, 570, 310);
    this.previewHint = this.add.text(316, 272, '正在请求地图插画…', creamStyle(18)).setOrigin(0.5).setName('map-preview-status');
    createPlaque(this, 755, 246, 310, 254);
    this.add.text(755, 156, '本局地貌 · 五回合不换图', creamStyle(16, true)).setOrigin(0.5);
    this.add.text(631, 194, map.description, { ...creamStyle(15), lineSpacing: 9, wordWrap: { width: 248, useAdvancedWrap: true } });
    this.add.text(631, 279, map.tip, { ...creamStyle(13), color: '#e6c789', lineSpacing: 6, wordWrap: { width: 248, useAdvancedWrap: true } });
    this.add.text(755, 406, 'WASD / 方向键移动 · 自动攻击\n空格环形箭雨 · 五回合后迎战首领', {
      ...creamStyle(12), lineSpacing: 9, align: 'center'
    }).setOrigin(0.5);
    this.bar = new LoadingBar(this, { x: 316, y: 457, width: 490, title: '准备本局地图', compact: true });
    this.retry = createArtButton(this, 755, 471, '重试加载', () => this.retryLoad(), { width: 200, height: 48, name: 'retry-loading', disabled: true });
    this.retry.container.setVisible(false);
    this.add.text(755, 513, 'ESC 返回难度 · 失败时 Enter 重试', creamStyle(11)).setOrigin(0.5);

    this.keys = (event: KeyboardEvent): void => {
      if (event.repeat || !this.activeRun || this.entered) return;
      if (event.key === 'Escape') { event.preventDefault(); this.back(); }
      else if (event.key === 'Enter' && this.failed) { event.preventDefault(); this.retryLoad(); }
    };
    window.addEventListener('keydown', this.keys);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.load.on(Phaser.Loader.Events.FILE_COMPLETE, this.onFileComplete, this);
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, this.onLoadError, this);
    this.load.on(Phaser.Loader.Events.COMPLETE, this.onLoadComplete, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanUp, this);
    this.beginLoad();
  }

  private beginLoad(): void {
    if (!this.activeRun || this.entered || this.loading) return;
    this.failed = false;
    this.resourcesReady = false;
    this.retry.container.setVisible(false);
    this.retry.setDisabled(true);
    this.bar?.setTitle('准备本局地图');
    this.bar?.setStatus('按实际资源就绪数量加载');
    this.refreshProgress();
    this.showPreview();
    const missing = this.required.filter(({ key }) => !this.textures.exists(key));
    if (missing.length === 0) {
      this.resourcesReady = true;
      this.bar?.setReady('地图已缓存 · 准备进入');
      this.tryEnter();
      return;
    }
    this.loading = true;
    for (const { key, file } of missing) this.load.image(key, assetUrl('images', file));
    for (const file of this.load.list.entries) this.ownedFiles.add(file);
    this.load.start();
  }

  private refreshProgress(): void {
    const ready = this.required.filter(({ key }) => this.textures.exists(key)).length;
    this.bar?.setProgress(this.required.length ? ready / this.required.length : 0);
    if (!this.failed) this.bar?.setStatus(`地图资源 ${ready} / ${this.required.length} 已就绪`);
  }

  private onFileComplete(): void {
    if (!this.activeRun || this.entered) return;
    this.refreshProgress();
    this.showPreview();
  }

  private showPreview(): void {
    const map = MAP_CONFIGS[this.mapId];
    if (this.previewShown || !this.textures.exists(map.texture) || !this.activeRun) return;
    this.previewHint.setVisible(false);
    this.preview = this.add.image(316, 268, map.texture).setName('map-preview').setData('mapId', this.mapId);
    this.preview.setScale(Math.min(532 / this.preview.width, 276 / this.preview.height));
    this.previewShown = true;
    // Start the minimum dwell only after the map has actually been rendered.
    if (!document.hidden) this.game.events.once(Phaser.Core.Events.POST_RENDER, this.onPreviewRendered, this);
  }

  private onVisibility = (): void => {
    if (!this.activeRun || this.entered || !this.previewShown) return;
    this.previewTimer?.remove(false);
    this.previewTimer = null;
    this.previewElapsed = false;
    this.game.events.off(Phaser.Core.Events.POST_RENDER, this.onPreviewRendered, this);
    if (!document.hidden) this.game.events.once(Phaser.Core.Events.POST_RENDER, this.onPreviewRendered, this);
  };

  private onPreviewRendered(): void {
    if (!this.activeRun || this.entered || document.hidden) return;
    this.previewStartedAt = performance.now();
    this.previewTimer = this.time.delayedCall(PREVIEW_MS, this.finishPreview, [], this);
  }

  private finishPreview(): void {
    this.previewTimer = null;
    if (!this.activeRun || document.hidden) return;
    // A large delta or test/game timeScale must not shorten the real visible dwell.
    const remaining = PREVIEW_MS - (performance.now() - this.previewStartedAt);
    if (remaining > 0) {
      this.previewTimer = this.time.delayedCall(remaining, this.finishPreview, [], this);
      return;
    }
    this.previewElapsed = true;
    this.tryEnter();
  }

  private onLoadError(file: Phaser.Loader.File): void {
    if (!this.activeRun || this.entered) return;
    this.failed = true;
    this.resourcesReady = false;
    this.bar?.setTitle('地图加载失败');
    this.bar?.setStatus(`未能加载 ${file.key} · 可重试同一地图或返回`, '#ffc38b');
    if (!this.previewShown) this.previewHint.setText('地图插画未就绪');
  }

  private onLoadComplete(): void {
    if (!this.activeRun || this.entered) return;
    this.loading = false;
    this.ownedFiles.clear();
    const allReady = this.required.every(({ key }) => this.textures.exists(key));
    if (this.failed || !allReady) {
      this.failed = true;
      this.resourcesReady = false;
      this.bar?.setTitle('地图加载失败');
      this.bar?.setStatus('部分地图资源未就绪 · 重试仍为同一地图', '#ffc38b');
      this.retry.container.setVisible(true);
      this.retry.setDisabled(false);
      return;
    }
    this.resourcesReady = true;
    this.showPreview();
    this.bar?.setReady('地图已就绪 · 准备进入');
    this.tryEnter();
  }

  private retryLoad(): void {
    if (!this.failed || this.loading || !this.activeRun || this.entered) return;
    this.load.reset();
    this.beginLoad();
  }

  private tryEnter(): void {
    if (!this.activeRun || this.entered || document.hidden || this.failed || !this.resourcesReady || !this.previewElapsed) return;
    if (!this.required.every(({ key }) => this.textures.exists(key))) return;
    this.entered = true;
    resetRun(this.difficulty, this.mapId);
    setPhase('prepare');
    this.scene.start(SceneKeys.Battle);
  }

  private back(): void {
    if (!this.activeRun || this.entered) return;
    this.cleanUp();
    setPhase('idle');
    this.scene.start(SceneKeys.Difficulty);
  }

  private cleanUp(): void {
    if (!this.activeRun) return;
    this.activeRun = false;
    this.load.off(Phaser.Loader.Events.FILE_COMPLETE, this.onFileComplete, this);
    this.load.off(Phaser.Loader.Events.FILE_LOAD_ERROR, this.onLoadError, this);
    this.load.off(Phaser.Loader.Events.COMPLETE, this.onLoadComplete, this);
    this.game.events.off(Phaser.Core.Events.POST_RENDER, this.onPreviewRendered, this);
    this.previewTimer?.remove(false);
    this.previewTimer = null;
    if (this.keys) window.removeEventListener('keydown', this.keys);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.keys = null;
    // Loader.reset clears sets but does not detach outstanding XHR/image callbacks.
    // Retain our files so shutdown cannot let an old request join a later run.
    for (const file of this.ownedFiles) {
      file.resetXHR();
      file.xhrLoader?.abort();
      const image = file.data;
      if (image instanceof HTMLImageElement) {
        image.onload = null;
        image.onerror = null;
        if (image.src.startsWith('blob:')) URL.revokeObjectURL(image.src);
      }
    }
    this.ownedFiles.clear();
    this.load.reset();
    this.bar?.destroy();
    this.bar = null;
  }
}
