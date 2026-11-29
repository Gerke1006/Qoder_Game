import { MapKeys, TitleKeys, type MapId, type TitleKey } from '../types';

export interface MapConfig {
  id: MapId;
  name: string;
  texture: string;
  /** 相对于 public/assets/images。 */
  file: string;
  title: TitleKey;
  description: string;
  tip: string;
  accent: number;
  campfires: Array<{ x: number; y: number; radius: number }>;
  vents: Array<{ x: number; y: number }>;
  thorns: Array<{ x: number; y: number; radius: number }>;
}

export const MAP_IDS: MapId[] = ['forest', 'volcano', 'polar'];

export const MAP_CONFIGS: Record<MapId, MapConfig> = {
  forest: {
    id: 'forest', name: '翠影林地', texture: MapKeys.Forest,
    file: 'maps/forest-v1.png', title: TitleKeys.Forest, accent: 0x89bd69,
    description: '荆棘会在预警后生长，使范围内的你与敌人一起减速。',
    tip: '留意荆棘边界，沿空隙绕行；减速不会叠加。',
    campfires: [], vents: [],
    thorns: [
      { x: 245, y: 226, radius: 59 },
      { x: 495, y: 372, radius: 51 },
      { x: 740, y: 244, radius: 58 }
    ]
  },
  volcano: {
    id: 'volcano', name: '熔火裂谷', texture: MapKeys.Volcano,
    file: 'maps/volcano-v1.png', title: TitleKeys.Volcano, accent: 0xf39a56,
    description: '火山口周期喷发，提前标记的落点会形成短暂熔岩危险区。',
    tip: '预警落点锁定后不会追踪你，及时走出圆圈即可躲开。',
    campfires: [], thorns: [],
    vents: [{ x: 135, y: 214 }, { x: 820, y: 354 }]
  },
  polar: {
    id: 'polar', name: '凛冬雪原', texture: MapKeys.Polar,
    file: 'maps/polar-v1.png', title: TitleKeys.Polar, accent: 0x9bd8ef,
    description: '寒风预警后，远离火堆的双方持续暴露并短暂冻结，Boss 也不例外。',
    tip: '火堆内免冻并清除暴露；解冻后有短暂保护，趁机靠近火堆。',
    // 安全圈与上下出生边缘相交，寒风期间仍能在远离玩家的位置生成敌人。
    // 半径与纵向位置按 ARENA 上下沿（96 / 486）校准：上圈覆盖 y=113 的出生边，下圈覆盖 y=469 的出生边。
    campfires: [
      { x: 182, y: 206, radius: 100 },
      { x: 480, y: 376, radius: 100 },
      { x: 778, y: 206, radius: 100 }
    ],
    vents: [], thorns: []
  }
};

/** 所有玩法时长以毫秒计；表现层只读取系统状态，不自行推进这些计时。 */
export const ENVIRONMENT_CONFIG = {
  forest: { calmMs: 6000, warningMs: 2200, activeMs: 5200, speedMult: 0.55 },
  volcano: {
    calmMs: 6000, warningMs: 2600, activeMs: 2400,
    radius: 64, minZones: 2, maxZones: 3, zoneGap: 24, damage: 18
  },
  polar: {
    calmMs: 6000, warningMs: 3500, activeMs: 8000,
    exposureMs: 1500, frozenMs: 1000, immunityMs: 1500
  }
} as const;

/** 只请求本图背景和实际使用的地标；标题由公共标题资源加载入口负责。 */
export function mapAssets(id: MapId): Array<{ key: string; file: string }> {
  const map = MAP_CONFIGS[id];
  const assets = [{ key: map.texture, file: map.file }];
  if (map.campfires.length) assets.push({ key: MapKeys.Campfire, file: 'maps/campfire-v1.png' });
  if (map.vents.length) assets.push({ key: MapKeys.Vent, file: 'maps/vent-v1.png' });
  if (map.thorns.length) assets.push({ key: MapKeys.Thorns, file: 'maps/thorns-v1.png' });
  return assets;
}
