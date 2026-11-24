import type { EnemyType, Vec2 } from '../types';
import { WAVE_CONFIGS } from '../data/WaveConfig';
import { ARENA } from '../data/PlayerConfig';

export function getBreakMs(index: number): number { return WAVE_CONFIGS[index]?.breakMs ?? 0; }
export function isLastWave(index: number): boolean { return index >= WAVE_CONFIGS.length - 1; }
export function chooseEnemy(index: number, random = Math.random): Exclude<EnemyType, 'boss'> {
  const { grunt, runner } = WAVE_CONFIGS[index].weights;
  return random() * (grunt + runner) < grunt ? 'grunt' : 'runner';
}
export function advanceWave(remainingMs: number, delta: number): number { return Math.max(0, remainingMs - delta); }
export function findSpawnPoint(player: Vec2, unsafe: (point: Vec2) => boolean, radius: number, random = Math.random): Vec2 | null {
  for (let i = 0; i < 24; i++) {
    const side = Math.floor(random() * 4);
    const t = random();
    const left = ARENA.left + radius, right = ARENA.right - radius;
    const top = ARENA.top + radius, bottom = ARENA.bottom - radius;
    const point = side < 2 ? { x: side === 0 ? left : right, y: top + t * (bottom - top) }
      : { x: left + t * (right - left), y: side === 2 ? top : bottom };
    if (Math.hypot(point.x - player.x, point.y - player.y) >= 230 && !unsafe(point)) return point;
  }
  return null;
}
