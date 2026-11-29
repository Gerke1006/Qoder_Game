import * as Phaser from 'phaser';
import { AssetKeys } from '../types';

/**
 * 世界纹理生成器。
 *
 * 为敌人、弹体、粒子和背景生成纹理，并为主角提供资源加载失败时的备用形象。
 * 保留预加载成功的角色贴图，之后场景只引用 key。
 */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Draw = (g: Phaser.GameObjects.Graphics) => void;

function bake(scene: Phaser.Scene, key: string, w: number, h: number, draw: Draw): void {
  if (scene.textures.exists(key)) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  draw(g);
  g.generateTexture(key, w, h);
  g.destroy();
}

function slime(g: Phaser.GameObjects.Graphics, size: number, body: number, dark: number, angry: boolean): void {
  const c = size / 2;
  const r = size * 0.42;
  g.fillStyle(dark, 1);
  g.fillEllipse(c, c + size * 0.06, r * 2 + 4, r * 1.7 + 4);
  g.fillStyle(body, 1);
  g.fillEllipse(c, c + size * 0.04, r * 2, r * 1.7);
  g.fillStyle(0xffffff, 0.28);
  g.fillEllipse(c - r * 0.4, c - r * 0.45, r * 0.7, r * 0.42);
  const eyeY = c - size * 0.02;
  const eyeDx = size * 0.15;
  g.fillStyle(0xffffff, 1);
  g.fillCircle(c - eyeDx, eyeY, size * 0.09);
  g.fillCircle(c + eyeDx, eyeY, size * 0.09);
  g.fillStyle(0x1d1410, 1);
  g.fillCircle(c - eyeDx - size * 0.02, eyeY, size * 0.045);
  g.fillCircle(c + eyeDx - size * 0.02, eyeY, size * 0.045);
  if (angry) {
    g.lineStyle(size * 0.05, dark, 1);
    g.lineBetween(c - eyeDx - size * 0.1, eyeY - size * 0.14, c - eyeDx + size * 0.08, eyeY - size * 0.06);
    g.lineBetween(c + eyeDx + size * 0.1, eyeY - size * 0.14, c + eyeDx - size * 0.08, eyeY - size * 0.06);
  }
  g.lineStyle(size * 0.04, dark, 1);
  g.beginPath();
  g.arc(c, c + size * 0.16, size * 0.12, 0.15 * Math.PI, 0.85 * Math.PI);
  g.strokePath();
}

