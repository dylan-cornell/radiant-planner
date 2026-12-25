import { loopLabel, portPoint } from './ports.ts'
import { leadTurn, removeBendTail, validRadius, type LeadPoint } from './leadBends.ts'
import {
  checkFeeds,
  inCorridor,
  outgoing,
  connectionConflict,
  type Outgoing,
  type FeedIssue,
  type DiagonalOverride,
} from './feeds.ts'
import { wallRules, wallProblem } from './setbacks.ts'
import { reserved } from './boiler.ts'
import { lockedLoops } from './routes.ts'
import type { Pattern, Plan, Point, Room } from './model.ts'
import type { Loop, Route } from './routes.ts'
import { pathInside, requiresContact } from './connections.ts'
import { connectionRegion } from './geometry.ts'
import { crossesFloor, floorProblem, pathProblem } from './crossings.ts'

export type RunPath = {
  toPort?: boolean
  connectionOverride?: number
  diagonalOverride?: DiagonalOverride
  pattern?: Pattern
  points: Point[]
  leads: LeadPoint[][]
}
export type RouteLock = {
  divisions?: import('./corridor.ts').Band[]
  pattern: Pattern
  spacing: number
  manifold?: string
  ports: number[]
  runs: RunPath[]
  fixed?: number[]
}

const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)
export function snapshot(route: Route): RouteLock {
  return {
    pattern: route.pattern,
    spacing: route.row.group.lock?.spacing ?? route.row.pex.spacing,
    manifold: route.row.manifold?.id,
    ports: route.loops.map((l) => l.port ?? 0),
    runs: route.loops.map(
      ({ points, leads, curves, pattern, toPort, connectionOverride, diagonalOverride }) => ({
        points,
        leads: curves?.map((c) => c.controls) ?? leads,
        ...(pattern && pattern !== route.pattern ? { pattern } : {}),
        ...(toPort ? { toPort } : {}),
        ...(connectionOverride ? { connectionOverride } : {}),
        ...(diagonalOverride ? { diagonalOverride } : {}),
      }),
    ),
  }
}

export function withLock(plan: Plan, id: string, lock?: RouteLock): Plan {
  return { ...plan, zones: plan.zones?.map((g) => (g.id === id ? { ...g, lock } : g)) }
}

// Store only control points and requested radii. Rebuild geometry and totals.
export function validLock(lock: RouteLock) {
  if (
    !lock ||
    !['spiral', 'serpentine'].includes(lock.pattern) ||
    !Number.isFinite(lock.spacing) ||
    lock.spacing < 1 ||
    lock.spacing > 48 ||
    (lock.manifold !== undefined && (typeof lock.manifold !== 'string' || !lock.manifold)) ||
    !Array.isArray(lock.runs) ||
    !lock.runs.length ||
    lock.runs.length > 48 ||
    (lock.divisions !== undefined &&
      (lock.fixed !== undefined ||
        !lock.manifold ||
        !Array.isArray(lock.divisions) ||
        lock.divisions.length !== lock.runs.length ||
        lock.divisions.length < 2 ||
        !lock.divisions.every(
          (b, i, list) =>
            b &&
            ['x', 'y'].includes(b.axis) &&
            b.axis === list[0].axis &&
            b.center === list[0].center &&
            [b.center, b.low].every((v) => Number.isFinite(v) && Math.abs(v) < 1e6) &&
            (b.side === 1 || b.side === -1) &&
            Number.isInteger(b.pairs) &&
            b.pairs >= 1 &&
            b.pairs <= 1024 &&
            Number.isInteger(b.share) &&
            Math.abs(b.share) <= 49 &&
            (!b.share || (lock.pattern === 'serpentine' && list[i + 1]?.side === b.side)) &&
            (!i ||
              b.side > list[i - 1].side ||
              (b.side === list[i - 1].side &&
                Math.abs(b.low - list[i - 1].low - 2 * list[i - 1].pairs * lock.spacing) < 1e-5)),
        ))) ||
    (lock.fixed !== undefined &&
      (!Array.isArray(lock.fixed) ||
        !lock.fixed.length ||
        lock.fixed.length >= lock.runs.length ||
        new Set(lock.fixed).size !== lock.fixed.length ||
        !lock.fixed.every((i) => Number.isInteger(i) && i >= 0 && i < lock.runs.length))) ||
    !Array.isArray(lock.ports) ||
    lock.ports.length !== lock.runs.length ||
    !lock.ports.every((n) => (lock.manifold ? Number.isInteger(n) && n >= 1 && n <= 48 : n === 0)) ||
    (lock.manifold && new Set(lock.ports).size !== lock.ports.length)
  )
    return false
  let count = 0
  function path(points: Point[]) {
    if (!Array.isArray(points) || points.length < 2 || (count += points.length) > 4096) return false
    return points.every(
      (p, i) =>
        p &&
        [p.x, p.y].every((n) => Number.isFinite(n) && Math.abs(n) < 1e6) &&
        (!i || distance(points[i - 1], p) > 1e-6),
    )
  }
  return lock.runs.every(
    (r) =>
      r &&
      (r.toPort === undefined || (r.toPort === true && !!lock.manifold && !lock.divisions)) &&
      (r.diagonalOverride === undefined ||
        (!!lock.manifold &&
          !lock.divisions &&
          ['supply', 'return', 'both'].includes(r.diagonalOverride))) &&
      (r.connectionOverride === undefined ||
        (!!lock.manifold &&
          !lock.divisions &&
          Number.isFinite(r.connectionOverride) &&
          r.connectionOverride > 0 &&
          r.connectionOverride <= 120)) &&
      (r.pattern === undefined || r.pattern === 'serpentine' || r.pattern === 'spiral') &&
      path(r.points) &&
      Array.isArray(r.leads) &&
      r.leads.length === (lock.manifold ? 2 : 0) &&
      r.leads.every(
        (ps) =>
          path(ps) &&
          ps.every(
            (p, i) =>
              p.bendRadius === undefined || (i > 0 && i < ps.length - 1 && validRadius(p.bendRadius)),
          ),
      ),
  )
}

