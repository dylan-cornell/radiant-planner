import C from 'clipper-lib'
import type { Point, Room } from './model.ts'

export const palette = ['#147c70', '#446ac5', '#9253bc', '#b7780c', '#0e81a8', '#aa4879']
const loopColors = [...palette, '#54732b', '#414a91', '#ad5321', '#30778b', '#73456b', '#526175']
export function loopInk(n: number) {
  return loopColors[(n - 1) % loopColors.length]
}
export function color(r: Room) {
  return r.kind === 'group' ? palette[r.color ?? 0] : r.kind === 'keepout' ? '#c83b49' : '#253244'
}
export function typeName(r?: Room) {
  return r?.kind === 'group' ? 'Heating group' : r?.kind === 'keepout' ? 'Keep-out' : 'Room'
}

// Store vertices relative to the shape's bounds. Dimensions and moves therefore
// use the same operations for polygons and rectangles.
export function vertices(r: Room): Point[] {
  return (
    r.points ?? [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ]
  ).map((p) => ({ x: r.x + p.x * r.w, y: r.y + p.y * r.h }))
}
export function reshape(r: Room, pts: Point[]): Room {
  const xs = pts.map((p) => p.x),
    ys = pts.map((p) => p.y)
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y
  return {
    ...r,
    x,
    y,
    w,
    h,
    points: pts.map((p) => ({ x: (p.x - x) / (w || 1), y: (p.y - y) / (h || 1) })),
  }
}
export function perimeter(r: Room) {
  const pts = vertices(r)
  return pts.reduce((sum, p, i) => {
    const q = pts[(i + 1) % pts.length]
    return sum + Math.hypot(p.x - q.x, p.y - q.y)
  }, 0)
}
export function footprint(r: Room) {
  const pts = vertices(r)
  return (
    Math.abs(
      pts.reduce((sum, p, i) => {
        const q = pts[(i + 1) % pts.length]
        return sum + (p.x - r.x) * (q.y - r.y) - (q.x - r.x) * (p.y - r.y)
      }, 0),
    ) / 2
  )
}

// Boolean operations use integer coordinates at 0.0001 inch resolution.
const scale = 10000
const toInt = (p: Point) => ({ X: Math.round(p.x * scale), Y: Math.round(p.y * scale) })
function path(r: Room) {
  const pts = vertices(r).map(toInt)
  return C.Clipper.Orientation(pts) ? pts : pts.reverse()
}
function clip(subject: C.Paths, cut: C.Paths, op = C.ClipType.ctDifference) {
  const c = new C.Clipper(),
    out: C.Paths = []
  c.AddPaths(subject, C.PolyType.ptSubject, true)
  c.AddPaths(cut, C.PolyType.ptClip, true)
  const fill = C.PolyFillType.pftNonZero
  c.Execute(op, out, fill, fill)
  return out
}
function pathArea(paths: C.Paths) {
  return Math.abs(paths.reduce((n, p) => n + C.Clipper.Area(p), 0)) / (scale * scale)
}
export function inside(r: Room, area: Room[]) {
  return pathArea(clip([path(r)], area.map(path))) < 1e-5
}
export function intersects(a: Room, b: Room) {
  if (!a.points && !b.points) return true // Caller already checked the bounding boxes.
  return pathArea(clip([path(a)], [path(b)], C.ClipType.ctIntersection)) > 1e-5
}
function offset(r: Room) {
  if (!r.clearance) return [path(r)]
  const engine = new C.ClipperOffset(2, 0.02 * scale),
    out: C.Paths = []
  engine.AddPath(path(r), C.JoinType.jtRound, C.EndType.etClosedPolygon)
  engine.Execute(out, r.clearance * scale)
  return out
}
// Manifold markers scale with the viewport. Contact is measured at the
// model coordinate, including polygon edges and vertices, never in pixels.
export function containsPoint(r: Room, p: Point) {
  return C.Clipper.PointInPolygon(toInt(p), path(r)) !== 0
}
export function clearPoint(p: Point, zones: Room[]) {
  const q = toInt(p)
  return !zones.some(
    (z) => z.kind === 'keepout' && offset(z).some((r) => C.Clipper.PointInPolygon(q, r) !== 0),
  )
}
export function clearancePaths(r: Room) {
  return offset(r).map((p) => p.map((q) => ({ x: q.X / scale, y: q.Y / scale })))
}
// Calculate only the heated part of a room, even when one group spans
// several rooms and keep-out clearances overlap.
export function heatedIntersection(room: Room, group: Room, blocked: Room[]) {
  const area = clip([path(room)], [path(group)], C.ClipType.ctIntersection)
  return pathArea(blocked.length ? clip(area, blocked.flatMap(offset)) : area)
}
export function coverage(shapes: Room[]) {
  const blocked = shapes.filter((r) => r.kind === 'keepout').flatMap(offset)
  const usable = new Map<string, number>()
  let available = 0,
    assigned = 0
  for (const r of shapes) {
    if (r.kind === 'keepout') continue
    const n = blocked.length ? pathArea(clip([path(r)], blocked)) : footprint(r)
    usable.set(r.id, n)
    if (r.kind === 'group') assigned += n
    else available += n
  }
  return { usable, available, assigned, remaining: Math.max(0, available - assigned) }
}
export function simple(r: Room) {
  if (!r.points) return true
  const p = vertices(r).map(toInt),
    n = p.length
  const cross = (a: C.IntPoint, b: C.IntPoint, c: C.IntPoint) =>
    Math.sign((b.X - a.X) * (c.Y - a.Y) - (b.Y - a.Y) * (c.X - a.X))
  const meets = (a: number, b: number, c: number, d: number) =>
    Math.max(Math.min(a, b), Math.min(c, d)) <= Math.min(Math.max(a, b), Math.max(c, d))
  for (let i = 0; i < n; i++) {
    const a = p[i],
      b = p[(i + 1) % n],
      prev = p[(i + n - 1) % n]
    if (a.X === b.X && a.Y === b.Y) return false
    if (!cross(prev, a, b) && (prev.X - a.X) * (b.X - a.X) + (prev.Y - a.Y) * (b.Y - a.Y) > 0)
      return false
    for (let j = i + 2; j < n; j++) {
      if (!i && j === n - 1) continue
      const c = p[j],
        d = p[(j + 1) % n]
      if (
        meets(a.X, b.X, c.X, d.X) &&
        meets(a.Y, b.Y, c.Y, d.Y) &&
        cross(a, b, c) * cross(a, b, d) <= 0 &&
        cross(c, d, a) * cross(c, d, b) <= 0
      )
        return false
    }
  }
  return n >= 3 && n <= 128 && footprint(r) > 0.01
}

