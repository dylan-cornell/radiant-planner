import { availableOutlines, reshape, vertices } from './geometry.ts'
import { intersects } from './crossings.ts'
import type { Plan, Room, Point, Units } from './model.ts'
import type { Loop } from './routes.ts'

export type Setbacks = { exterior?: number; interior?: number; feeds?: number }
export type Override = { edge: number; floor?: number; feeds?: number }
export type Wall = { a: Point; b: Point; floor: number; feeds: number; interior: boolean }
export const validDistance = (v: number | undefined) =>
  v === undefined || (Number.isFinite(v) && v >= 0 && v <= 1200)
export function validSetbacks(plan: Plan) {
  const s = plan.wallSetbacks
  if (
    s !== undefined &&
    (!s ||
      typeof s !== 'object' ||
      Array.isArray(s) ||
      ![s.exterior, s.interior, s.feeds].every(validDistance))
  )
    return false
  return plan.rooms.every((r) => {
    const list = r.wallOverrides
    const count = r.points?.length ?? 4
    return (
      list === undefined ||
      (Array.isArray(list) &&
        list.length <= count &&
        list.every(
          (o) =>
            o &&
            Number.isInteger(o.edge) &&
            o.edge >= 0 &&
            o.edge < count &&
            validDistance(o.floor) &&
            validDistance(o.feeds),
        ) &&
        new Set(list.map((o) => o.edge)).size === list.length)
    )
  })
}

// Split each room edge at the limits of collinear neighbors. A T junction
// can leave part of the same drawn edge exposed to the exterior.
const eps = 1e-7
const cache = new WeakMap<Plan, Wall[]>()
export function wallRules(plan: Plan, exterior?: (r: Room, a: Point, b: Point) => void) {
  const known = cache.get(plan)
  if (known && !exterior) return known
  const rules: Wall[] = []
  const settings = plan.wallSetbacks ?? {}
  if (
    exterior ||
    settings.exterior ||
    settings.interior ||
    settings.feeds ||
    plan.rooms.some((r) => r.wallOverrides?.length)
  ) {
    const outlines = plan.rooms.map((r, index) => ({ r, index, pts: vertices(r) }))
    for (const [index, { r, pts }] of outlines.entries()) {
      const neighbors = outlines.filter(
        ({ r: q }) =>
          q !== r &&
          q.x <= r.x + r.w + eps &&
          q.x + q.w >= r.x - eps &&
          q.y <= r.y + r.h + eps &&
          q.y + q.h >= r.y - eps,
      )
      for (const [edge, a] of pts.entries()) {
        const b = pts[(edge + 1) % pts.length]
        const length = Math.hypot(b.x - a.x, b.y - a.y)
        const dx = (b.x - a.x) / length,
          dy = (b.y - a.y) / length
        const at = (d: number) => ({ x: a.x + dx * d, y: a.y + dy * d })
        const project = (p: Point) => dx * (p.x - a.x) + dy * (p.y - a.y)
        const onLine = (p: Point) => Math.abs(dx * (p.y - a.y) - dy * (p.x - a.x)) < eps
        const own = r.wallOverrides?.find((o) => o.edge === edge)
        const shared = []
        for (const n of neighbors)
          for (const [k, p] of n.pts.entries()) {
            const q = n.pts[(k + 1) % n.pts.length]
            if (!onLine(p) || !onLine(q)) continue
            const start = Math.max(0, Math.min(project(p), project(q)))
            const end = Math.min(length, Math.max(project(p), project(q)))
            if (end - start > eps)
              shared.push({
                start,
                end,
                other: n.r.wallOverrides?.find((o) => o.edge === k),
                first: index < n.index,
              })
          }
        function add(start: number, end: number, interior: boolean, other?: Override) {
          if (end - start <= eps) return
          if (!interior) exterior?.(r, at(start), at(end))
          // One explicit value replaces the default on both faces. If two
          // overrides disagree the more restrictive one wins.
          const floor =
            own?.floor === undefined && other?.floor === undefined
              ? ((interior ? settings.interior : settings.exterior) ?? 0)
              : Math.max(own?.floor ?? 0, other?.floor ?? 0)
          const feeds =
            own?.feeds === undefined && other?.feeds === undefined
              ? (settings.feeds ?? 0)
              : Math.max(own?.feeds ?? 0, other?.feeds ?? 0)
          if (floor || feeds) rules.push({ a: at(start), b: at(end), floor, feeds, interior })
        }
        let cursor = 0
        for (const part of shared.sort((p, q) => p.start - q.start)) {
          add(cursor, part.start, false)
          if (part.first) add(part.start, part.end, true, part.other)
          cursor = part.end
        }
        add(cursor, length, false)
      }
    }
  }
  if (!exterior) cache.set(plan, rules)
  return rules
}

