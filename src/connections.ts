import { wallBands, wallRules } from './setbacks.ts'
import { reserved } from './boiler.ts'
import { avoidRuns, connectionRegion, containsPoint, clearPoint } from './geometry.ts'
import type { Point, Plan, Room } from './model.ts'
import type { Manifold } from './piping.ts'

type Edge = [Point, Point]
const eps = 1e-7
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
function edgesOf(rings: Point[][]) {
  return rings.flatMap((r) => r.map((p, i): Edge => [p, r[(i + 1) % r.length]]))
}
function on(a: Point, b: Point, p: Point) {
  return (
    Math.abs(cross(a, b, p)) < eps &&
    (p.x - a.x) * (p.x - b.x) <= eps &&
    (p.y - a.y) * (p.y - b.y) <= eps
  )
}
function inside(edges: Edge[], p: Point) {
  let hit = false
  for (const [a, b] of edges) {
    if (on(a, b, p)) return true
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y)) hit = !hit
  }
  return hit
}
function nearest(edges: Edge[], p: Point) {
  let best = Infinity,
    q: Point | undefined
  for (const [a, b] of edges) {
    const x = b.x - a.x,
      y = b.y - a.y
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y)))
    const candidate = { x: a.x + t * x, y: a.y + t * y },
      d = distance(candidate, p)
    if (d < best) {
      best = d
      q = candidate
    }
  }
  return q
}
function crosses(a: Point, b: Point, c: Point, d: Point) {
  return cross(a, b, c) * cross(a, b, d) < -eps && cross(c, d, a) * cross(c, d, b) < -eps
}
// Endpoints are in the free region. Reject proper crossings and check
// every interval between grazed vertices, including collinear boundaries.
function visible(edges: Edge[], a: Point, b: Point) {
  const cuts = [a, b]
  for (const [c, d] of edges) {
    if (crosses(a, b, c, d)) return false
    if (on(a, b, c)) cuts.push(c)
  }
  if (cuts.length > 2) cuts.sort((p, q) => distance(a, p) - distance(a, q))
  for (let i = 1; i < cuts.length; i++) {
    const p = cuts[i - 1],
      q = cuts[i]
    if (!inside(edges, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })) return false
  }
  return true
}

export function pathLength(path: Point[]) {
  return path.reduce((n, p, i) => (i ? n + distance(path[i - 1], p) : 0), 0)
}

// Only reflex vertices can be turning points of a shortest polygonal path.
// Reuse the visibility graph and shortest paths for every port on a manifold.
function network(rings: Point[][]) {
  const edges = edgesOf(rings)
  const nodes = rings.flatMap((r) =>
    r.filter((p, i) => cross(r[(i + r.length - 1) % r.length], p, r[(i + 1) % r.length]) < 0),
  )
  let links: number[][] | undefined
  function from(origin: Point) {
    if (!inside(edges, origin)) return
    const costs: number[] = [],
      prev: number[] = []
    function build() {
      if (nodes.length * nodes.length * edges.length > 8000000) return
      links ??= nodes.map((a, i) =>
        nodes.flatMap((b, j) => (j !== i && visible(edges, a, b) ? [j] : [])),
      )
      const done = new Set<number>()
      nodes.forEach((p, i) => {
        costs[i] = visible(edges, origin, p) ? distance(origin, p) : Infinity
        prev[i] = -1
      })
      for (;;) {
        let best = -1
        for (let i = 0; i < nodes.length; i++) {
          if (!done.has(i) && costs[i] < (best === -1 ? Infinity : costs[best])) best = i
        }
        if (best < 0) break
        done.add(best)
        for (const j of links[best]) {
          const next = costs[best] + distance(nodes[best], nodes[j])
          if (next < costs[j]) {
            costs[j] = next
            prev[j] = best
          }
        }
      }
    }
    return (end: Point): Point[] | undefined => {
      if (!inside(edges, end)) return
      if (visible(edges, origin, end)) return [origin, end]
      if (!costs.length) build()
      let best = Infinity,
        index = -1
      for (let i = 0; i < costs.length; i++) {
        const length = costs[i] + distance(nodes[i], end)
        if (length < best && visible(edges, nodes[i], end)) {
          best = length
          index = i
        }
      }
      if (index < 0) return
      const path = [end]
      while (index >= 0) {
        path.push(nodes[index])
        index = prev[index]
      }
      return [origin, ...path.reverse()]
    }
  }
  return { from, edges }
}

export function requiresContact(plan: Plan) {
  return plan.requireContact !== false && !!plan.manifolds?.length
}

export function touches(group: Room, m: Manifold, zones: Room[]) {
  return containsPoint(group, m) && clearPoint(m, zones)
}

