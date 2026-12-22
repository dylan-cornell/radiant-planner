import { wallRules } from './setbacks.ts'
import { reserved } from './boiler.ts'
import {
  coverage,
  availableOutlines,
  containsPoint,
  clearPoint,
  footprint,
  palette,
  remainingOutlines,
  reshape,
  splitOutlines,
  vertices,
} from './geometry.ts'
import { allShapes, problem, valid } from './model.ts'
import { touchingSplit } from './contact.ts'
import { connectionPlanner, requiresContact } from './connections.ts'
import { defaults, estimate, schedule, sizeFor, maxPorts } from './piping.ts'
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
  const pex = plan.pex ?? defaults
  const initial = estimate(net, pex, 0)
  const ms = (plan.manifolds ?? []).filter((m) => !requiresContact(plan) || containsPoint(shape, m))
  if (!ms.length || !initial.count || initial.count > maxPorts) return initial
  const candidate = { ...plan, zones: [...(plan.zones ?? []), shape] }
  const connect = connectionPlanner(candidate, pex.spacing)
  const options = ms
    .map((m) => sizeFor(candidate, shape, net, m, connect))
    .filter((o) => !o.reason)
    .sort((a, b) => a.count * a.leads - b.count * b.leads)
  return options.find((o) => o.count <= o.manifold.ports) ?? options[0] ?? initial
}

// Balance net area instead of gross width, including the clearance around each exclusion.
function partition(
  plan: Plan,
  room: Room,
  shape: Room,
  blocked: Room[],
  limit: number,
  maxDepth: number,
): Room[] {
  const mains = reserved(plan)
  const net = (s: Room) => coverage([s, ...blocked, ...mains]).usable.get(s.id) ?? 0
  function visit(s: Room, budget: number, depth: number): Room[] {
    const area = net(s)
    if (!area) return []
    const sizing = demand(plan, s, area)
    // Separate scan lines within a tapered tip are not a reason to keep
    // cutting the same tip. Split only when the tubing budget calls for it.
    const pex = plan.pex ?? defaults
    const count = requiresContact(plan)
      ? estimate(area, pex, Math.max(0, sizing.leads / 2 - pex.allowance)).count
      : sizing.count
    if (requiresContact(plan)) {
      const markers = plan.manifolds!.filter((m) => containsPoint(s, m) && clearPoint(m, blocked))
      if (!markers.length) return []
      if ((count < 2 && markers.length === 1) || budget < 2 || depth >= maxDepth) return [s]
      const pieces = touchingSplit(s, markers, blocked, Math.max(2, count))
      if (!pieces) return [s]
      const first = visit(pieces[0], budget - 1, depth + 1)
      const second = visit(pieces[1], budget - first.length, depth + 1)
      return first.length && second.length ? [...first, ...second] : [s]
    }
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
      // Give the more distant half less floor area. Re-cut once using the
      // remaining per-loop budget of the two prospective groups.
      if (
        plan.manifolds?.length &&
        parts.length === 2 &&
        !s.points &&
        Math.abs(area - s.w * s.h) < 1e-5
      ) {
        const [a, b] = parts.sort((a, b) => a[axis] - b[axis])
        const limit = (plan.pex ?? defaults).limit
        const first = (limit - demand(plan, a, net(a)).leads) * Math.floor(count / 2)
        const second = (limit - demand(plan, b, net(b)).leads) * Math.ceil(count / 2)
        if (first > 0 && second > 0) {
          const at = s[axis] + ((axis === 'x' ? s.w : s.h) * first) / (first + second)
          const balanced = splitOutlines(s, axis, at)
            .flat()
            .map((pts) => fromPoints(pts, room))
          if (valid([{ ...s, kind: undefined }, ...balanced])) parts = balanced
        }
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

function generate(plan: Plan, options: GroupOptions, maxDepth: number) {
  const zones = plan.zones ?? [],
    blocked = zones.filter((s) => s.kind === 'keepout')
  const kept = options.replace ? zones.filter((r) => r.kind === 'keepout' || r.lock) : zones
  const existing = kept.filter((r) => r.kind === 'group')
  const names = new Set(existing.map((r) => r.name))
  const ids = new Set([...allShapes(plan), ...(plan.manifolds ?? [])].map((r) => r.id))
  const added: Room[] = []
  let nextId = 1
  const capacity = 250 - plan.rooms.length - kept.length
  const strict = requiresContact(plan)
  const separate = wallRules(plan).some((w) => w.interior && w.floor)
  const pieces = strict
    ? (separate
        ? plan.rooms.flatMap((r) => remainingOutlines(r, existing))
        : availableOutlines(plan.rooms, existing)
      ).map((pts) => {
        const shape = fromPoints(pts, plan.rooms[0])
        const owner = plan.rooms.find((r) => valid([r, shape]))
        return { ...shape, kind: undefined, name: owner?.name ?? 'Floor' }
      })
    : plan.rooms
  for (const room of pieces) {
    const fragments = !strict && existing.length ? remainingOutlines(room, existing) : [vertices(room)]
    const groups: Room[] = []
    for (const points of fragments) {
      const shape = fromPoints(points, room)
      if (strict && !plan.manifolds!.some((m) => containsPoint(shape, m) && clearPoint(m, blocked)))
        continue
      if (!valid([room, shape]) || !coverage([shape, ...blocked]).assigned) continue
      const limit = capacity - added.length - groups.length
      if (limit <= 0)
        throw Error('The plan would exceed the 250 shape limit. Reduce the number of groups.')
      groups.push(
        ...(options.split
          ? partition({ ...plan, zones: [...kept, ...added] }, room, shape, blocked, limit, maxDepth)
          : [shape]),
      )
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
  const stats = coverage([...shapes, ...reserved(proposed)])
  const circuits = schedule(proposed, stats.usable)
  return { proposed, added, stats, circuits, existing }
}

// Tapered groups may need extra ports for disconnected scan lines. Keep
// larger groups if that lets every new group connect to its own manifold.
export function suggestGroups(plan: Plan, options: GroupOptions) {
  const initial = generate(plan, options, 8)
  if (!options.split || !requiresContact(plan)) return initial
  const feasible = (result: typeof initial) =>
    result.circuits.groups.every((r) => !result.added.includes(r.group) || (!!r.manifold && !r.warning))
  if (feasible(initial)) return initial
  for (const depth of [2, 1, 0]) {
    const alternate = generate(plan, options, depth)
    if (feasible(alternate) && alternate.stats.remaining <= initial.stats.remaining + 0.01)
      return alternate
  }
  return initial
}