// A floor pass slides normal to its direction. Moving both corners together
// retains square turns, including for a rotated serpentine field.
export function slide(points: Point[], index: number, delta: Point) {
  const a = points[index],
    b = points[index + 1],
    len = distance(a, b)
  if (!len) return points
  const x = (a.y - b.y) / len,
    y = (b.x - a.x) / len
  const shift = delta.x * x + delta.y * y
  return points.map((p, i) =>
    i === index || i === index + 1 ? { x: p.x + x * shift, y: p.y + y * shift } : p,
  )
}

// A pass is indexed by its first vertex. Never delete the last remaining pass.
export function trimPass(points: Point[], pass: number) {
  if (points.length < 3) return points
  if (pass === 0) return points.slice(1)
  if (pass === points.length - 2) return points.slice(0, -1)
  return points
}

// Project onto the actual pass (which may be rotated) before snapping.
// Dragging cannot reverse a pass or collapse it into its neighbor.
export function resizePass(points: Point[], end: 'start' | 'end', delta: Point, step: number) {
  const i = end === 'start' ? 0 : points.length - 1
  const tip = points[i],
    corner = points[i === 0 ? 1 : i - 1]
  const length = distance(tip, corner)
  if (length <= 1e-6) return points
  const x = (tip.x - corner.x) / length,
    y = (tip.y - corner.y) / length
  const shift = Math.round((delta.x * x + delta.y * y) / step) * step
  const move = Math.max(shift, Math.min(step, length) - length)
  if (!move) return points
  const next = points.slice()
  next[i] = { x: tip.x + x * move, y: tip.y + y * move }
  return next
}

export function editPath(run: RunPath, part: number, path: Point[]): RunPath {
  if (part !== 0) {
    const leads = run.leads.map((p, i) => (i === part - 1 ? path : p))
    return removeBendTail({ ...run, leads }, part - 1)
  }
  const leads = run.leads.map((ps, i) => {
    const tip = i ? path.at(-1)! : path[0]
    const next = ps.slice()
    // A trimmed endpoint can land exactly on the last manually placed bend.
    if (next.length > 2 && distance(next[i ? 1 : next.length - 2], tip) <= 1e-6)
      next.splice(i ? 1 : next.length - 2, 1)
    next[i ? 0 : next.length - 1] = tip
    return next
  })
  return leads.reduce((next, _, i) => removeBendTail(next, i), { ...run, points: path, leads })
}

// Open runs in a partial lock are a fallback draft. Their mutual feed
// conflicts stay visible in generateRoutes until the user resolves them.
function fixedLoops(lock: RouteLock, loops: Loop[]) {
  return new Set(lock.fixed ? lock.fixed.map((i) => loops[i]) : loops)
}

