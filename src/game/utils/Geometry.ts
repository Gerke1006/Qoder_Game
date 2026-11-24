import type { Vec2 } from '../types';

/** 线段首次进入闭圆的比例 [0, 1]；起点已在圆内返回 0，不相交返回 null。 */
export function segmentCircleFraction(start: Vec2, end: Vec2, center: Vec2, radius: number): number | null {
  if (radius < 0) return null;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const ox = start.x - center.x;
  const oy = start.y - center.y;
  const c = ox * ox + oy * oy - radius * radius;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy;
  if (a === 0) return null;
  const b = ox * dx + oy * dy;
  if (b >= 0) return null;
  const discriminant = b * b - a * c;
  if (discriminant < 0) return null;
  // 与 (-b - sqrt(discriminant)) / a 等价，避免靠近圆周时相减损失精度。
  const fraction = c / (-b + Math.sqrt(discriminant));
  return fraction >= 0 && fraction <= 1 ? fraction : null;
}