// Find an interior label position, including for concave outlines where the
// middle of the bounding box may be outside the shape.
export function labelPoint(r: Room, obstacles: Room[]) {
  const center = { x: r.x + r.w / 2, y: r.y + r.h / 2 }
  if (!r.points && !obstacles.length) return center
  const paths = clip([path(r)], obstacles.map(path))
  const edges = paths.flatMap((ps) => ps.map((a, i) => [a, ps[(i + 1) % ps.length]]))
  let best = 0,
    point: Point | undefined
  for (let i = 0; i < 13; i++)
    for (let j = 0; j < 13; j++) {
      const q = { x: r.x + (r.w * (i + 0.5)) / 13, y: r.y + (r.h * (j + 0.5)) / 13 }
      const t = toInt(q)
      if (paths.filter((p) => C.Clipper.PointInPolygon(t, p) === 1).length % 2 !== 1) continue
      let gap = Infinity
      for (const [a, b] of edges) {
        const dx = b.X - a.X,
          dy = b.Y - a.Y
        const f = Math.min(1, Math.max(0, ((t.X - a.X) * dx + (t.Y - a.Y) * dy) / (dx * dx + dy * dy)))
        gap = Math.min(gap, Math.hypot(t.X - a.X - f * dx, t.Y - a.Y - f * dy))
      }
      const score = gap / scale - 0.1 * Math.hypot(q.x - center.x, q.y - center.y)
      if (score > best) {
        best = score
        point = q
      }
    }
  return point
}

function pathBounds(paths: C.Paths) {
  const b = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }
  for (const ring of paths)
    for (const { X, Y } of ring) {
      b.left = Math.min(b.left, X)
      b.right = Math.max(b.right, X)
      b.top = Math.min(b.top, Y)
      b.bottom = Math.max(b.bottom, Y)
    }
  return b
}

// Cut both sides at the same integer coordinate so shared edges coincide.
function divide(paths: C.Paths, axis: 'x' | 'y', value: number) {
  const { left, top, right, bottom } = pathBounds(paths)
  const cut = Math.round(value * scale)
  const x = axis === 'x' ? cut : right + 1,
    y = axis === 'y' ? cut : bottom + 1
  const mask = [
    [
      { X: left - 1, Y: top - 1 },
      { X: x, Y: top - 1 },
      { X: x, Y: y },
      { X: left - 1, Y: y },
    ],
  ]
  return [clip(paths, mask, C.ClipType.ctIntersection), clip(paths, mask)]
}

function outlines(paths: C.Paths) {
  return paths.map((contour) => contour.map((p) => ({ x: p.X / scale, y: p.Y / scale })))
}

export function remainingOutlines(room: Room, existing: Room[]): Point[][] {
  return availableOutlines([room], existing)
}

