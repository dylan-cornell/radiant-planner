import type { Point } from './model.ts'
import type { Manifold } from './piping.ts'
import { intersects } from './crossings.ts'

export type FeedRules = {
  integrated?: boolean
  automatic?: boolean
  transition?: number
  outerSpacing?: number
  highlight?: boolean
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
      (r.integrated === undefined || typeof r.integrated === 'boolean') &&
      (r.automatic === undefined || typeof r.automatic === 'boolean') &&
      (r.highlight === undefined || typeof r.highlight === 'boolean') &&
      (r.transition === undefined ||
        (Number.isFinite(r.transition) &&
          r.transition > 0 &&
          r.transition <= (r.automatic ? automaticLimit : 1200))) &&
      (r.outerSpacing === undefined ||
        (Number.isFinite(r.outerSpacing) && r.outerSpacing > 0 && r.outerSpacing <= 48)) &&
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

export const preferredTransition = 48
export const automaticLimit = 96
// A saved explicit length predating automatic mode is a manual override.
export const automaticTransition = (m: Manifold) =>
  !!m.feeds?.integrated && (m.feeds.automatic ?? m.feeds.transition === undefined)
export const transitionLength = (m: Manifold) => m.feeds?.transition ?? preferredTransition
export const connectionRadius = (m: Manifold) =>
  m.feeds?.radius ?? (m.feeds?.integrated ? Math.min(24, transitionLength(m) / 2) : 12)
export const innerPitch = (m: Manifold) => m.feeds?.spacing || (m.feeds?.integrated ? 2.5 : 0)
export const gridPitch = (m: Manifold, spacing: number) => m.feeds?.outerSpacing ?? spacing

type Segment = [Point, Point]
// Clip each straight leg against the manifold's connection circle, including
// segments which enter and leave the circle between two exterior vertices.
function outside(path: Point[], m: Manifold) {
  const radius = connectionRadius(m)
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
function tooClose([a, b]: Segment, [c, e]: Segment, d: number) {
  if (
    Math.min(a.x, b.x) >= Math.max(c.x, e.x) + d ||
    Math.min(c.x, e.x) >= Math.max(a.x, b.x) + d ||
    Math.min(a.y, b.y) >= Math.max(c.y, e.y) + d ||
    Math.min(c.y, e.y) >= Math.max(a.y, b.y) + d
  )
    return false
  return (
    intersects(a, b, c, e) ||
    Math.min(distance(a, b, c), distance(a, b, e), distance(c, e, a), distance(c, e, b)) < d - 1e-6
  )
}

export function crowded(m: Manifold | undefined, paths: Point[][]) {
  if (!m || !innerPitch(m)) return false
  const previous: Segment[] = []
  for (const path of paths) {
    const segments = outside(path, m)
    if (segments.some((a) => previous.some((b) => tooClose(a, b, innerPitch(m))))) return true
    previous.push(...segments)
  }
  return false
}

type FeedLoop = { spacing: number; leads: Point[][]; curves?: { controls: Point[] }[] }

// Measure from each lead's own manifold end, including bends. The first
// segment beyond the transition often straddles the cutoff.
function after(path: Point[], remaining: number) {
  const segments: Segment[] = []
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length <= 1e-8) continue
    if (remaining < length - 1e-7) {
      const t = remaining / length
      segments.push([t ? { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) } : a, b])
    }
    remaining = Math.max(0, remaining - length)
  }
  return segments
}

export function gridEntry(path: Point[], back: boolean, m: Manifold) {
  return after(back ? path.slice().reverse() : path, transitionLength(m))[0]?.[0]
}

export function checkFeeds(m: Manifold | undefined, loops: FeedLoop[]) {
  const conflicts = new Set<Point[]>()
  let inner = false,
    outer = false,
    diagonal = false
  if (m && (m.feeds?.integrated || m.feeds?.spacing)) {
    const seen: { path: Point[]; inside: Segment[]; grid: Segment[]; pitch: number }[] = []
    const limit = transitionLength(m)
    for (const l of loops)
      for (const [j, path] of l.leads.entries()) {
        const outward = (p: Point[]) => (j ? p.slice().reverse() : p)
        const inside = outside(path, m)
        const grid = m.feeds?.integrated ? after(outward(path), limit) : []
        const pitch = gridPitch(m, l.spacing)
        if (grid.length) {
          const straight = l.curves ? after(outward(l.curves[j].controls), limit) : grid
          if (straight.some(([a, b]) => Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) > 1e-6)) {
            diagonal = true
            conflicts.add(path)
          }
        }
        for (const other of seen) {
          const tight = inside.some((a) => other.inside.some((b) => tooClose(a, b, innerPitch(m))))
          const close = grid.some((a) =>
            other.grid.some((b) => tooClose(a, b, Math.max(pitch, other.pitch))),
          )
          if (tight || close) {
            inner ||= tight
            outer ||= close
            conflicts.add(path)
            conflicts.add(other.path)
          }
        }
        seen.push({ path, inside, grid, pitch })
      }
  }
  const problem = !conflicts.size
    ? ''
    : !m?.feeds?.integrated
      ? crowdMessage
      : [
          inner ? 'Feeds are too close outside the connection circle.' : '',
          outer ? 'Feeds are too close beyond the transition.' : '',
          diagonal ? 'A diagonal extends past the transition.' : '',
          'Review feed spacing, allow a longer transition or split the group.',
        ]
          .filter(Boolean)
          .join(' ')
  return { conflicts, problem }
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
