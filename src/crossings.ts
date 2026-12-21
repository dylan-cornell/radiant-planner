import type { Point } from './model.ts'

const eps = 1e-7
const side = (a: Point, b: Point, p: Point) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
const dot = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.x - o.x) + (a.y - o.y) * (b.y - o.y)
const separate = (a: number, b: number) => (a > eps && b > eps) || (a < -eps && b < -eps)

// A feed may meet its own terminal once. A collinear approach that doubles
// back over the first pass, a T-junction or even a touch elsewhere fails.
export function intersects(a: Point, b: Point, c: Point, d: Point, terminal?: Point) {
  if (
    Math.max(a.x, b.x) < Math.min(c.x, d.x) - eps ||
    Math.min(a.x, b.x) > Math.max(c.x, d.x) + eps ||
    Math.max(a.y, b.y) < Math.min(c.y, d.y) - eps ||
    Math.min(a.y, b.y) > Math.max(c.y, d.y) + eps
  )
    return false
  if (terminal && (a === terminal || b === terminal) && (c === terminal || d === terminal)) {
    const p = a === terminal ? b : a,
      q = c === terminal ? d : c
    return Math.abs(side(terminal, p, q)) < eps && dot(terminal, p, q) > eps
  }
  return !separate(side(a, b, c), side(a, b, d)) && !separate(side(c, d, a), side(c, d, b))
}

type Floor = { points: Point[]; bends: [Point, Point][] }
const bounds = new WeakMap<Floor, { left: number; right: number; top: number; bottom: number }>()
function extent(floor: Floor) {
  let box = bounds.get(floor)
  if (!box) {
    const xs = floor.points.map((p) => p.x),
      ys = floor.points.map((p) => p.y)
    box = {
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
    }
    bounds.set(floor, box)
  }
  return box
}

export function crossesFloor(path: Point[], terminal: Point, floors: Floor[]) {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i]
    for (const floor of floors) {
      const { left, right, top, bottom } = extent(floor)
      if (
        Math.max(a.x, b.x) < left - eps ||
        Math.min(a.x, b.x) > right + eps ||
        Math.max(a.y, b.y) < top - eps ||
        Math.min(a.y, b.y) > bottom + eps
      )
        continue
      const { points, bends } = floor
      for (let j = 1; j < points.length; j++)
        if (intersects(a, b, points[j - 1], points[j], terminal)) return true
      // The two sharp legs and the chord enclose the entire drawn arc.
      for (const [c, d] of bends) if (intersects(a, b, c, d)) return true
    }
  }
  return false
}

// Feeds run outward for this comparison. Only the common manifold
// point can coincide, and neither feed may retrace the other one.
export function feedConflict(first: Point[], second: Point[]) {
  for (let i = 1; i < first.length; i++) {
    const a = first[i - 1],
      b = first[i]
    for (let j = 1; j < second.length; j++) {
      const c = second[j - 1],
        d = second[j]
      if (i === 1 && j === 1 && Math.hypot(a.x - c.x, a.y - c.y) < 1e-6) {
        if (intersects(a, b, a, d, a)) return true
      } else if (intersects(a, b, c, d)) return true
    }
  }
  return false
}