export function createWorldTextures(scene: Phaser.Scene): void {
  const rand = mulberry32(20261120);

  bake(scene, AssetKeys.Ground, 256, 256, (g) => {
    g.fillStyle(0x2c4522, 1);
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const r = 6 + rand() * 22;
      g.fillStyle(rand() > 0.5 ? 0x33512a : 0x273d1e, 0.5);
      g.fillEllipse(x, y, r * 2, r);
    }
    g.lineStyle(2, 0x3d5c30, 0.7);
    for (let i = 0; i < 70; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      g.lineBetween(x, y, x + (rand() - 0.5) * 6, y - 4 - rand() * 5);
    }
    for (let i = 0; i < 14; i++) {
      g.fillStyle(0x4a6b38, 0.6);
      g.fillCircle(rand() * 256, rand() * 256, 1.6);
    }
  });

  bake(scene, AssetKeys.Player, 88, 110, (g) => {
    g.fillStyle(0xffd66d, 1);
    g.fillRoundedRect(23, 69, 42, 29, 12);
    g.fillRoundedRect(25, 93, 16, 13, 5);
    g.fillRoundedRect(47, 93, 16, 13, 5);
    g.fillStyle(0xf58c35, 1);
    g.fillRoundedRect(21, 82, 46, 18, 6);
    g.fillStyle(0xffd66d, 1);
    g.fillCircle(16, 32, 7);
    g.fillCircle(72, 32, 7);
    g.fillEllipse(44, 48, 67, 59);
    g.fillStyle(0xffa044, 1);
    g.fillEllipse(44, 58, 55, 33);
    g.fillStyle(0xffffff, 1);
    g.fillEllipse(30, 40, 11, 13);
    g.fillEllipse(58, 40, 11, 13);
    g.fillStyle(0x17212b, 1);
    g.fillEllipse(31, 41, 7, 9);
    g.fillEllipse(57, 41, 7, 9);
    g.lineStyle(1.5, 0x6d3b20, 1);
    g.beginPath();
    g.arc(44, 61, 7, 0.15 * Math.PI, 0.85 * Math.PI);
    g.strokePath();
    g.fillStyle(0xffa02f, 1);
    g.fillRoundedRect(33, 11, 22, 14, 6);
    g.fillStyle(0x63843c, 1);
    g.fillEllipse(49, 9, 8, 12);
  });

  bake(scene, AssetKeys.EnemyGrunt, 48, 48, (g) => slime(g, 48, 0x6fae4e, 0x3c6b2a, false));
  bake(scene, AssetKeys.EnemyRunner, 40, 40, (g) => {
    slime(g, 40, 0x3fb8af, 0x1f7a74, false);
    g.lineStyle(3, 0xbfeee9, 0.8);
    g.lineBetween(2, 14, 10, 14);
    g.lineBetween(0, 22, 9, 22);
    g.lineBetween(3, 30, 10, 30);
  });
  bake(scene, AssetKeys.Boss, 112, 112, (g) => {
    slime(g, 112, 0x9b4fd6, 0x5c2a86, true);
    g.fillStyle(0xf0b429, 1);
    g.fillTriangle(34, 26, 46, 26, 40, 10);
    g.fillTriangle(50, 24, 62, 24, 56, 6);
    g.fillTriangle(66, 26, 78, 26, 72, 10);
    g.fillRect(34, 22, 44, 8);
    g.fillStyle(0xe04a3a, 1);
    g.fillCircle(56, 26, 3);
  });

  for (const key of [AssetKeys.PlayerBody, AssetKeys.PlayerBodySide, AssetKeys.PlayerBodyBack]) {
    if (scene.textures.exists(key)) continue;
    const canvas = scene.textures.createCanvas(key, 88, 110);
    if (canvas) {
      canvas.getContext().drawImage(scene.textures.get(AssetKeys.Player).getSourceImage() as HTMLImageElement, 0, 0, 88, 110);
      canvas.refresh();
    }
  }
  bake(scene, AssetKeys.PlayerArm, 144, 76, (g) => {
    g.fillStyle(0xffd66d, 1);
    g.fillRoundedRect(8, 10, 128, 56, 28);
  });
  bake(scene, AssetKeys.Projectile, 32, 32, (g) => {
    g.fillStyle(0xf48b27, 1);
    g.fillEllipse(16, 19, 26, 24);
    g.fillStyle(0xffb448, 1);
    g.fillEllipse(13, 16, 17, 15);
    g.fillStyle(0x6f943e, 1);
    g.fillEllipse(21, 5, 12, 6);
  });
  bake(scene, AssetKeys.Arrow, 96, 24, (g) => {
    g.lineStyle(6, 0x49301b).lineBetween(12, 12, 76, 12);
    g.lineStyle(3, 0xe1ba77).lineBetween(12, 11, 76, 11);
    g.fillStyle(0xe8eee8).fillTriangle(73, 2, 94, 12, 73, 22);
    g.fillStyle(0x879c91).fillTriangle(73, 12, 94, 12, 73, 22);
    g.fillStyle(0x679f53).fillTriangle(4, 1, 24, 10, 11, 10);
    g.fillStyle(0x4b7c3c).fillTriangle(4, 23, 24, 14, 11, 14);
  });

  bake(scene, AssetKeys.CardFill, 64, 64, (g) => {
    g.fillStyle(0xf3e2c0, 1);
    g.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 60; i++) {
      g.fillStyle(rand() > 0.5 ? 0xe8d3a8 : 0xf8ecd2, 0.5);
      g.fillCircle(rand() * 64, rand() * 64, 1 + rand() * 2);
    }
  });

  bake(scene, AssetKeys.Leaf, 18, 18, (g) => {
    g.fillStyle(0x6fae4e, 1);
    g.fillEllipse(9, 9, 16, 8);
    g.lineStyle(1.5, 0x3c6b2a, 1);
    g.lineBetween(2, 9, 16, 9);
  });

  bake(scene, AssetKeys.Spark, 24, 24, (g) => {
    g.fillStyle(0xffffff, 0.18);
    g.fillCircle(12, 12, 12);
    g.fillStyle(0xffffff, 0.4);
    g.fillCircle(12, 12, 8);
    g.fillStyle(0xffffff, 0.9);
    g.fillCircle(12, 12, 4);
  });

  const vignette = scene.textures.createCanvas('tex-vignette', 960, 540);
  if (vignette) {
    const ctx = vignette.getContext();
    const grad = ctx.createRadialGradient(480, 270, 180, 480, 270, 560);
    grad.addColorStop(0, 'rgba(8,14,6,0)');
    grad.addColorStop(1, 'rgba(8,14,6,0.62)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 960, 540);
    vignette.refresh();
  }
}