export function lockProblem(
  plan: Plan,
  group: Room,
  lock: RouteLock,
  loops: Loop[],
  details?: FeedIssue[],
) {
  const m = plan.manifolds?.find((m) => m.id === lock.manifold)
  if (lock.manifold && !m) return 'The locked manifold was removed.'
  const minimum = (group.assignment?.pex ?? plan.pex)?.radius
  if (
    m?.feeds?.integrated &&
    minimum &&
    lock.runs.some((run) =>
      run.leads.some((path) =>
        path.some((p, i) => leadTurn(path, i) && (p.bendRadius ?? 0) < minimum - 1e-6),
      ),
    )
  )
    return 'Round each feed turn to at least the PEX minimum bend radius.'
  for (const loop of loops)
    for (const [i, curve] of (loop.curves ?? []).entries())
      if (curve.error) return (i ? 'Return' : 'Supply') + ' · ' + curve.error
  if (loops.some((l) => inCorridor(m, l.points)))
    return 'Floor passes cannot enter the reserved feed corridor.'
  const fixed = fixedLoops(lock, loops)
  const check = checkFeeds(m, loops, details, fixed)
  if (check.problem) return check.problem
  const wallError = wallProblem(wallRules(plan), loops)
  if (wallError) return wallError
  const zones = [...(plan.zones ?? []), ...reserved(plan)]
  const local = pathInside(connectionRegion([group], zones, 0).free)
  const feeds = requiresContact(plan) ? local : pathInside(connectionRegion(plan.rooms, zones, 0).free)
  const previous: { feed: Outgoing; fixed: boolean }[] = []
  for (const [i, l] of loops.entries()) {
    const issue = floorProblem(loops, i)
    if (issue) return issue
    if (!local(l.points) || l.bends.some((chord) => !local(chord)))
      return (
        'Floor tubing leaves the group or enters a keep-out or its clearance.' +
        (plan.boiler ? ' Check boiler lines.' : '')
      )
    for (const [j, path] of l.leads.entries()) {
      const terminal = j ? l.end : l.start
      const feed = outgoing(m, l, j)
      const outward = feed.path
      if (!m) return 'The locked manifold was removed.'
      const target = l.toPort ? portPoint(m, lock.ports[i]) : m
      if (distance(outward[0], target) > 1e-6)
        return l.toPort
          ? 'The assigned port moved. Check manifold position, orientation and port spacing.'
          : 'The manifold moved away from the locked feeds.'
      if (distance(outward.at(-1)!, terminal) > 1e-6) return 'A feed is detached from its floor run.'
      const error = pathProblem(path, false)
      if (error) return error
      if (!feeds(path))
        return (
          'A feed leaves the allowed area or enters a keep-out.' +
          (plan.boiler ? ' Check boiler lines.' : '')
        )
      if (crossesFloor(path, terminal, loops)) return 'A feed crosses a floor run.'
      if (previous.some((p) => (p.fixed || fixed.has(l)) && connectionConflict(p.feed, feed)))
        return 'Two feeds cross or overlap. Adjust the leads or review the connection circle.'
      previous.push({ feed, fixed: fixed.has(l) })
    }
  }
  return ''
}

// Offset the middle third. This gives the user a new parallel pass and
// two square turns to drag independently around an obstacle.
export function jog(points: Point[], i: number, offset: number) {
  const a = points[i],
    b = points[i + 1]
  const step = (n: number) => ({ x: a.x + n * (b.x - a.x), y: a.y + n * (b.y - a.y) })
  const p = step(1 / 3),
    q = step(2 / 3)
  const scale = offset / distance(a, b)
  const shifted = slide([p, q], 0, { x: (a.y - b.y) * scale, y: (b.x - a.x) * scale })
  return [...points.slice(0, i + 1), p, ...shifted, q, ...points.slice(i + 1)]
}

export function review(
  plan: Plan,
  routes: Route[],
  route: Route,
  lock: RouteLock,
  details?: FeedIssue[],
) {
  if (
    lock.runs.some((r) =>
      [r.points, ...r.leads].some((path) => path.some((p, i) => i && distance(p, path[i - 1]) <= 1e-6)),
    )
  )
    return { error: 'A segment has no length. Move it or undo the change.', loops: [] }
  if (!validLock(lock))
    return { error: 'Check port assignments and keep the group under 4,096 route points.', loops: [] }
  const { row } = route
  const loops = lockedLoops(row, lock)
  const error = lockProblem(plan, row.group, lock, loops, details)
  if (error) return { error, loops }
  const nearby = routes
    .filter((r) => r !== route && r.row.manifold?.id === row.manifold?.id)
    .flatMap((r) => r.loops)
  const fixed = fixedLoops(lock, loops)
  const check = checkFeeds(row.manifold, [...loops, ...nearby], details, fixed)
  if (check.problem) return { error: check.problem, loops }
  const otherRoutes = routes.filter((r) => r !== route)
  const feeds = [...fixed].flatMap((l) => l.leads.map((_, i) => outgoing(row.manifold, l, i)))
  for (const other of otherRoutes) {
    for (const l of other.loops) {
      for (const [j, path] of l.leads.entries()) {
        const feed = outgoing(other.row.manifold, l, j)
        if (
          crossesFloor(path, j ? l.end : l.start, loops) ||
          feeds.some((p) => connectionConflict(p, feed))
        )
          return { error: 'This layout conflicts with a feed in another group.', loops }
      }
    }
  }
  const others = otherRoutes.flatMap((r) => r.loops)
  if (loops.some((l) => l.leads.some((path, j) => crossesFloor(path, j ? l.end : l.start, others))))
    return { error: 'A feed crosses another group’s floor run.', loops }
  const label = (i: number) => {
    const before = routes.slice(0, routes.indexOf(route)).reduce((n, r) => n + r.loops.length, 0)
    return 'Loop ' + loopLabel(row, lock.ports[i], before + i + 1)
  }
  const over = loops.findIndex((l) => l.over)
  if (over !== -1) return { error: label(over) + ' exceeds the loop length limit.', loops }
  const tight = loops.findIndex((l) => l.tight)
  if (tight !== -1)
    return { error: label(tight) + ' has a floor bend below the minimum radius.', loops }
  return { error: '', loops }
}
