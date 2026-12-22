import type { Point } from './model.ts'
import type { Manifold } from './piping.ts'
import { intersects } from './crossings.ts'

export type FeedRules = {
  spacing?: number
  radius?: number
  axis?: 'x' | 'y'
  width?: number
  offset?: number
}

export function validFeeds(r?: FeedRules) {
  return (
    r === undefined ||
    (!!r &&
      typeof r === 'object' &&
      !Array.isArray(r) &&
      (r.axis === undefined || r.axis === 'x' || r.axis === 'y') &&
      [r.spacing, r.radius, r.width, r.offset].every((v) => v === undefined || Number.isFinite(v)) &&
      (r.spacing ?? 0) >= 0 &&
      (r.spacing ?? 0) <= 48 &&
      (r.radius ?? 0) >= 0 &&
      (r.radius ?? 0) <= 120 &&
      (r.width ?? 0) >= 0 &&
      (r.width ?? 0) <= 1200 &&
      Math.abs(r.offset ?? 0) <= 1200)
  )
}

type Segment = [Point, Point]
// Clip each straight leg against the manifold's connection circle, including
// segments which enter and leave the circle between two exterior vertices.
function outside(path: Point[], m: Manifold) {
  const radius = m.feeds?.radius ?? 12
  const result: Segment[] = []
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      x = b.x - a.x,
      y = b.y - a.y
    const sq = x * x + y * y
    if (!sq) continue
    const at = (t: number) => ({ x: a.x + t * x, y: a.y + t * y })
    const mid = ((m.x - a.x) * x + (m.y - a.y) * y) / sq
    const p = at(mid)
    const delta = radius ** 2 - (p.x - m.x) ** 2 - (p.y - m.y) ** 2
    if (delta <= 0) {
      result.push([a, b])
      continue
    }
    const h = Math.sqrt(delta / sq)
    const near = mid - h,
      far = mid + h
    if (near > 0) result.push([a, near >= 1 ? b : at(near)])
    if (far < 1) result.push([far <= 0 ? a : at(far), b])
  }
  return result
}
function distance(a: Point, b: Point, p: Point) {
  const x = b.x - a.x,
    y = b.y - a.y
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)))
  return Math.hypot(p.x - a.x - x * t, p.y - a.y - y * t)
}
export function crowded(m: Manifold | undefined, paths: Point[][]) {
  const d = m?.feeds?.spacing
  if (!m || !d) return false
  const previous: Segment[] = []
  for (const path of paths) {
    const segments = outside(path, m)
    for (const [a, b] of segments)
      for (const [c, e] of previous) {
        if (
          Math.min(a.x, b.x) >= Math.max(c.x, e.x) + d ||
          Math.min(c.x, e.x) >= Math.max(a.x, b.x) + d ||
          Math.min(a.y, b.y) >= Math.max(c.y, e.y) + d ||
          Math.min(c.y, e.y) >= Math.max(a.y, b.y) + d
        )
          continue
        if (
          intersects(a, b, c, e) ||
          Math.min(distance(a, b, c), distance(a, b, e), distance(c, e, a), distance(c, e, b)) <
            d - 1e-6
        )
          return true
      }
    previous.push(...segments)
  }
  return false
}

export function inCorridor(m: Manifold | undefined, points: Point[]) {
  const r = m?.feeds
  if (!m || !r?.axis || !r.width) return false
  const axis = r.axis === 'x' ? 'y' : 'x'
  const at = m[axis] + (r.offset ?? 0)
  return points.some(
    (p, i) =>
      i &&
      Math.min(p[axis], points[i - 1][axis]) < at + r.width! / 2 - 1e-6 &&
      Math.max(p[axis], points[i - 1][axis]) > at - r.width! / 2 + 1e-6,
  )
}
export const crowdMessage =
  'Manifold feeds are too close outside the connection circle. Review spacing, corridor direction and the manifold position.'