// Restrict both legs to the same group, including when the floor is concave.
// Cache the graphs only for this revision of the plan.
export function connectionPlanner(plan: Plan, defaultSpacing: number): Planner {
  const mains = [...reserved(plan), ...wallBands(wallRules(plan), (w) => w.feeds)]
  if (!requiresContact(plan)) return forFloor(plan, defaultSpacing, mains)
  const graphs = new Map<Room, ReturnType<typeof forFloor>>()
  const blocked = plan.zones?.filter((z) => z.kind === 'keepout') ?? []
  return (m, end, toward, spacing, side, group, runs) => {
    if (!graphs.has(group))
      graphs.set(
        group,
        forFloor({ ...plan, rooms: [group], zones: [...blocked, group] }, defaultSpacing, mains, true),
      )
    return graphs.get(group)!(m, end, toward, spacing, side, group, runs)
  }
}
function forFloor(plan: Plan, defaultSpacing: number, mains: Room[], local = false) {
  const zones = plan.zones ?? []
  const groups = zones.filter((g) => g.kind === 'group')
  const spacing = (g: Room) => g.assignment?.pex?.spacing ?? defaultSpacing
  const minPitch = Math.min(defaultSpacing, ...groups.map(spacing))
  const margin = Math.min(0.35, minPitch * 0.08)
  const region = connectionRegion(plan.rooms, zones, margin, [], mains)
  const base = network(region.free)
  const floor = edgesOf(region.floor),
    blocks = region.blocked.map((r) => edgesOf([r]))
  // Place supply and return at different depths within the half-pitch
  // perimeter strip. These offsets are for planning, not pipe clearances.
  const channels = [0.34, 0.19].map((fraction) => {
    const masks = groups.map((group) => ({ group, inset: spacing(group) * fraction }))
    const region = connectionRegion(plan.rooms, zones, margin, masks, mains)
    return { fraction, graph: network(region.free) }
  })
  const origins = new Map<string, ReturnType<typeof prepare>>()
  function prepare(m: Manifold) {
    if (local && !touches(plan.rooms[0], m, zones)) return
    const source = { x: m.x, y: m.y }
    // An external manifold connects to the nearest exterior wall only.
    // Never snap past an exclusion or across a disconnected slab.
    const wall = inside(floor, source) ? source : nearest(floor, source)
    if (!wall) return
    const entry = inside(base.edges, wall) ? wall : nearest(base.edges, wall)
    if (!entry) return
    if (local ? !visible(floor, wall, entry) : distance(wall, entry) > margin * 2 + eps) return
    for (const block of blocks) {
      if (
        inside(block, source) ||
        inside(block, wall) ||
        block.some(([a, b]) => crosses(a, b, source, wall) || crosses(a, b, wall, entry))
      )
        return
    }
    const general = base.from(entry)
    if (!general) return
    const lanes = channels.map((c) => c.graph.from(entry))
    const prefix = [source, wall].filter((p, i) =>
      i === 0 ? distance(p, wall) > eps : distance(p, entry) > eps,
    )
    return { general, lanes, prefix, entry }
  }
  const detours = new WeakMap<Point[][], ReturnType<ReturnType<typeof network>['from']>>()
  const connect: Planner = (m, end, toward, spacing, side, _group, runs) => {
    if (!origins.has(m.id)) origins.set(m.id, prepare(m))
    const source = origins.get(m.id)
    if (!source) return
    if (runs) {
      if (!detours.has(runs))
        detours.set(runs, network(avoidRuns(region.free, runs, spacing)).from(source.entry))
      const route = detours.get(runs)
      if (!route) return
      const gap = (spacing * 0.27) / distance(end, toward)
      const gate = { x: end.x + (end.x - toward.x) * gap, y: end.y + (end.y - toward.y) * gap }
      const path = route(gate)
      if (path && inside(base.edges, end) && visible(base.edges, gate, end))
        return { points: [...source.prefix, ...path, end], shared: true }
      return
    }
    // Extend out from the end of the first/last pass into its perimeter lane.
    const gap = spacing * (0.5 - channels[side].fraction) + 0.01
    const gate = {
      x: end.x + Math.sign(end.x - toward.x) * gap,
      y: end.y + Math.sign(end.y - toward.y) * gap,
    }
    const outer = source.lanes[side]?.(gate)
    if (outer && inside(base.edges, end) && visible(base.edges, gate, end)) {
      return { points: [...source.prefix, ...outer, end], shared: false }
    }
    const path = source.general(end)
    if (path) return { points: [...source.prefix, ...path], shared: true }
  }
  return connect
}
export type Planner = (
  m: Manifold,
  end: Point,
  toward: Point,
  spacing: number,
  side: number,
  group: Room,
  runs?: Point[][],
) => { points: Point[]; shared: boolean } | undefined

export function pathInside(rings: Point[][]) {
  const edges = edgesOf(rings)
  return (path: Point[]) =>
    path.every((p, i) => inside(edges, p) && (!i || visible(edges, path[i - 1], p)))
}