export function availableOutlines(rooms: Room[], existing: Room[]): Point[][] {
  const floor = clip(rooms.map(path), [], C.ClipType.ctUnion)
  const remainder = clip(floor, existing.map(path))
  // The editor stores simple polygons. Open an enclosed hole by cutting
  // through it, retaining the negative rings until the cut is complete.
  function openHoles(paths: C.Paths, depth: number): Point[][] {
    const hole = paths.find((ring) => !C.Clipper.Orientation(ring))
    if (!hole) return outlines(paths)
    if (depth > rooms.length + existing.length + 1)
      throw Error('Could not separate the enclosed groups. Adjust a boundary and try again.')
    const b = pathBounds([hole])
    const mid = (b.left + b.right) / (2 * scale)
    return divide(paths, 'x', mid).flatMap((part) => openHoles(part, depth + 1))
  }
  return openHoles(remainder, 0)
}

export function splitOutlines(room: Room, axis: 'x' | 'y', value: number) {
  return divide([path(room)], axis, value).map(outlines)
}

export function connectedArea(group: Room, blocked: Room[]) {
  if (!blocked.length) return true
  // Match the routing graph's corner treatment at keep-outs.
  const { free } = connectionRegion([group], blocked, 0.35)
  return free.filter((p) => C.Clipper.Orientation(p.map(toInt))).length === 1
}

// Keep hole rings from the difference. Insetting the complete region shrinks
// exterior edges and expands the holes by the same centerline setback.
export function routingArea(group: Room, blocked: Room[], setback: number) {
  const region = clip([path(group)], blocked.flatMap(offset))
  const engine = new C.ClipperOffset(2, 0.01 * scale),
    result: C.Paths = []
  engine.AddPaths(region, C.JoinType.jtRound, C.EndType.etClosedPolygon)
  engine.Execute(result, -Math.ceil(setback * scale))
  return outlines(result)
}

// Internal room boundaries are shared slab, including groups that span rooms.
// Inset the union as a whole so disconnected floors stay disconnected.
export function connectionRegion(
  rooms: Room[],
  zones: Room[],
  margin: number,
  lanes: { group: Room; inset: number }[] = [],
  reserved: Room[] = [],
) {
  const resize = (paths: C.Paths, delta: number) => {
    const engine = new C.ClipperOffset(2, 0.02 * scale),
      out: C.Paths = []
    engine.AddPaths(paths, C.JoinType.jtMiter, C.EndType.etClosedPolygon)
    engine.Execute(out, Math.round(delta * scale))
    return out
  }
  const floor = clip(rooms.map(path), [], C.ClipType.ctUnion)
  const blocked = zones
    .filter((z) => z.kind === 'keepout')
    .flatMap((z) => resize([path(z)], (z.clearance ?? 0) + margin))
  const heated = lanes.flatMap(({ group, inset }) => resize([path(group)], -inset))
  return {
    floor: outlines(floor),
    blocked: outlines(blocked),
    free: outlines(clip(resize(floor, -margin), [...blocked, ...heated, ...reserved.map(path)])),
  }
}

// Reserve the whole floor run, including the space swept by rounded bends.
// A quarter-turn deviates by at most (1 - sqrt(1/2)) * spacing / 2 from
// its two straight legs. The lead graph uses a larger exclusion on both.
export function avoidRuns(free: Point[][], runs: Point[][], spacing: number) {
  const engine = new C.ClipperOffset(),
    mask: C.Paths = []
  engine.AddPaths(
    runs.map((ps) => ps.map(toInt)),
    C.JoinType.jtMiter,
    C.EndType.etOpenSquare,
  )
  engine.Execute(mask, Math.ceil(0.18 * spacing * scale))
  return outlines(
    clip(
      free.map((r) => r.map(toInt)),
      mask,
    ),
  )
}

// Geometric spacing check only. Buffer each path by its own design pitch,
// then subtract the union from usable floor, keeping interior rings.
export function spacingGaps(shapes: Room[], fields: { spacing: number; paths: Point[][] }[]) {
  const floor = clip(
    shapes.filter((r) => !r.kind).map(path),
    shapes.filter((r) => r.kind === 'keepout').flatMap(offset),
  )
  const masks: C.Paths = []
  for (const { spacing, paths } of fields) {
    if (!paths.length) continue
    const engine = new C.ClipperOffset(2, scale * spacing * 0.01)
    const out: C.Paths = []
    engine.AddPaths(
      paths.map((ps) => ps.map(toInt)),
      C.JoinType.jtRound,
      C.EndType.etOpenRound,
    )
    engine.Execute(out, Math.round(0.6 * spacing * scale))
    masks.push(...out)
  }
  const gaps = clip(floor, masks)
  return { rings: outlines(gaps), area: pathArea(gaps), usable: pathArea(floor) }
}
