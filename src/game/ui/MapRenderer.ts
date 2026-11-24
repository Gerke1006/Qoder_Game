import * as Phaser from 'phaser';
import { ENVIRONMENT_CONFIG, MAP_CONFIGS, mapAssets } from '../data/MapConfig';
import { ARENA } from '../data/PlayerConfig';
import type { EnvironmentSystem, EnvironmentZone } from '../systems/EnvironmentSystem';
import { DESIGN_SIZE, MapKeys, type MapId } from '../types';
import { creamStyle } from './Theme';

/** 仅表现：危险边界与倒计时直接取自环境系统，减少动态模式也完整显示。 */
export class MapRenderer {
  private readonly background: Phaser.GameObjects.Image;
  private readonly shade: Phaser.GameObjects.Rectangle;
  private readonly root: Phaser.GameObjects.Container;
  private readonly graphics: Phaser.GameObjects.Graphics;
  private readonly clip: Phaser.GameObjects.Graphics;
  private readonly mask: Phaser.Display.Masks.GeometryMask;
  private readonly zoneLabels: Phaser.GameObjects.Text[] = [];
  private readonly banner: Phaser.GameObjects.Text;
  private readonly thorns: Phaser.GameObjects.Image[] = [];
  private destroyed = false;

  constructor(private readonly scene: Phaser.Scene, readonly mapId: MapId) {
    // 缺失正式素材必须进入明确的错误路径，不能让 Phaser 的 missing 纹理冒充地图。
    const missing = mapAssets(mapId).filter(asset => !scene.textures.exists(asset.key));
    if (missing.length) throw new Error(`地图资源未就绪：${missing.map(asset => asset.file).join(', ')}`);

    const map = MAP_CONFIGS[mapId];
    const { width, height } = DESIGN_SIZE;
    this.background = scene.add.image(width / 2, height / 2, map.texture).setDepth(-30).setName(map.texture);
    this.background.setScale(Math.max(width / this.background.width, height / this.background.height));
    this.shade = scene.add.rectangle(width / 2, height / 2, width, height, 0x0b141d, 0.32).setDepth(-29);
    this.root = scene.add.container(0, 0).setDepth(-20).setName(`map-world-${mapId}`);
    this.clip = scene.make.graphics({ x: 0, y: 0 }, false);
    this.clip.fillStyle(0xffffff).fillRect(ARENA.left, ARENA.top, ARENA.right - ARENA.left, ARENA.bottom - ARENA.top);
    this.mask = this.clip.createGeometryMask();
    this.root.setMask(this.mask);
    this.graphics = scene.add.graphics();
    this.root.add(this.graphics);

    for (const fire of map.campfires) {
      this.addLandmark(fire.x, fire.y, MapKeys.Campfire, 52, 60);
      this.root.add(scene.add.text(fire.x, fire.y + 42, '火堆 · 免冻', creamStyle(12, true)).setOrigin(0.5));
    }
    for (const vent of map.vents) {
      this.addLandmark(vent.x, vent.y, MapKeys.Vent, 72, 64);
      this.root.add(scene.add.text(vent.x, vent.y + 39, '火山口', creamStyle(11)).setOrigin(0.5));
    }
    for (const thorn of map.thorns) {
      this.thorns.push(this.addLandmark(thorn.x, thorn.y, MapKeys.Thorns, thorn.radius * 1.5, thorn.radius * 1.5));
    }
    const labelCount = Math.max(map.thorns.length, ENVIRONMENT_CONFIG.volcano.maxZones);
    for (let index = 0; index < labelCount; index++) {
      const label = scene.add.text(0, 0, '', creamStyle(12, true)).setOrigin(0.5).setVisible(false);
      this.zoneLabels.push(label);
      this.root.add(label);
    }
    this.banner = scene.add.text(DESIGN_SIZE.width / 2, ARENA.top + 16, '', creamStyle(13, true))
      .setOrigin(0.5).setVisible(false);
    this.root.add(this.banner);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy, this);
  }

  update(environment: EnvironmentSystem): void {
    if (this.destroyed) return;
    if (environment.mapId !== this.mapId) throw new Error('MapRenderer 与 EnvironmentSystem 的地图不一致');
    const graphics = this.graphics.clear();
    const phase = environment.phase;
    const seconds = (Math.max(0, environment.remainingMs) / 1000).toFixed(1);
    this.zoneLabels.forEach(label => label.setVisible(false));
    this.banner.setVisible(false);

    if (this.mapId === 'polar') {
      if (phase !== 'calm') {
        graphics.fillStyle(0x9bd8ef, phase === 'warning' ? 0.09 : 0.17)
          .fillRect(ARENA.left, ARENA.top, ARENA.right - ARENA.left, ARENA.bottom - ARENA.top);
        this.banner.setText(`${phase === 'warning' ? '寒风预警' : '寒风持续'} ${seconds}s · 火堆圈内安全`).setVisible(true);
      }
      for (const zone of environment.zones) {
        if (zone.kind !== 'campfire') continue;
        // 取暖圆覆盖寒风底色，圆的外缘就是免冻判定边界（含边界）。
        graphics.fillStyle(0x302d20, 0.72).fillCircle(zone.x, zone.y, zone.radius);
        graphics.fillStyle(0xeab66d, 0.15).fillCircle(zone.x, zone.y, zone.radius);
        graphics.lineStyle(2, 0xffd994, 0.95).strokeCircle(zone.x, zone.y, zone.radius);
      }
    } else {
      this.thorns.forEach(thorn => thorn.setAlpha(phase === 'active' ? 1 : phase === 'warning' ? 0.7 : 0.4));
      environment.zones.forEach((zone, index) => {
        if (phase === 'calm') {
          graphics.lineStyle(1, MAP_CONFIGS[this.mapId].accent, 0.4).strokeCircle(zone.x, zone.y, zone.radius);
          return;
        }
        this.drawDanger(zone, phase === 'warning');
        const label = this.zoneLabels[index];
        if (label) {
          const name = phase === 'warning' ? '预警' : zone.kind === 'thorns' ? '减速' : '喷发';
          label.setPosition(zone.x, zone.y + zone.radius - 17).setText(`${name} ${seconds}s`).setVisible(true);
        }
      });
    }
    graphics.lineStyle(1, 0xf3e2c0, 0.3)
      .strokeRect(ARENA.left, ARENA.top, ARENA.right - ARENA.left, ARENA.bottom - ARENA.top);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy, this);
    this.root.clearMask(false);
    this.root.destroy();
    this.mask.destroy();
    this.clip.destroy();
    this.background.destroy();
    this.shade.destroy();
  }

  private addLandmark(x: number, y: number, key: string, width: number, height: number): Phaser.GameObjects.Image {
    const image = this.scene.add.image(x, y, key).setName(key);
    image.setScale(Math.min(width / image.width, height / image.height));
    this.root.add(image);
    return image;
  }

  private drawDanger(zone: EnvironmentZone, warning: boolean): void {
    const graphics = this.graphics;
    const color = warning ? 0xffd166 : zone.kind === 'thorns' ? 0xaddb78 : 0xff6748;
    graphics.fillStyle(color, warning ? 0.14 : 0.28).fillCircle(zone.x, zone.y, zone.radius);
    graphics.lineStyle(warning ? 2 : 3, color, 1).strokeCircle(zone.x, zone.y, zone.radius);
    if (warning) {
      // 静态分段线与中央十字区分“即将生效”，不用闪烁也不会漏掉危险提醒。
      graphics.lineStyle(3, 0xfff1cc, 0.95);
      for (let segment = 0; segment < 12; segment++) {
        const angle = segment * Math.PI / 6;
        graphics.beginPath();
        graphics.arc(zone.x, zone.y, zone.radius - 5, angle, angle + Math.PI / 12);
        graphics.strokePath();
      }
    } else {
      graphics.lineStyle(1, color, 0.8).strokeCircle(zone.x, zone.y, zone.radius - 6);
    }
    graphics.lineStyle(2, color, 1);
    graphics.lineBetween(zone.x - 7, zone.y - 7, zone.x + 7, zone.y + 7);
    graphics.lineBetween(zone.x - 7, zone.y + 7, zone.x + 7, zone.y - 7);
  }
}
