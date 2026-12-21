import {
  coverage,
  footprint,
  labelPoint,
  palette,
  remainingOutlines,
  reshape,
  splitOutlines,
  vertices,
} from './geometry.ts'
import { allShapes, problem, valid } from './model.ts'
import { defaults, estimate, schedule } from './piping.ts'
import type { Plan, Room, Point } from './model.ts'

export type GroupOptions = { replace: boolean; split: boolean }

// Keep true rectangles as rectangles for shared-wall editing.
function fromPoints(pts: Point[], room: Room): Room {
  const shape = reshape(
    { id: '', name: room.name, kind: 'group', x: 0, y: 0, w: 0, h: 0, openings: [] },
    pts,
  )
  if (
    pts.length === 4 &&
    shape.points!.every((p) => (p.x === 0 || p.x === 1) && (p.y === 0 || p.y === 1)) &&
    footprint(shape) > 0
  ) {
    delete shape.points
  }
  return shape
}
function demand(plan: Plan, shape: Room, net: number) {
  const pos = labelPoint(shape, []) ?? { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 }
  const ms = plan.manifolds ?? []
  const distance = ms.length ? Math.min(...ms.map((m) => Math.hypot(pos.x - m.x, pos.y - m.y))) : 0
  return estimate(net, plan.pex ?? defaults, distance).count
}

// Balance net area instead of gross width, including the clearance around each exclusion.
function partition(plan: Plan, room: Room, shape: Room, blocked: Room[], limit: number): Room[] {
  const net = (s: Room) => coverage([s, ...blocked]).usable.get(s.id) ?? 0
  function visit(s: Room, budget: number, depth: number): Room[] {
    const area = net(s)
    if (!area) return []
    const count = demand(plan, s, area)
    if (count <= 1 || depth >= 10 || budget < 2 || count > budget) return [s]
    const target = (area * Math.floor(count / 2)) / count
    const axes: ('x' | 'y')[] = s.w >= s.h ? ['x', 'y'] : ['y', 'x']
    for (const axis of axes) {
      let lo = s[axis],
        hi = lo + (axis === 'x' ? s.w : s.h)
      let parts: Room[] = []
      for (let i = 0; i < 30; i++) {
        const at = (lo + hi) / 2
        const [first, second] = splitOutlines(s, axis, at).map((side) =>
          side.map((pts) => fromPoints(pts, room)),
        )
        const n = first.reduce((sum, r) => sum + net(r), 0)
        parts = [...first, ...second]
        if (Math.abs(n - target) < 0.00001 || hi - lo < 0.00005) break
        if (n < target) lo = at
        else hi = at
      }
      if (parts.length < 2 || parts.length > budget || !valid([{ ...s, kind: undefined }, ...parts]))
        continue
      const result: Room[] = []
      for (const [i, piece] of parts.entries()) {
        result.push(...visit(piece, budget - result.length - (parts.length - i - 1), depth + 1))
      }
      if (result.length > 1) return result
    }
    return [s]
  }
  return visit(shape, limit, 0)
}

export function suggestGroups(plan: Plan, options: GroupOptions) {
  const zones = plan.zones ?? [],
    blocked = zones.filter((s) => s.kind === 'keepout')
  const kept = options.replace ? blocked : zones
  const existing = kept.filter((r) => r.kind === 'group')
  const names = new Set(existing.map((r) => r.name))
  const ids = new Set([...allShapes(plan), ...(plan.manifolds ?? [])].map((r) => r.id))
  const added: Room[] = []
  let nextId = 1
  const capacity = 250 - plan.rooms.length - kept.length
  for (const room of plan.rooms) {
    const fragments = existing.length ? remainingOutlines(room, existing) : [vertices(room)]
    const groups: Room[] = []
    for (const points of fragments) {
      const shape = fromPoints(points, room)
      if (!valid([room, shape]) || !coverage([shape, ...blocked]).assigned) continue
      const limit = capacity - added.length - groups.length
      if (limit <= 0)
        throw Error('The plan would exceed the 250 shape limit. Reduce the number of groups.')
      groups.push(...(options.split ? partition(plan, room, shape, blocked, limit) : [shape]))
    }
    for (const [i, group] of groups.entries()) {
      const base = room.name + ' group'
      let suffix = groups.length > 1 ? i + 1 : 0
      let name = suffix ? base + ' ' + suffix : base
      while (names.has(name)) name = base + ' ' + ++suffix
      names.add(name)
      while (ids.has('generated-' + nextId)) nextId++
      added.push({
        ...group,
        name,
        id: 'generated-' + nextId++,
        color: (existing.length + added.length) % palette.length,
      })
    }
  }
  const proposed = { ...plan, zones: [...kept, ...added] }
  const shapes = allShapes(proposed)
  const error = problem(shapes)
  if (error) throw Error(error)
  const stats = coverage(shapes)
  const circuits = schedule(proposed, stats.usable)
  return { proposed, added, stats, circuits, existing }
}
