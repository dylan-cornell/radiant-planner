import {
  connectedArea,
  containsPoint,
  coverage,
  footprint,
  reshape,
  simple,
  splitOutlines,
  vertices,
} from './geometry.ts'
import { valid } from './model.ts'
import type { Point, Room } from './model.ts'
import type { Manifold } from './piping.ts'

// A radial cut joins two points along the outline via the manifold. If
// the manifold is on an edge it is itself the first end of the cut.
type Hit = { edge: number; point: Point }
function cut(shape: Room, m: Manifold, a: Hit, b: Hit) {
  const ring = vertices(shape)
  function side(start: Hit, end: Hit) {
    const polygon = [start.point]
    for (let i = start.edge; i !== end.edge; i = (i + 1) % ring.length)
      polygon.push(ring[(i + 1) % ring.length])
    polygon.push(end.point, { x: m.x, y: m.y })
    const points = polygon.filter((p, i) => {
      const q = polygon[(i + 1) % polygon.length]
      return Math.hypot(p.x - q.x, p.y - q.y) > 0.00005
    })
    return reshape(shape, points)
  }
  return [side(a, b), side(b, a)]
}

function radialCuts(shape: Room, m: Manifold) {
  const ring = vertices(shape)
  const samples: Hit[] = []
  let anchor: Hit | undefined
  for (const [edge, p] of ring.entries()) {
    const q = ring[(edge + 1) % ring.length],
      dx = q.x - p.x,
      dy = q.y - p.y
    const length = Math.hypot(dx, dy)
    const t = ((m.x - p.x) * dx + (m.y - p.y) * dy) / (length * length)
    if (t >= -1e-9 && t <= 1 + 1e-9 && Math.hypot(p.x + t * dx - m.x, p.y + t * dy - m.y) < 0.00005)
      anchor = { edge, point: { x: m.x, y: m.y } }
    const steps = Math.ceil((24 * length) / Math.max(shape.w, shape.h))
    for (let j = 0; j < steps; j++)
      samples.push({ edge, point: { x: p.x + (dx * j) / steps, y: p.y + (dy * j) / steps } })
  }
  const result: Room[][] = []
  const stride = Math.ceil(samples.length / 160)
  for (let i = 0; i < samples.length; i += stride) {
    const end = samples[i]
    const start = anchor ?? samples[(i + Math.floor(samples.length / 2)) % samples.length]
    if (start.edge !== end.edge) result.push(cut(shape, m, start, end))
  }
  return result
}

// Prefer straight shared edges, then allow fan-shaped groups at corners.
// Never accept a cut that strands one side or loses usable floor.
export function touchingSplit(shape: Room, markers: Manifold[], blocked: Room[], count: number) {
  const candidates: Room[][] = []
  for (const axis of ['x', 'y'] as const) {
    const coords = markers.map((m) => m[axis]).sort((a, b) => a - b)
    const at = markers.length > 1 ? (coords[0] + coords.at(-1)!) / 2 : coords[0]
    const parts = splitOutlines(shape, axis, at).flat()
    if (parts.length === 2)
      candidates.push(
        parts.map((p) => {
          const piece = reshape(shape, p)
          if (!shape.points) delete piece.points
          return piece
        }),
      )
  }
  if (markers.length === 1) candidates.push(...radialCuts(shape, markers[0]))
  const total = footprint(shape)
  const net = (g: Room) => coverage([g, ...blocked]).assigned
  const area = net(shape)
  const desired = Math.floor(count / 2) / count
  const ranked: { pieces: Room[]; score: number }[] = []
  for (const pieces of candidates) {
    if (
      pieces.some((g) => g.w < 1 || g.h < 1 || !simple(g) || !markers.some((m) => containsPoint(g, m)))
    )
      continue
    const [a, b] = pieces
    if (Math.abs(footprint(a) + footprint(b) - total) > 0.0001) continue
    if (markers.length > 1 && pieces.some((g) => markers.every((m) => containsPoint(g, m)))) continue
    const fraction = Math.min(net(a), net(b)) / area
    if (fraction < desired * 0.35) continue
    const score = Math.abs(desired - fraction) + (a.points || b.points ? 0.045 : 0)
    ranked.push({ pieces, score })
  }
  return ranked
    .sort((a, b) => a.score - b.score)
    .find(
      ({ pieces }) =>
        valid([{ ...shape, kind: undefined }, ...pieces]) &&
        pieces.every((g) => connectedArea(g, blocked)),
    )?.pieces
}
