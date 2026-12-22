import { reserved } from './boiler.ts'
import { coverage, footprint, heatedIntersection, vertices } from './geometry.ts'
import { inch } from './heatSettings.ts'
import type { Plan, Point, Room } from './model.ts'
import { defaults } from './piping.ts'
import type { Route } from './routes.ts'
import { wallRules } from './setbacks.ts'

// Split a floor pass at every wall intersection, then classify the
// midpoint of each piece. A run on a shared wall contributes half to each.
export function lengthInRoom(room: Room, points: Point[]) {
  const poly = vertices(room)
  const edges = poly.map((a, i) => ({ a, b: poly[(i + 1) % poly.length] }))
  const eps = 1e-7
  function weight(x: number, y: number) {
    let inside = false
    for (const { a, b } of edges) {
      if (
        Math.abs((x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x)) < eps &&
        (x - a.x) * (x - b.x) + (y - a.y) * (y - b.y) < eps
      )
        return 0.5
      if (a.y > y !== b.y > y && x < a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y)) inside = !inside
    }
    return inside ? 1 : 0
  }
  let total = 0
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1],
      q = points[i]
    if (
      Math.max(p.x, q.x) < room.x ||
      Math.min(p.x, q.x) > room.x + room.w ||
      Math.max(p.y, q.y) < room.y ||
      Math.min(p.y, q.y) > room.y + room.h
    )
      continue
    const dx = q.x - p.x,
      dy = q.y - p.y,
      d = Math.hypot(dx, dy)
    if (!d) continue
    const cuts = [0, 1]
    for (const { a, b } of edges) {
      const ax = a.x - p.x,
        ay = a.y - p.y,
        ex = b.x - a.x,
        ey = b.y - a.y
      const denom = dx * ey - dy * ex
      if (Math.abs(denom) < eps) {
        if (Math.abs(ax * dy - ay * dx) < eps) {
          const t = (ax * dx + ay * dy) / (d * d)
          if (t > 0 && t < 1) cuts.push(t)
        }
        continue
      }
      const t = (ax * ey - ay * ex) / denom,
        u = (ax * dy - ay * dx) / denom
      if (t > 0 && t < 1 && u >= -eps && u <= 1 + eps) cuts.push(t)
    }
    cuts.sort((a, b) => a - b)
    for (let j = 1; j < cuts.length; j++) {
      const t = (cuts[j - 1] + cuts[j]) / 2
      total += (cuts[j] - cuts[j - 1]) * d * weight(p.x + t * dx, p.y + t * dy)
    }
  }
  return total
}

export function measureFloor(plan: Plan, routes?: Route[]) {
  const blocked = [...(plan.zones ?? []).filter((r) => r.kind === 'keepout'), ...reserved(plan)]
  const groups = (plan.zones ?? []).filter((r) => r.kind === 'group')
  const available = coverage([...plan.rooms, ...blocked]).usable
  const walls = new Map(plan.rooms.map((r) => [r, { outside: 0, glass: 0, doors: 0 }]))
  wallRules(plan, (r, a, b) => {
    const w = walls.get(r)!
    w.outside += inch * Math.hypot(a.x - b.x, a.y - b.y)
    // Opening fractions use the left/top of the bounding rectangle, even
    // on south and west walls. Include only the exposed portion.
    for (const o of r.openings) {
      const horizontal = o.side === 'n' || o.side === 's'
      const u = horizontal ? 'x' : 'y',
        v = horizontal ? 'y' : 'x'
      const at = r[v] + (o.side === 's' ? r.h : o.side === 'e' ? r.w : 0)
      if (Math.abs(a[v] - at) > 1e-6 || Math.abs(b[v] - at) > 1e-6) continue
      const mid = r[u] + (horizontal ? r.w : r.h) * o.fraction
      w[o.kind === 'window' ? 'glass' : 'doors'] +=
        inch *
        Math.max(
          0,
          Math.min(Math.max(a[u], b[u]), mid + o.width / 2) -
            Math.max(Math.min(a[u], b[u]), mid - o.width / 2),
        )
    }
  })
  return plan.rooms.map((room) => {
    const floor = footprint(room) * inch ** 2
    const portions = groups
      .filter(
        (g) =>
          room.x < g.x + g.w && room.x + room.w > g.x && room.y < g.y + g.h && room.y + room.h > g.y,
      )
      .map((g) => {
        const route = routes?.find((r) => r.row.group.id === g.id)
        const pex = g.assignment?.pex ?? plan.pex ?? defaults
        const area = heatedIntersection(room, g, blocked) * inch ** 2
        const weights = (route?.loops ?? [])
          .map((loop) => ({ loop, length: lengthInRoom(room, loop.trace) }))
          .filter((w) => w.length > 1e-5)
        return {
          area,
          weights,
          group: g,
          size: pex.size,
          spacing: (g.lock?.spacing ?? pex.spacing) * inch,
        }
      })
      .filter((p) => p.area > 1e-6)
    const active = portions.reduce((n, p) => n + p.area, 0)
    return {
      room,
      floor,
      net: (available.get(room.id) ?? 0) * inch ** 2,
      active,
      portions,
      ...walls.get(room)!,
    }
  })
}
export type Floor = ReturnType<typeof measureFloor>
