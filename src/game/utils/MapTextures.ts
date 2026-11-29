import * as Phaser from 'phaser';
import { ARENA } from '../data/PlayerConfig';
import type { MapId } from '../types';

export const mapDetailKey = (id: MapId) => `map-detail-${id}`;
export const mapVignetteKey = (id: MapId) => `map-arena-vignette-${id}`;

export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mulberry32(seed: number): () => number {
  return seededRandom(seed);
}

function bake(scene: Phaser.Scene, key: string, size: number, draw: (g: Phaser.GameObjects.Graphics, rand: () => number) => void): void {
  if (scene.textures.exists(key)) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  draw(g, mulberry32(size * 7919 + key.length * 104729));
  g.generateTexture(key, size, size);
  g.destroy();
}

function canvasTexture(scene: Phaser.Scene, key: string, draw: (ctx: CanvasRenderingContext2D) => void): void {
  if (scene.textures.exists(key)) return;
  const texture = scene.textures.createCanvas(key, 960, 540);
  if (!texture) return;
  const ctx = texture.getContext();
  ctx.clearRect(0, 0, 960, 540);
  draw(ctx);
  texture.refresh();
}

function rgba(color: number, alpha: number): string {
  return `rgba(${(color >> 16) & 255}, ${(color >> 8) & 255}, ${color & 255}, ${alpha})`;
}

function drawForestDetail(g: Phaser.GameObjects.Graphics, rand: () => number): void {
  const moss = [0x315a28, 0x27451f, 0x477b35, 0x608a43, 0x1f3a18];
  for (let i = 0; i < 42; i++) {
    const width = 20 + rand() * 70;
    g.fillStyle(moss[Math.floor(rand() * moss.length)], 0.08 + rand() * 0.13);
    g.fillEllipse(rand() * 256, rand() * 256, width, width * (0.3 + rand() * 0.36));
  }
  for (let i = 0; i < 180; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    g.lineStyle(1, rand() > 0.5 ? 0x7fb860 : 0x2f5325, 0.12 + rand() * 0.12);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rand() - 0.5) * 6, y - 4 - rand() * 9);
    g.strokePath();
  }
  for (let i = 0; i < 16; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const dir = rand() > 0.5 ? 1 : -1;
    const len = 8 + rand() * 12;
    g.lineStyle(1, 0x4f7a35, 0.16 + rand() * 0.1);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + dir * len, y - len * 0.6);
    g.strokePath();
    for (let k = 1; k <= 4; k++) {
      const fx = x + dir * len * (k / 4);
      const fy = y - len * 0.6 * (k / 4);
      g.beginPath();
      g.moveTo(fx, fy);
      g.lineTo(fx + dir * 3, fy - 3);
      g.strokePath();
    }
  }
  for (let i = 0; i < 12; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    g.fillStyle(0x6d7366, 0.13 + rand() * 0.08);
    g.fillEllipse(x, y, 7 + rand() * 13, 4 + rand() * 7);
    g.fillStyle(0xa8b39b, 0.08 + rand() * 0.06);
    g.fillEllipse(x - 1, y - 1, 4 + rand() * 6, 2 + rand() * 3);
  }
  for (let i = 0; i < 11; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const petal = rand() > 0.5 ? 0xe8e0d0 : 0xd76b8a;
    g.fillStyle(petal, 0.14 + rand() * 0.1);
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2;
      g.fillCircle(x + Math.cos(a) * 2, y + Math.sin(a) * 2, 1.4);
    }
    g.fillStyle(0xf0c14b, 0.18);
    g.fillCircle(x, y, 1.1);
  }
  for (let i = 0; i < 8; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    g.fillStyle(0xd8c7a0, 0.12 + rand() * 0.08);
    g.fillCircle(x, y, 2 + rand() * 3);
    g.fillStyle(0x8f623d, 0.1 + rand() * 0.06);
    g.fillRect(x - 0.8, y + 1, 1.6, 4);
  }
}

function drawVolcanoDetail(g: Phaser.GameObjects.Graphics, rand: () => number): void {
  const basalt = [0x352a28, 0x503b33, 0x221c1d, 0x694a39, 0x181110];
  for (let i = 0; i < 34; i++) {
    const width = 26 + rand() * 74;
    g.fillStyle(basalt[Math.floor(rand() * basalt.length)], 0.08 + rand() * 0.12);
    g.fillEllipse(rand() * 256, rand() * 256, width, width * (0.24 + rand() * 0.32));
  }
  for (let i = 0; i < 22; i++) {
    let x = rand() * 256;
    let y = rand() * 256;
    g.lineStyle(1, 0x120d0c, 0.16 + rand() * 0.12);
    g.beginPath();
    g.moveTo(x, y);
    for (let segment = 0; segment < 4; segment++) {
      x += (rand() - 0.5) * 34;
      y += (rand() - 0.5) * 22;
      g.lineTo(x, y);
    }
    g.strokePath();
  }
  for (let i = 0; i < 11; i++) {
    let x = rand() * 256;
    let y = rand() * 256;
    const points: Array<[number, number]> = [[x, y]];
    for (let segment = 0; segment < 5; segment++) {
      x += (rand() - 0.5) * 42;
      y += (rand() - 0.5) * 28;
      points.push([x, y]);
    }
    g.lineStyle(3, 0x1a0f0d, 0.22);
    g.beginPath();
    g.moveTo(points[0][0], points[0][1]);
    for (const point of points) g.lineTo(point[0], point[1]);
    g.strokePath();
    g.lineStyle(1, 0xff7a3a, 0.2 + rand() * 0.16);
    g.beginPath();
    g.moveTo(points[0][0], points[0][1]);
    for (const point of points) g.lineTo(point[0], point[1]);
    g.strokePath();
  }
  for (let i = 0; i < 16; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const s = 3 + rand() * 7;
    g.fillStyle(0x1c1517, 0.16 + rand() * 0.1);
    g.fillTriangle(x, y - s, x + s * 0.6, y + s * 0.5, x - s * 0.5, y + s * 0.4);
    g.lineStyle(1, 0x6b5560, 0.1 + rand() * 0.08);
    g.strokeTriangle(x, y - s, x + s * 0.6, y + s * 0.5, x - s * 0.5, y + s * 0.4);
  }
  for (let i = 0; i < 80; i++) {
    g.fillStyle(0xff8a42, 0.05 + rand() * 0.09);
    g.fillCircle(rand() * 256, rand() * 256, 0.7 + rand() * 2.1);
  }
  for (let i = 0; i < 54; i++) {
    g.fillStyle(0xc9b6a5, 0.05 + rand() * 0.07);
    g.fillCircle(rand() * 256, rand() * 256, 0.5 + rand() * 1.3);
  }
}

