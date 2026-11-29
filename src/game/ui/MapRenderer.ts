import * as Phaser from 'phaser';
import { MAP_CONFIGS, mapAssets, type MapConfig } from '../data/MapConfig';
import { ARENA } from '../data/PlayerConfig';
import type { EnvironmentSystem, EnvironmentZone } from '../systems/EnvironmentSystem';
import { DESIGN_SIZE, MapKeys, type MapId } from '../types';
import { ensureMapTextures, mapDetailKey, mapVignetteKey, seededRandom } from '../utils/MapTextures';

/** 仅表现：危险边界与状态直接取自环境系统，用纯图形（非文字）传达，减少动态模式也完整显示。 */
export class MapRenderer {
  private readonly background: Phaser.GameObjects.Image;
  private readonly shade: Phaser.GameObjects.Rectangle;
  private readonly root: Phaser.GameObjects.Container;
  private readonly detail: Phaser.GameObjects.TileSprite;
  private readonly vignette: Phaser.GameObjects.Image;
  private readonly decor: Phaser.GameObjects.Graphics;
  private readonly graphics: Phaser.GameObjects.Graphics;
  private readonly frame: Phaser.GameObjects.Graphics;
  private readonly clip: Phaser.GameObjects.Graphics;
  private readonly mask: Phaser.Display.Masks.GeometryMask;
  private readonly thorns: Phaser.GameObjects.Image[] = [];
  private destroyed = false;

