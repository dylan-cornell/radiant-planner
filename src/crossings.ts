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

// Clip each straight leg against the manifold's connection circle, including
// segments which enter and leave the circle between two exterior vertices.
export function outsideCircle(path: Point[], m: Point, radius: number) {
  const result: Edge[] = []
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
// Feeds run outward for this comparison. Only the common manifold
// point can coincide, and neither feed may retrace the other one.
export function feedConflict(
  first: Point[],
  second: Point[],
  circle?: { center: Point; radius: number },
) {
  for (let i = 1; i < first.length; i++) {
    const a = first[i - 1],
      b = first[i]
    for (let j = 1; j < second.length; j++) {
      const c = second[j - 1],
        d = second[j]
      const shared = i === 1 && j === 1 && Math.hypot(a.x - c.x, a.y - c.y) < 1e-6
      if (!(shared ? intersects(a, b, a, d, a) : intersects(a, b, c, d))) continue
      if (!circle) return true
      // Keep the boundary checked. Clipping one leg suffices, including
      // collinear overlaps and crossings between two exterior vertices.
      const exterior = outsideCircle([a, b], circle.center, Math.max(0, circle.radius - 1e-6))
      if (exterior.some(([p, q]) => intersects(p, q, c, d))) return true
    }
  }
  return false
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
type Edge = [Point, Point]
const segments = (ps: Point[]) => ps.slice(1).map((p, i): Edge => [ps[i], p])

export function pathProblem(ps: Point[], floor: boolean) {
  for (let i = 1; i < ps.length - 1; i++) {
    const a = ps[i - 1],
      b = ps[i],
      c = ps[i + 1]
    const cosine =
      ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (distance(a, b) * distance(b, c))
    if (cosine < -0.999999) return 'A pipe doubles back. Move the segment or remove the point.'
    if (floor && Math.abs(cosine) > 1e-6 && cosine < 0.999999) return 'Floor turns must stay square.'
  }
  const edges = segments(ps)
  for (let i = 0; i < edges.length; i++)
    for (let j = 0; j < i - 1; j++)
      if (intersects(...edges[i], ...edges[j]))
        return 'A pipe crosses itself. Move the selected section.'
  return ''
}

export function floorProblem(loops: Floor[], i: number) {
  const l = loops[i]
  const issue = pathProblem(l.points, true)
  if (issue) return issue
  const others = loops.slice(0, i)
  if (
    crossesFloor(l.points, l.points[0], others) ||
    l.bends.some((chord) => crossesFloor(chord, l.points[0], others))
  )
    return 'Two floor runs cross or touch.'
  return ''
}