export function wallBands(walls: Wall[], width: (w: Wall) => number) {
  const bands: Room[] = []
  for (const w of walls) {
    const d = width(w)
    if (d <= eps) continue
    const { a, b } = w
    const len = Math.hypot(b.x - a.x, b.y - a.y),
      x = (b.x - a.x) / len,
      y = (b.y - a.y) / len
    const corner = (p: Point, u: number, v: number) => ({
      x: p.x + d * (u * x - v * y),
      y: p.y + d * (u * y + v * x),
    })
    bands.push(
      reshape(
        { id: 'wall', kind: 'keepout', name: 'Wall setback', openings: [], x: 0, y: 0, w: 0, h: 0 },
        [corner(a, -1, -1), corner(b, 1, -1), corner(b, 1, 1), corner(a, -1, 1)],
      ),
    )
  }
  return bands
}

// The router already places the outside pass half a pitch inside its
// working boundary. Reserve only the additional width, never resize the
// user's group, and keep the real wall available for manifold takeoffs.
export function floorBands(walls: Wall[], group: Room, spacing: number, includeFeeds = false) {
  const pts = vertices(group)
  return wallBands(walls, (w) => {
    const d = Math.max(w.floor, includeFeeds ? w.feeds : 0)
    if (!d) return 0
    const extra = d - spacing / 2
    if (extra > eps) return Math.ceil(extra * 10000) / 10000
    // A shared wall through the group still bars crossing even if the
    // requested minimum is smaller than half a pitch. Leave a coincident
    // group edge alone to avoid losing a whole row to rounding.
    if (!w.interior) return 0
    const side = pts.map((p) => (p.x - w.a.x) * (w.b.y - w.a.y) - (p.y - w.a.y) * (w.b.x - w.a.x))
    return Math.min(...side) < -eps && Math.max(...side) > eps ? 0.0001 : 0
  })
}

export function routingGroup(g: Room, bands: Room[]) {
  if (!bands.length) return g
  const rings = availableOutlines([g], bands)
  if (!rings.length)
    throw Error('Wall setbacks leave no room for tubing. Check the group and setback distances.')
  if (rings.length !== 1)
    throw Error('A wall setback divides this group. Split the group along the wall.')
  const shape = reshape(g, rings[0])
  if (
    rings[0].length === 4 &&
    shape.points!.every((p) => (p.x === 0 || p.x === 1) && (p.y === 0 || p.y === 1))
  )
    delete shape.points
  return shape
}

function distance(p: Point, a: Point, b: Point) {
  const x = b.x - a.x,
    y = b.y - a.y
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)))
  return Math.hypot(p.x - a.x - t * x, p.y - a.y - t * y)
}

// Measure the entire segment, including passes that cross a wall with
// both endpoints well clear. Check the chords enclosing rounded bends too.
function tooClose(ps: Point[], w: Wall, d: number) {
  const { a, b } = w
  for (let i = 1; i < ps.length; i++) {
    const p = ps[i - 1],
      q = ps[i]
    if (
      Math.min(p.x, q.x) >= Math.max(a.x, b.x) + d - eps ||
      Math.max(p.x, q.x) <= Math.min(a.x, b.x) - d + eps ||
      Math.min(p.y, q.y) >= Math.max(a.y, b.y) + d - eps ||
      Math.max(p.y, q.y) <= Math.min(a.y, b.y) - d + eps
    )
      continue
    if (
      intersects(p, q, a, b) ||
      Math.min(distance(p, a, b), distance(q, a, b), distance(a, p, q), distance(b, p, q)) < d - eps
    )
      return true
  }
  return false
}
export function nearWall(m: Point, walls: Wall[]) {
  return walls.some((w) => w.feeds && distance(m, w.a, w.b) < w.feeds - eps)
}
export function wallProblem(walls: Wall[], loops: Loop[]) {
  for (const w of walls)
    for (const l of loops) {
      if (w.floor && (tooClose(l.points, w, w.floor) || l.bends.some((p) => tooClose(p, w, w.floor))))
        return 'Floor tubing violates the ' + (w.interior ? 'interior' : 'exterior') + ' wall setback.'
      if (w.feeds && l.leads.some((p) => tooClose(p, w, w.feeds)))
        return 'A manifold feed violates the wall setback. Check the marker and feed clearance.'
    }
  return ''
}

export function setbackSummary(plan: Plan, units: Units) {
  const settings = plan.wallSetbacks ?? {}
  const count = plan.rooms.reduce((n, r) => n + (r.wallOverrides?.length ?? 0), 0)
  const format = (n: number) =>
    +(n * (units === 'ft' ? 1 : 25.4)).toFixed(4) + (units === 'ft' ? ' in' : ' mm')
  return [
    settings.exterior !== undefined && 'Exterior ' + format(settings.exterior),
    settings.interior !== undefined && 'Interior ' + format(settings.interior),
    settings.feeds !== undefined && 'Feeds ' + format(settings.feeds),
    count > 0 && count + ' custom wall' + (count === 1 ? '' : 's'),
  ]
    .filter(Boolean)
    .join(' · ')
}