  constructor(private readonly scene: Phaser.Scene, readonly mapId: MapId) {
    // 缺失正式素材必须进入明确的错误路径，不能让 Phaser 的 missing 纹理冒充地图。
    const missing = mapAssets(mapId).filter(asset => !scene.textures.exists(asset.key));
    if (missing.length) throw new Error(`地图资源未就绪：${missing.map(asset => asset.file).join(', ')}`);

    const map = MAP_CONFIGS[mapId];
    const { width, height } = DESIGN_SIZE;
    ensureMapTextures(scene, mapId);
    this.background = scene.add.image(width / 2, height / 2, map.texture).setDepth(-30).setName(map.texture);
    this.background.setScale(Math.max(width / this.background.width, height / this.background.height));
    this.shade = scene.add.rectangle(width / 2, height / 2, width, height, 0x0b141d, 0.08).setDepth(-28);

    this.root = scene.add.container(0, 0).setDepth(-20).setName(`map-world-${mapId}`);
    this.clip = scene.make.graphics({ x: 0, y: 0 }, false);
    this.clip.fillStyle(0xffffff).fillRect(ARENA.left, ARENA.top, ARENA.right - ARENA.left, ARENA.bottom - ARENA.top);
    this.mask = this.clip.createGeometryMask();
    this.root.setMask(this.mask);

    this.detail = scene.add.tileSprite(width / 2, height / 2, width, height, mapDetailKey(mapId))
      .setAlpha(mapId === 'polar' ? 0.18 : 0.12);
    this.vignette = scene.add.image(width / 2, height / 2, mapVignetteKey(mapId)).setAlpha(0.28);
    this.decor = scene.add.graphics();
    this.graphics = scene.add.graphics();
    this.root.add([this.detail, this.vignette, this.decor, this.graphics]);

    this.drawStaticDecor(map);
    this.frame = scene.add.graphics().setDepth(-18).setName(`map-frame-${mapId}`);
    this.drawArenaFrame(map.accent, map.id);

    for (const fire of map.campfires) this.addLandmark(fire.x, fire.y, MapKeys.Campfire, 56, 64);
    for (const vent of map.vents) this.addLandmark(vent.x, vent.y, MapKeys.Vent, 78, 70);
    for (const thorn of map.thorns) {
      this.thorns.push(this.addLandmark(thorn.x, thorn.y, MapKeys.Thorns, thorn.radius * 1.55, thorn.radius * 1.55));
    }
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy, this);
  }

  update(environment: EnvironmentSystem): void {
    if (this.destroyed) return;
    if (environment.mapId !== this.mapId) throw new Error('MapRenderer 与 EnvironmentSystem 的地图不一致');
    const graphics = this.graphics.clear();
    const phase = environment.phase;

    if (this.mapId === 'polar') {
      this.drawPolarOverlay(graphics, phase);
      for (const zone of environment.zones) {
        if (zone.kind === 'campfire') this.drawCampfireSafe(graphics, zone);
      }
    } else {
      this.thorns.forEach(thorn => thorn.setAlpha(phase === 'active' ? 1 : phase === 'warning' ? 0.78 : 0.45));
      environment.zones.forEach(zone => {
        if (phase === 'calm') this.drawCalmMarker(graphics, zone);
        else this.drawDanger(graphics, zone, phase === 'warning');
      });
    }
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
    this.frame.destroy();
  }

  private addLandmark(x: number, y: number, key: string, width: number, height: number): Phaser.GameObjects.Image {
    const image = this.scene.add.image(x, y, key).setName(key);
    image.setScale(Math.min(width / image.width, height / image.height));
    this.root.add(image);
    return image;
  }

  private drawStaticDecor(map: MapConfig): void {
    const g = this.decor;
    const rand = seededRandom(map.id === 'forest' ? 20261128 : map.id === 'volcano' ? 20261129 : 20261130);
    const arenaWidth = ARENA.right - ARENA.left;
    const arenaHeight = ARENA.bottom - ARENA.top;
    const clear = [
      ...map.thorns.map(thorn => ({ x: thorn.x, y: thorn.y, r: thorn.radius + 26 })),
      ...map.vents.map(vent => ({ x: vent.x, y: vent.y, r: 64 })),
      ...map.campfires.map(fire => ({ x: fire.x, y: fire.y, r: fire.radius + 6 }))
    ];
    const blocked = (px: number, py: number) =>
      clear.some(zone => Phaser.Math.Distance.Between(px, py, zone.x, zone.y) < zone.r);

    for (let i = 0; i < 84; i++) {
      const edge = Math.floor(rand() * 4);
      const x = edge === 0 ? ARENA.left + rand() * 26 : edge === 1 ? ARENA.right - rand() * 26 : ARENA.left + rand() * arenaWidth;
      const y = edge === 2 ? ARENA.top + rand() * 20 : edge === 3 ? ARENA.bottom - rand() * 20 : ARENA.top + rand() * arenaHeight;
      const size = 4 + rand() * 13;
      if (map.id === 'forest') {
        g.fillStyle(0x315626, 0.12 + rand() * 0.1);
        g.fillEllipse(x, y, size * 1.7, size);
        g.lineStyle(1, 0x79a75f, 0.12 + rand() * 0.08);
        g.lineBetween(x, y + size * 0.35, x + (rand() - 0.5) * 8, y - size * 0.45);
      } else if (map.id === 'volcano') {
        g.fillStyle(0x251a19, 0.14 + rand() * 0.1);
        g.fillEllipse(x, y, size * 1.5, size * 0.72);
        g.fillStyle(0xff8844, 0.04 + rand() * 0.08);
        g.fillCircle(x + (rand() - 0.5) * 10, y + (rand() - 0.5) * 8, 0.8 + rand() * 2);
      } else {
        g.fillStyle(0xeef8ff, 0.1 + rand() * 0.12);
        g.fillEllipse(x, y, size * 1.8, size * 0.6);
        g.lineStyle(1, 0x87b8d8, 0.08 + rand() * 0.08);
        g.lineBetween(x - size * 0.6, y, x + size * 0.6, y - 1 - rand() * 3);
      }
    }

    for (let i = 0; i < 52; i++) {
      const x = ARENA.left + 10 + rand() * (arenaWidth - 20);
      const y = ARENA.top + 10 + rand() * (arenaHeight - 20);
      if (blocked(x, y)) continue;
      this.drawProp(g, map.id, x, y, 9 + rand() * 13, rand);
    }

    for (const thorn of map.thorns) {
      g.fillStyle(0x172512, 0.22);
      g.fillEllipse(thorn.x, thorn.y + thorn.radius * 0.42, thorn.radius * 1.32, thorn.radius * 0.38);
      for (let i = 0; i < 26; i++) {
        const angle = rand() * Math.PI * 2;
        const distance = thorn.radius + 4 + rand() * 20;
        const x = thorn.x + Math.cos(angle) * distance;
        const y = thorn.y + Math.sin(angle) * distance;
        g.fillStyle(0x52853b, 0.1 + rand() * 0.13);
        g.fillEllipse(x, y, 5 + rand() * 10, 2 + rand() * 5);
        g.lineStyle(1, 0x7fb860, 0.08 + rand() * 0.08);
        g.lineBetween(x, y, x + (rand() - 0.5) * 12, y + (rand() - 0.5) * 8);
      }
    }

    for (const vent of map.vents) {
      g.fillStyle(0x150d0c, 0.3);
      g.fillEllipse(vent.x, vent.y + 18, 94, 34);
      g.lineStyle(2, 0x55372f, 0.56);
      g.strokeCircle(vent.x, vent.y, 36);
      g.lineStyle(1, 0xff9a55, 0.18);
      g.strokeCircle(vent.x, vent.y, 44);
      for (let i = 0; i < 14; i++) {
        const angle = i * Math.PI / 7 + rand() * 0.2;
        const inner = 22 + rand() * 6;
        const outer = 54 + rand() * 18;
        g.lineStyle(1 + rand(), 0x140b0a, 0.22 + rand() * 0.18);
        g.lineBetween(vent.x + Math.cos(angle) * inner, vent.y + Math.sin(angle) * inner,
          vent.x + Math.cos(angle) * outer, vent.y + Math.sin(angle) * outer);
        g.fillStyle(0xff8a42, 0.08 + rand() * 0.12);
        g.fillCircle(vent.x + Math.cos(angle) * (outer + 4), vent.y + Math.sin(angle) * (outer + 4), 0.8 + rand() * 2.2);
      }
    }

    for (const fire of map.campfires) {
      g.fillStyle(0xdceaf7, 0.16);
      g.fillEllipse(fire.x, fire.y + 19, fire.radius * 1.28, fire.radius * 0.52);
      g.lineStyle(5, 0x694631, 0.55);
      g.lineBetween(fire.x - 21, fire.y + 18, fire.x + 19, fire.y + 12);
      g.lineBetween(fire.x - 17, fire.y + 22, fire.x + 22, fire.y + 16);
      for (let i = 0; i < 12; i++) {
        const angle = i * Math.PI / 6 + rand() * 0.16;
        const x = fire.x + Math.cos(angle) * 30;
        const y = fire.y + Math.sin(angle) * 22;
        g.fillStyle(0x7d848d, 0.24 + rand() * 0.14);
        g.fillEllipse(x, y, 10 + rand() * 7, 6 + rand() * 4);
        g.fillStyle(0xc9d7e5, 0.1 + rand() * 0.08);
        g.fillEllipse(x - 1, y - 1, 5 + rand() * 4, 3 + rand() * 2);
      }
    }
  }

  private drawProp(g: Phaser.GameObjects.Graphics, id: MapId, x: number, y: number, s: number, rand: () => number): void {
    if (id === 'forest') {
      const kind = Math.floor(rand() * 6);
      if (kind === 0) {
        g.fillStyle(0x3a2a1c, 0.5);
        g.fillRect(x - 2, y, 4, s * 0.5);
        const canopy = [0x274a1d, 0x3f6d2e, 0x2f5a24];
        for (let k = 0; k < 3; k++) {
          g.fillStyle(canopy[k], 0.6);
          g.fillCircle(x + (rand() - 0.5) * s * 0.5, y - s * 0.3 - k * s * 0.16, s * (0.5 - k * 0.11));
        }
        g.fillStyle(0x84bd63, 0.3);
        g.fillCircle(x - s * 0.2, y - s * 0.62, s * 0.2);
      } else if (kind === 1) {
        for (let k = 0; k < 3; k++) {
          g.fillStyle(0x2f5a24, 0.55);
          g.fillEllipse(x + (k - 1) * s * 0.4, y - rand() * 2, s * 0.5, s * 0.34);
        }
        g.fillStyle(0x608a43, 0.32);
        g.fillEllipse(x, y - s * 0.2, s * 0.4, s * 0.2);
      } else if (kind === 2) {
        g.fillStyle(0x4a3524, 0.55);
        g.fillRoundedRect(x - s * 0.6, y - 3, s * 1.2, 7, 3);
        g.fillStyle(0x6b4e33, 0.5);
        g.fillEllipse(x - s * 0.6, y + 0.5, 6, 8);
        g.lineStyle(1, 0x2f2016, 0.4);
        g.strokeEllipse(x - s * 0.6, y + 0.5, 3, 5);
      } else if (kind === 3) {
        for (let k = 0; k < 3; k++) {
          const sx = x + (k - 1) * s * 0.4;
          const sy = y + (rand() - 0.5) * 3;
          g.fillStyle(0x6d7366, 0.6);
          g.fillEllipse(sx, sy, s * 0.42, s * 0.3);
          g.fillStyle(0xa8b39b, 0.35);
          g.fillEllipse(sx - 1, sy - 1, s * 0.2, s * 0.14);
        }
      } else if (kind === 4) {
        for (let k = 0; k < 3; k++) {
          const sx = x + (k - 1) * s * 0.35;
          g.fillStyle(0xe8dcc0, 0.5);
          g.fillRect(sx - 1, y - 3, 2, 4);
          g.fillStyle(0xb5502f, 0.58);
          g.fillEllipse(sx, y - 4, s * 0.3, s * 0.2);
        }
      } else {
        g.lineStyle(1, 0x4f7a35, 0.52);
        for (let k = 0; k < 5; k++) {
          const a = -Math.PI / 2 + (k - 2) * 0.42;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + Math.cos(a) * s * 0.85, y + Math.sin(a) * s * 0.85);
          g.strokePath();
        }
      }
    } else if (id === 'volcano') {
      const kind = Math.floor(rand() * 5);
      if (kind === 0) {
        g.fillStyle(0x241a1a, 0.72);
        g.fillRect(x - s * 0.28, y - s * 0.8, s * 0.56, s * 0.9);
        g.fillStyle(0x3a2a26, 0.6);
        g.fillEllipse(x, y - s * 0.8, s * 0.56, s * 0.24);
        g.lineStyle(1, 0x6b5560, 0.3);
        g.lineBetween(x - s * 0.28, y - s * 0.7, x - s * 0.28, y + s * 0.1);
      } else if (kind === 1) {
        g.fillStyle(0x181113, 0.74);
        g.fillTriangle(x, y - s, x + s * 0.35, y + s * 0.2, x - s * 0.35, y + s * 0.2);
        g.lineStyle(1, 0x7a6470, 0.3);
        g.lineBetween(x, y - s, x - s * 0.1, y + s * 0.2);
      } else if (kind === 2) {
        g.fillStyle(0x2a1d1a, 0.62);
        g.fillTriangle(x - s * 0.6, y + s * 0.2, x + s * 0.6, y + s * 0.2, x, y - s * 0.5);
        g.fillStyle(0xff7a3a, 0.55);
        g.fillCircle(x, y - s * 0.4, s * 0.16);
      } else if (kind === 3) {
        g.lineStyle(2, 0x1a0f0d, 0.42);
        g.beginPath();
        g.moveTo(x - s * 0.5, y);
        g.lineTo(x, y - s * 0.2);
        g.lineTo(x + s * 0.5, y + s * 0.1);
        g.strokePath();
        g.lineStyle(1, 0xff8a42, 0.62);
        g.beginPath();
        g.moveTo(x - s * 0.5, y);
        g.lineTo(x, y - s * 0.2);
        g.lineTo(x + s * 0.5, y + s * 0.1);
        g.strokePath();
      } else {
        g.fillStyle(0x3a2f2b, 0.42);
        g.fillEllipse(x, y, s * 0.9, s * 0.4);
      }
    } else {
      const kind = Math.floor(rand() * 5);
      if (kind === 0) {
        g.fillStyle(0x3a5a4a, 0.62);
        for (let k = 0; k < 3; k++) {
          const w = s * (0.7 - k * 0.16);
          const ty = y - k * s * 0.4;
          g.fillTriangle(x - w, ty, x + w, ty, x, ty - s * 0.55);
        }
        g.fillStyle(0xeef8ff, 0.5);
        for (let k = 0; k < 3; k++) {
          const w = s * (0.7 - k * 0.16);
          const ty = y - k * s * 0.4;
          g.fillTriangle(x - w * 0.6, ty, x + w * 0.6, ty, x, ty - s * 0.3);
        }
        g.fillStyle(0x4a3524, 0.5);
        g.fillRect(x - 1.5, y, 3, s * 0.25);
      } else if (kind === 1) {
        g.fillStyle(0xbfe6f7, 0.55);
        g.fillTriangle(x, y - s, x + s * 0.3, y + s * 0.15, x - s * 0.3, y + s * 0.15);
        g.lineStyle(1, 0xffffff, 0.42);
        g.lineBetween(x, y - s, x - s * 0.08, y + s * 0.15);
      } else if (kind === 2) {
        g.fillStyle(0x9dc0d8, 0.3);
        g.fillEllipse(x, y + 2, s * 1.1, s * 0.4);
        g.fillStyle(0xf7fbff, 0.55);
        g.fillEllipse(x, y, s, s * 0.36);
      } else if (kind === 3) {
        g.fillStyle(0xbfe6f7, 0.35);
        g.fillEllipse(x, y, s * 1.1, s * 0.6);
        g.lineStyle(1, 0xffffff, 0.42);
        g.strokeEllipse(x, y, s * 1.1, s * 0.6);
      } else {
        g.fillStyle(0x6d7366, 0.55);
        g.fillEllipse(x, y, s * 0.7, s * 0.5);
        g.fillStyle(0xdceaf7, 0.42);
        g.fillEllipse(x - s * 0.1, y - s * 0.15, s * 0.4, s * 0.22);
      }
    }
  }

  private drawArenaFrame(accent: number, id: MapId): void {
    const g = this.frame;
    const x = ARENA.left;
    const y = ARENA.top;
    const width = ARENA.right - x;
    const height = ARENA.bottom - y;

    g.fillStyle(0x070d0a, 0.52).fillRoundedRect(x - 8, y - 8, width + 16, height + 16, 8);
    g.lineStyle(2, 0x7a4a2b, 0.52).strokeRoundedRect(x - 8, y - 8, width + 16, height + 16, 8);
    g.lineStyle(1, accent, 0.32).strokeRoundedRect(x - 4, y - 4, width + 8, height + 8, 5);
    g.lineStyle(1, 0xf3e2c0, 0.11).strokeRect(x, y, width, height);

    const corners: Array<[number, number, number, number]> = [
      [x - 4, y - 4, 1, 1], [x + width + 4, y - 4, -1, 1],
      [x - 4, y + height + 4, 1, -1], [x + width + 4, y + height + 4, -1, -1]
    ];
    for (const [cx, cy, dx, dy] of corners) {
      g.lineStyle(2, 0xd4b56a, 0.74);
      g.lineBetween(cx, cy, cx + 24 * dx, cy);
      g.lineBetween(cx, cy, cx, cy + 22 * dy);
      g.fillStyle(0xd4b56a, 0.62);
      g.fillCircle(cx, cy, 2);
    }
    for (const [cx, cy] of corners) {
      g.lineStyle(1, accent, 0.5).strokeCircle(cx, cy, 6);
      g.fillStyle(accent, 0.28).fillCircle(cx, cy, 3);
    }

    const trim = id === 'forest' ? 0x7fb860 : id === 'volcano' ? 0xff8a42 : 0xbfe6f7;
    const studCount = 12;
    for (let i = 1; i < studCount; i++) {
      const px = x + (width / studCount) * i;
      const glow = id === 'volcano' ? 0.5 : 0.34;
      for (const py of [y - 6, y + height + 6]) {
        g.fillStyle(trim, glow);
        g.fillTriangle(px, py - 3, px + 3, py, px, py + 3);
        g.fillTriangle(px, py - 3, px - 3, py, px, py + 3);
        g.fillStyle(0xf3e2c0, 0.18);
        g.fillCircle(px, py, 1);
      }
    }
    if (id === 'polar') {
      g.lineStyle(1, 0xdff6ff, 0.4);
      for (let i = 1; i < studCount; i++) {
        const px = x + (width / studCount) * i;
        g.lineBetween(px, y + 1, px, y + 8 + (i % 2) * 4);
      }
    }
  }

  private drawPolarOverlay(g: Phaser.GameObjects.Graphics, phase: 'calm' | 'warning' | 'active'): void {
    if (phase === 'calm') return;
    const x = ARENA.left;
    const y = ARENA.top;
    const width = ARENA.right - x;
    const height = ARENA.bottom - y;
    const warning = phase === 'warning';

    g.fillStyle(0x9bd8ef, warning ? 0.055 : 0.11).fillRect(x, y, width, height);
    g.lineStyle(1, 0xdff6ff, warning ? 0.08 : 0.14);
    for (let row = 0; row < 11; row++) {
      const yy = y + 18 + row * 28;
      for (let column = 0; column < 16; column++) {
        const offset = (row % 2) * 28;
        const xx = x + 12 + column * 56 + offset;
        g.beginPath();
        g.moveTo(xx, yy);
        g.lineTo(xx + 24, yy - 5);
        g.strokePath();
      }
    }

    for (let inset = 0; inset < 5; inset++) {
      g.lineStyle(1, 0xc9f0ff, 0.06 + inset * 0.025);
      g.strokeRect(x + inset * 3, y + inset * 3, width - inset * 6, height - inset * 6);
    }
  }

  private drawCampfireSafe(g: Phaser.GameObjects.Graphics, zone: EnvironmentZone): void {
    g.fillStyle(0xffd994, 0.12).fillCircle(zone.x, zone.y, zone.radius);
    g.fillStyle(0xffe7b5, 0.1).fillCircle(zone.x, zone.y, zone.radius - 10);
    g.fillStyle(0xff9a42, 0.09).fillCircle(zone.x, zone.y, zone.radius - 26);
    g.lineStyle(2, 0xffd994, 0.88).strokeCircle(zone.x, zone.y, zone.radius);
    g.lineStyle(1, 0xffe7b5, 0.34).strokeCircle(zone.x, zone.y, zone.radius - 14);

    g.lineStyle(1, 0xffd18a, 0.18);
    for (let i = 0; i < 18; i++) {
      const angle = i * Math.PI / 9;
      g.lineBetween(zone.x + Math.cos(angle) * (zone.radius - 10), zone.y + Math.sin(angle) * (zone.radius - 10),
        zone.x + Math.cos(angle) * (zone.radius + 4), zone.y + Math.sin(angle) * (zone.radius + 4));
    }
    g.fillStyle(0xff9a42, 0.22).fillCircle(zone.x, zone.y, 13);
    g.fillStyle(0xffd166, 0.34).fillCircle(zone.x, zone.y, 8);
  }

  private drawCalmMarker(g: Phaser.GameObjects.Graphics, zone: EnvironmentZone): void {
    const accent = MAP_CONFIGS[this.mapId].accent;
    g.lineStyle(1, accent, 0.34).strokeCircle(zone.x, zone.y, zone.radius);
    g.lineStyle(1, accent, 0.16).strokeCircle(zone.x, zone.y, zone.radius - 9);
    g.lineStyle(1, accent, 0.22);
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      g.lineBetween(zone.x + Math.cos(angle) * (zone.radius - 10), zone.y + Math.sin(angle) * (zone.radius - 10),
        zone.x + Math.cos(angle) * (zone.radius + 3), zone.y + Math.sin(angle) * (zone.radius + 3));
    }
  }

  private drawDanger(g: Phaser.GameObjects.Graphics, zone: EnvironmentZone, warning: boolean): void {
    const color = warning ? 0xffd166 : zone.kind === 'thorns' ? 0x9fd66f : 0xff6748;
    this.drawGlow(g, zone, color, warning ? 0.07 : 0.12);

    if (warning) {
      g.fillStyle(color, 0.11).fillCircle(zone.x, zone.y, zone.radius);
      g.lineStyle(2, color, 0.95).strokeCircle(zone.x, zone.y, zone.radius);
      g.lineStyle(2, 0xfff1cc, 0.72);
      for (let segment = 0; segment < 16; segment++) {
        const angle = segment * Math.PI / 8;
        g.beginPath();
        g.arc(zone.x, zone.y, zone.radius - 5, angle, angle + Math.PI / 20);
        g.strokePath();
      }
      g.lineStyle(2, 0xfff1cc, 0.68);
      for (let segment = 0; segment < 12; segment++) {
        const angle = segment * Math.PI / 6;
        const outer = zone.radius - 4;
        const cx = zone.x + Math.cos(angle) * outer;
        const cy = zone.y + Math.sin(angle) * outer;
        g.lineBetween(cx, cy, cx - Math.cos(angle - 0.32) * 11, cy - Math.sin(angle - 0.32) * 11);
        g.lineBetween(cx, cy, cx - Math.cos(angle + 0.32) * 11, cy - Math.sin(angle + 0.32) * 11);
      }
    } else if (zone.kind === 'thorns') {
      g.fillStyle(0x24401d, 0.2).fillCircle(zone.x, zone.y, zone.radius);
      g.fillStyle(0x5d8f45, 0.17).fillCircle(zone.x, zone.y, zone.radius - 10);
      g.fillStyle(0x8dc46a, 0.12).fillCircle(zone.x, zone.y, zone.radius - 22);
      g.lineStyle(3, color, 1).strokeCircle(zone.x, zone.y, zone.radius);
      g.lineStyle(1, 0x4f7a35, 0.72).strokeCircle(zone.x, zone.y, zone.radius - 12);
      g.lineStyle(2, 0x86c066, 0.78);
      for (let i = 0; i < 18; i++) {
        const angle = i * Math.PI / 9;
        g.lineBetween(zone.x + Math.cos(angle) * (zone.radius - 2), zone.y + Math.sin(angle) * (zone.radius - 2),
          zone.x + Math.cos(angle) * (zone.radius - 16), zone.y + Math.sin(angle) * (zone.radius - 16));
      }
      g.lineStyle(2, 0x3f6b2f, 0.46);
      for (let i = 0; i < 6; i++) {
        const start = i * Math.PI / 3;
        g.beginPath();
        g.arc(zone.x, zone.y, zone.radius - 10, start, start + 0.68);
        g.strokePath();
      }
    } else {
      g.fillStyle(0x4a120b, 0.28).fillCircle(zone.x, zone.y, zone.radius);
      g.fillStyle(0xb43b18, 0.25).fillCircle(zone.x, zone.y, zone.radius - 8);
      g.fillStyle(0xff6748, 0.3).fillCircle(zone.x, zone.y, zone.radius - 18);
      g.fillStyle(0xffa65c, 0.32).fillCircle(zone.x, zone.y, zone.radius - 28);
      g.lineStyle(3, color, 1).strokeCircle(zone.x, zone.y, zone.radius);
      g.lineStyle(1, 0xffd166, 0.62).strokeCircle(zone.x, zone.y, zone.radius - 14);
      g.lineStyle(2, 0xff8a42, 0.45);
      for (let i = 0; i < 8; i++) {
        const angle = i * Math.PI / 4;
        g.lineBetween(zone.x + Math.cos(angle) * 8, zone.y + Math.sin(angle) * 8,
          zone.x + Math.cos(angle) * (zone.radius - 3), zone.y + Math.sin(angle) * (zone.radius - 3));
      }
      g.fillStyle(0xffd166, 0.45).fillCircle(zone.x, zone.y, 9);
    }

    g.lineStyle(2, warning ? 0xfff1cc : color, 0.92);
    g.lineBetween(zone.x - 7, zone.y - 7, zone.x + 7, zone.y + 7);
    g.lineBetween(zone.x - 7, zone.y + 7, zone.x + 7, zone.y - 7);
  }

  private drawGlow(g: Phaser.GameObjects.Graphics, zone: EnvironmentZone, color: number, alpha: number): void {
    for (let layer = 5; layer >= 1; layer--) {
      g.fillStyle(color, alpha * (1 - layer / 6)).fillCircle(zone.x, zone.y, zone.radius + layer * 7);
    }
  }
}
