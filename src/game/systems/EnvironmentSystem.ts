import { ENVIRONMENT_CONFIG, MAP_CONFIGS } from '../data/MapConfig';
import { ARENA } from '../data/PlayerConfig';
import type { ColdStatus, MapId, Vec2 } from '../types';

export { ENVIRONMENT_CONFIG } from '../data/MapConfig';
export type EnvironmentPhase = 'calm' | 'warning' | 'active';
export interface EnvironmentZone extends Vec2 {
  radius: number;
  kind: 'thorns' | 'eruption' | 'campfire';
}
export interface EnvironmentEffect {
  speedMult: number;
  frozen: boolean;
  warm: boolean;
  /** 熔岩接触伤害，不乘 delta；由玩家受击保护限频，敌人忽略此项。 */
  damage: number;
}
interface TimeSlice {
  phase: EnvironmentPhase;
  deltaMs: number;
}

export function createColdStatus(): ColdStatus {
  return { exposureMs: 0, frozenMs: 0, immunityMs: 0 };
}

function inside(point: Vec2, zone: EnvironmentZone): boolean {
  return (point.x - zone.x) ** 2 + (point.y - zone.y) ** 2 <= zone.radius ** 2;
}

function duration(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

/**
 * 无 Phaser 的环境模拟。每个模拟小步先 step(delta, player)，再为每个角色调用
 * affect(point, coldStatus, delta)。时间片可重复读取，不会被第一个角色消费掉。
 * point 是该小步采样的位置；移动轨迹及攻击暂停由调用者在小步边界处理。
 */
export class EnvironmentSystem {
  phase: EnvironmentPhase = 'calm';
  remainingMs = 0;
  zones: readonly EnvironmentZone[] = [];
  private slices: TimeSlice[] = [];
  private stepMs = 0;

  constructor(readonly mapId: MapId, private readonly random: () => number = Math.random) {
    this.reset();
  }

  /** 阶段边界只清环境；角色自己的 ColdStatus 由战斗主线程清理。 */
  reset(): void {
    this.phase = 'calm';
    this.remainingMs = ENVIRONMENT_CONFIG[this.mapId].calmMs;
    this.slices = [];
    this.stepMs = 0;
    const map = MAP_CONFIGS[this.mapId];
    this.zones = this.mapId === 'forest'
      ? map.thorns.map(zone => ({ ...zone, kind: 'thorns' as const }))
      : this.mapId === 'polar'
        ? map.campfires.map(zone => ({ ...zone, kind: 'campfire' as const }))
        : [];
  }

  step(deltaMs: number, player: Vec2): void {
    this.stepMs = duration(deltaMs);
    this.slices = [];
    let pending = this.stepMs;
    while (pending > 0) {
      const spent = Math.min(pending, this.remainingMs);
      this.slices.push({ phase: this.phase, deltaMs: spent });
      pending -= spent;
      this.remainingMs -= spent;
      if (this.remainingMs <= 0) this.nextPhase(player);
    }
  }

  affect(point: Vec2, status: ColdStatus, deltaMs: number): EnvironmentEffect {
    const delta = duration(deltaMs);
    const queryOnly = delta === 0;
    const slices: readonly TimeSlice[] = (queryOnly || delta === this.stepMs) && this.slices.length > 0
      ? this.slices
      : [{ phase: this.phase, deltaMs: delta }];
    const warm = this.mapId === 'polar' && this.inZone(point, 'campfire');

    if (!queryOnly) {
      if (this.mapId === 'polar') {
        for (const slice of slices) this.advanceCold(status, slice.deltaMs, slice.phase === 'active', warm);
        if (this.phase !== 'active') status.exposureMs = 0;
      } else {
        status.exposureMs = 0;
        status.frozenMs = 0;
        status.immunityMs = 0;
      }
    }

    const frozen = status.frozenMs > 0;
    const activeMs = slices.reduce((total, slice) => total + (slice.phase === 'active' ? slice.deltaMs : 0), 0);
    const sliceMs = slices.reduce((total, slice) => total + slice.deltaMs, 0);
    const activeRatio = sliceMs > 0 ? Math.min(1, activeMs / sliceMs) : Number(this.phase === 'active');
    const inHazard = this.inZone(point, this.mapId === 'forest' ? 'thorns' : 'eruption');
    const slowed = this.mapId === 'forest' && activeRatio > 0 && inHazard;
    const damaged = this.mapId === 'volcano' && activeMs > 0 && inHazard;
    return {
      speedMult: frozen ? 0 : slowed ? 1 - (1 - ENVIRONMENT_CONFIG.forest.speedMult) * activeRatio : 1,
      frozen,
      warm,
      damage: damaged ? ENVIRONMENT_CONFIG.volcano.damage : 0
    };
  }

  /** 出生检测同时避开预警与生效区；极地只有火堆范围是安全出生区。 */
  isUnsafe(point: Vec2): boolean {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)
      || point.x < ARENA.left || point.x > ARENA.right
      || point.y < ARENA.top || point.y > ARENA.bottom) return true;
    if (this.phase === 'calm') return false;
    if (this.mapId === 'polar') return !this.inZone(point, 'campfire');
    return this.zones.some(zone => inside(point, zone));
  }

  label(point: Vec2, status: ColdStatus): string {
    const seconds = `${(Math.max(0, this.remainingMs) / 1000).toFixed(1)}秒`;
    if (this.mapId === 'forest') {
      if (this.phase === 'calm') return `荆棘休眠 · ${seconds}`;
      if (this.phase === 'warning') return `荆棘预警 · ${seconds} · 避开标记区`;
      return `${this.inZone(point, 'thorns') ? '荆棘减速' : '荆棘生长'} · ${seconds}`;
    }
    if (this.mapId === 'volcano') {
      if (this.phase === 'calm') return `火山平息 · ${seconds}`;
      if (this.phase === 'warning') return `喷发预警 · ${seconds} · 落点已锁定`;
      return `${this.inZone(point, 'eruption') ? '熔岩灼烧 · 快离开' : '火山喷发'} · ${seconds}`;
    }
    if (this.inZone(point, 'campfire')) return '火堆取暖 · 免冻 / 清除暴露';
    if (status.frozenMs > 0) return `冻结 · ${(status.frozenMs / 1000).toFixed(1)}秒`;
    if (status.immunityMs > 0) return `解冻保护 · ${(status.immunityMs / 1000).toFixed(1)}秒`;
    if (this.phase === 'warning') return `寒风将至 · ${seconds} · 靠近火堆`;
    if (this.phase === 'active') {
      return `寒风暴露 · ${(status.exposureMs / 1000).toFixed(1)}/${ENVIRONMENT_CONFIG.polar.exposureMs / 1000}秒`;
    }
    return `风雪暂歇 · ${seconds}`;
  }

  private inZone(point: Vec2, kind: EnvironmentZone['kind']): boolean {
    return this.zones.some(zone => zone.kind === kind && inside(point, zone));
  }

  private nextPhase(player: Vec2): void {
    const config = ENVIRONMENT_CONFIG[this.mapId];
    if (this.phase === 'calm') {
      this.phase = 'warning';
      this.remainingMs = config.warningMs;
      if (this.mapId === 'volcano') this.zones = this.lockEruptions(player);
    } else if (this.phase === 'warning') {
      this.phase = 'active';
      this.remainingMs = config.activeMs;
    } else {
      this.phase = 'calm';
      this.remainingMs = config.calmMs;
      // 保留落点供跨阶段时间片判定；下一轮预警会重新锁定，isUnsafe 在平静期直接放行。
    }
  }

  private randomUnit(): number {
    const value = this.random();
    return Number.isFinite(value) ? Math.max(0, Math.min(1 - Number.EPSILON, value)) : 0;
  }

  private lockEruptions(player: Vec2): EnvironmentZone[] {
    const config = ENVIRONMENT_CONFIG.volcano;
    const radius = config.radius;
    const left = ARENA.left + radius;
    const right = ARENA.right - radius;
    const top = ARENA.top + radius;
    const bottom = ARENA.bottom - radius;
    const count = config.minZones + Math.floor(this.randomUnit() * (config.maxZones - config.minZones + 1));
    // 第一圈只在预警开始时采样玩家位置，整个预警和喷发期间绝不追踪。
    const zones: EnvironmentZone[] = [{
      x: Math.max(left, Math.min(right, Number.isFinite(player.x) ? player.x : (left + right) / 2)),
      y: Math.max(top, Math.min(bottom, Number.isFinite(player.y) ? player.y : (top + bottom) / 2)),
      radius, kind: 'eruption'
    }];
    // 从有限、分散的候选点取样，即便 RNG 恒定也总能选满 2–3 圈，不会无限重试。
    let candidates: Vec2[] = [];
    for (let column = 0; column < 5; column++) {
      for (let row = 0; row < 2; row++) {
        candidates.push({ x: left + (right - left) * column / 4, y: top + (bottom - top) * row });
      }
    }
    while (zones.length < count) {
      candidates = candidates.filter(point => zones.every(zone =>
        Math.hypot(point.x - zone.x, point.y - zone.y) >= radius * 2 + config.zoneGap
      ));
      if (candidates.length === 0) break;
      const point = candidates.splice(Math.floor(this.randomUnit() * candidates.length), 1)[0];
      zones.push({ ...point, radius, kind: 'eruption' });
    }
    return zones;
  }

  private advanceCold(status: ColdStatus, deltaMs: number, windy: boolean, warm: boolean): void {
    const config = ENVIRONMENT_CONFIG.polar;
    if (warm) {
      status.exposureMs = 0;
      if (status.frozenMs > 0) status.immunityMs = Math.max(status.immunityMs, config.immunityMs);
      status.frozenMs = 0;
      status.immunityMs = Math.max(0, status.immunityMs - deltaMs);
      return;
    }
    if (!windy) status.exposureMs = 0;
    let pending = deltaMs;
    while (pending > 0) {
      if (status.frozenMs > 0) {
        const spent = Math.min(pending, status.frozenMs);
        status.frozenMs -= spent;
        pending -= spent;
        // 保护期从真正解冻的瞬间开始，不被同一步冻结前的时间扣掉。
        if (status.frozenMs <= 0) status.immunityMs = config.immunityMs;
      } else if (status.immunityMs > 0) {
        status.exposureMs = 0;
        const spent = Math.min(pending, status.immunityMs);
        status.immunityMs -= spent;
        pending -= spent;
      } else if (windy) {
        const spent = Math.min(pending, Math.max(0, config.exposureMs - status.exposureMs));
        status.exposureMs += spent;
        pending -= spent;
        if (status.exposureMs >= config.exposureMs) {
          status.exposureMs = 0;
          status.frozenMs = config.frozenMs;
          status.immunityMs = 0;
        }
      } else {
        break;
      }
    }
  }
}