function drawPolarDetail(g: Phaser.GameObjects.Graphics, rand: () => number): void {
  const snow = [0xf7fbff, 0xdceaf7, 0xbdd5e8, 0x9dc0d8];
  for (let i = 0; i < 38; i++) {
    const width = 24 + rand() * 78;
    g.fillStyle(snow[Math.floor(rand() * snow.length)], 0.07 + rand() * 0.12);
    g.fillEllipse(rand() * 256, rand() * 256, width, width * (0.22 + rand() * 0.36));
  }
  for (let i = 0; i < 22; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const w = 16 + rand() * 42;
    g.lineStyle(1, 0xffffff, 0.08 + rand() * 0.08);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + w, y - 2 - rand() * 4);
    g.strokePath();
    g.lineStyle(1, 0x9dc0d8, 0.06 + rand() * 0.06);
    g.beginPath();
    g.moveTo(x, y + 2);
    g.lineTo(x + w, y);
    g.strokePath();
  }
  for (let i = 0; i < 16; i++) {
    let x = rand() * 256;
    let y = rand() * 256;
    g.lineStyle(1, 0x82b8d9, 0.1 + rand() * 0.12);
    g.beginPath();
    g.moveTo(x, y);
    for (let segment = 0; segment < 3; segment++) {
      x += (rand() - 0.5) * 38;
      y += (rand() - 0.5) * 20;
      g.lineTo(x, y);
    }
    g.strokePath();
  }
  for (let i = 0; i < 7; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const w = 14 + rand() * 26;
    const h = w * (0.4 + rand() * 0.3);
    g.fillStyle(0xbfe6f7, 0.1 + rand() * 0.08);
    g.fillEllipse(x, y, w, h);
    g.lineStyle(1, 0xffffff, 0.1 + rand() * 0.08);
    g.strokeEllipse(x, y, w, h);
  }
  for (let i = 0; i < 92; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    g.fillStyle(0xffffff, 0.08 + rand() * 0.1);
    g.fillCircle(x, y, 0.6 + rand() * 1.6);
  }
  for (let i = 0; i < 12; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    g.fillStyle(0x6c94ad, 0.07 + rand() * 0.06);
    g.fillEllipse(x, y, 10 + rand() * 22, 3 + rand() * 7);
  }
}

function drawArenaVignette(ctx: CanvasRenderingContext2D, tint: number, edge: number): void {
  const centerX = (ARENA.left + ARENA.right) / 2;
  const centerY = (ARENA.top + ARENA.bottom) / 2;
  const radial = ctx.createRadialGradient(centerX, centerY, 95, centerX, centerY, 505);
  radial.addColorStop(0, rgba(tint, 0));
  radial.addColorStop(0.42, rgba(tint, 0.03));
  radial.addColorStop(0.78, rgba(edge, 0.18));
  radial.addColorStop(1, rgba(edge, 0.46));
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, 960, 540);

  const top = ctx.createLinearGradient(0, ARENA.top, 0, ARENA.top + 54);
  top.addColorStop(0, rgba(edge, 0.3));
  top.addColorStop(1, rgba(edge, 0));
  ctx.fillStyle = top;
  ctx.fillRect(ARENA.left, ARENA.top, ARENA.right - ARENA.left, 54);

  const bottom = ctx.createLinearGradient(0, ARENA.bottom - 44, 0, ARENA.bottom);
  bottom.addColorStop(0, rgba(edge, 0));
  bottom.addColorStop(1, rgba(edge, 0.26));
  ctx.fillStyle = bottom;
  ctx.fillRect(ARENA.left, ARENA.bottom - 44, ARENA.right - ARENA.left, 44);
}

export function ensureMapTextures(scene: Phaser.Scene, mapId: MapId): void {
  const detail = mapDetailKey(mapId);
  if (mapId === 'forest') bake(scene, detail, 256, drawForestDetail);
  else if (mapId === 'volcano') bake(scene, detail, 256, drawVolcanoDetail);
  else bake(scene, detail, 256, drawPolarDetail);

  const vignette = mapVignetteKey(mapId);
  const palette = mapId === 'forest'
    ? { tint: 0x15230f, edge: 0x071007 }
    : mapId === 'volcano'
      ? { tint: 0x2a140c, edge: 0x120605 }
      : { tint: 0x102736, edge: 0x061018 };
  canvasTexture(scene, vignette, ctx => drawArenaVignette(ctx, palette.tint, palette.edge));
}
