import { wallRules, nearWall } from './setbacks.ts'
import { reserved, boilerLines } from './boiler.ts'
import { touchingSplit } from './contact.ts'
import { touches } from './connections.ts'
import { coverage, spacingGaps, palette } from './geometry.ts'
import { allShapes, valid } from './model.ts'
import type { Plan, Optimization, Room } from './model.ts'
import { schedule, defaults } from './piping.ts'
import { generateRoutes } from './routes.ts'
import { review, snapshot } from './manual.ts'
import { suggestGroups } from './grouping.ts'

export type Search = {
  plan: Plan
  tolerance: number
  reshape: boolean
  fill: boolean
  relocate?: boolean
}

export function evaluate(plan: Plan, adjusted = false) {
  const zones = plan.zones ?? []
  const routes = generateRoutes(schedule(plan, coverage(zones).usable), zones, plan.routing ?? 'spiral')
  const issues: string[] = [...(boilerLines(plan)?.warnings ?? [])]
  const banks = (plan.manifolds ?? [])
    .map((m, i) => {
      const lengths = routes
        .filter((r) => r.row.manifold?.id === m.id)
        .flatMap((r) =>
          r.loops.filter((l) => !!l.port && l.leads.length === 2 && !l.blocked).map((l) => l.total),
        )
      const min = lengths.length ? Math.min(...lengths) : 0,
        max = lengths.length ? Math.max(...lengths) : 0
      const mean = lengths.reduce((n, x) => n + x, 0) / lengths.length
      return {
        name: 'M' + (i + 1),
        min,
        max,
        count: lengths.length,
        spread: mean ? (100 * (max - min)) / mean : 0,
      }
    })
    .filter((b) => b.count)
  for (const r of routes) {
    const { group, manifold, warning } = r.row
    const complete =
      manifold &&
      r.loops.length &&
      r.loops.length === r.row.count &&
      r.loops.every((l) => l.port && l.leads.length === 2 && !l.blocked)
    const reason = !complete
      ? warning || r.issues[0] || 'Missing manifold or port.'
      : r.feedConflict
        ? 'Feeds cross or overlap.'
        : review(plan, routes, r, snapshot(r)).error
    if (reason) issues.push(group.name + ' · ' + reason)
  }
  const gaps = spacingGaps(
    [...allShapes(plan), ...reserved(plan)],
    routes.map((r) => ({
      spacing: r.row.group.lock?.spacing ?? r.row.pex.spacing,
      paths: r.loops.flatMap((l) => [l.trace, ...l.leads]),
    })),
  )
  const loops = routes.flatMap((r) => r.loops)
  const travel = loops.reduce((n, l) => n + l.travel, 0)
  const spread = Math.max(0, ...banks.map((b) => b.spread))
  return { plan, routes, banks, gaps, travel, spread, issues, adjusted, count: loops.length }
}
export type Layout = ReturnType<typeof evaluate>

// Divide automatic groups that span multiple manifolds. Keep the
// original group ID on one side and retain any custom PEX on both.
function divideGroups(plan: Plan) {
  const zones = plan.zones ?? []
  const blocked = zones.filter((g) => g.kind === 'keepout')
  const ids = new Set([...allShapes(plan), ...(plan.manifolds ?? [])].map((g) => g.id))
  let remaining = 250 - allShapes(plan).length
  let index = 1
  function split(g: Room): Room[] {
    if (
      !remaining ||
      g.kind !== 'group' ||
      g.lock ||
      g.assignment?.target !== undefined ||
      g.assignment?.pins?.length
    )
      return [g]
    const markers = (plan.manifolds ?? []).filter((m) => touches(g, m, blocked))
    if (markers.length < 2) return [g]
    const parts = touchingSplit(g, markers, blocked, 2)
    if (!parts) return [g]
    remaining--
    while (ids.has('split-' + index)) index++
    const suffix = index++
    const other = {
      ...parts[1],
      id: 'split-' + suffix,
      name: g.name + ' · ' + (suffix + 1),
      color: ((g.color ?? 0) + 1) % palette.length,
    }
    return [...split(parts[0]), ...split(other)]
  }
  const divided = { ...plan, zones: zones.flatMap(split) }
  return divided.zones.length !== zones.length && valid(allShapes(divided)) ? divided : plan
}

// A move transfers the same strip between two adjacent rectangles. Leave
// polygons, locks, assignments, shared partial walls and the exterior intact.
function* seams(plan: Plan) {
  const zones = plan.zones ?? []
  const groups = zones.filter((g) => g.kind === 'group' && !g.lock && !g.points)
  for (const axis of ['x', 'y'] as const) {
    const across = axis === 'x' ? 'y' : 'x'
    const size = axis === 'x' ? 'w' : 'h'
    const span = axis === 'x' ? 'h' : 'w'
    for (const a of groups)
      for (const b of groups) {
        if (a === b || a[axis] + a[size] !== b[axis] || a[across] !== b[across] || a[span] !== b[span])
          continue
        const step = (a.assignment?.pex ?? plan.pex ?? defaults).spacing
        const move = (g: Room, d: number) =>
          g === a
            ? { ...a, [size]: a[size] + d }
            : g === b
              ? { ...b, [axis]: b[axis] + d, [size]: b[size] - d }
              : g
        for (const d of new Set([
          step / 2,
          -step / 2,
          step,
          -step,
          (b[size] - a[size]) / 2,
          2 * step,
          -2 * step,
          3 * step,
          -3 * step,
        ])) {
          if (!d || Math.abs(d) > Math.min(a[size], b[size]) / 4) continue
          const trial = { ...plan, zones: zones.map((g) => move(g, d)) }
          if (valid(allShapes(trial))) yield trial
        }
      }
  }
}

// Compare one movable manifold at a time, including positions at common
// group edges. Every proposal goes back through the full routing checks.
export function* positions(plan: Plan, current: Layout) {
  const banks = plan.manifolds ?? []
  const walls = wallRules(plan)
  const groups = plan.zones?.filter((g) => g.kind === 'group') ?? []
  for (const m of banks) {
    if (groups.some((g) => g.lock?.manifold === m.id)) continue
    const served = groups.filter(
      (g) =>
        g.assignment?.target === m.id ||
        (!g.assignment?.target &&
          (banks.length === 1 ||
            current.routes.some((r) => r.row.group.id === g.id && r.row.manifold?.id === m.id))),
    )
    if (!served.length) continue
    const x = Math.max(...served.map((g) => g.x)),
      y = Math.max(...served.map((g) => g.y))
    const w = Math.min(...served.map((g) => g.x + g.w)) - x,
      h = Math.min(...served.map((g) => g.y + g.h)) - y
    if (w < 0 || h < 0) continue
    const d = Math.max(0, ...walls.map((a) => a.feeds))
    const a = Math.min(w / 2, d),
      b = Math.min(h / 2, d)
    const seen = new Set<string>()
    for (const [dx, dy] of [
      [w / 2, b],
      [a, h / 2],
      [w / 2, h - b],
      [w - a, h / 2],
      [a, b],
      [w - a, b],
      [a, h - b],
      [w - a, h - b],
    ]) {
      const next = { ...m, x: x + dx, y: y + dy }
      const key = [dx, dy].join()
      if (
        seen.has(key) ||
        nearWall(next, walls) ||
        banks.some((v) => v.x === next.x && v.y === next.y) ||
        !served.every((g) => touches(g, next, plan.zones ?? []))
      )
        continue
      seen.add(key)
      yield { ...plan, manifolds: banks.map((v) => (v === m ? next : v)) }
    }
  }
}

export function compare({ plan, tolerance, reshape, fill, relocate }: Search) {
  const current = evaluate(plan)
  if (
    !plan.manifolds?.length ||
    (!plan.zones?.some((g) => g.kind === 'group' && (!g.lock || g.lock.fixed)) && !fill)
  )
    return { current, alternatives: [] as Layout[], select: 0 }
  const choices: Layout[] = []
  // Try expanding into empty floor as one group per connected region
  // before splitting it into smaller groups competing for the same ports.
  let base = plan
  if (fill) {
    const expansion = suggestGroups(plan, { replace: false, split: false })
    base = expansion.circuits.groups.some((r) => !r.manifold && expansion.added.includes(r.group))
      ? suggestGroups(plan, { replace: false, split: true }).proposed
      : expansion.proposed
  }
  const adjusted = base.zones?.length !== plan.zones?.length
  function tryPlan(p: Plan, goal: Optimization['goal'], moved: boolean) {
    const partialRows = goal === 'balance' && p.routing === 'serpentine'
    const layout = evaluate({ ...p, optimization: { goal, tolerance, partialRows } }, moved)
    if (layout.issues.length || !layout.count) return
    const existing = [current, ...choices].find(
      (o) =>
        o.count === layout.count &&
        o.travel === layout.travel &&
        o.gaps.area === layout.gaps.area &&
        o.spread === layout.spread &&
        !o.issues.length,
    )
    if (!existing) choices.push(layout)
  }
  for (const routing of ['spiral', 'serpentine'] as const) {
    for (const goal of ['balance', 'coverage', 'feeds'] as const)
      tryPlan({ ...base, routing }, goal, adjusted)
  }
  if (relocate) {
    let attempts = 0
    for (const option of positions(base, current)) {
      if (++attempts > 16) break
      tryPlan(option, base.optimization?.goal ?? 'balance', true)
    }
  }
  if (reshape) {
    const divided = divideGroups(base)
    if (divided !== base)
      for (const routing of ['spiral', 'serpentine'] as const)
        tryPlan({ ...divided, routing }, 'balance', true)
    let tried = 0
    for (const moved of seams(divided)) {
      if (tried++ >= 12) break
      for (const routing of ['spiral', 'serpentine'] as const)
        tryPlan({ ...moved, routing }, 'balance', true)
    }
  }
  const short = (l: Layout) => (l.gaps.area / Math.max(l.gaps.usable, 1)) * 100
  const score = (l: Layout) =>
    Math.max(0, l.spread - tolerance) * 3 +
    short(l) * 2 +
    l.spread * 0.15 +
    l.travel / Math.max(1, l.count) / 120
  const rank = (a: Layout, b: Layout) =>
    Number(a.spread > tolerance) - Number(b.spread > tolerance) || score(a) - score(b)
  const sorted = choices.sort(rank)
  const byGap = sorted.slice().sort((a, b) => a.gaps.area - b.gaps.area)
  const byLeads = sorted.slice().sort((a, b) => a.travel - b.travel)
  const bySpread = sorted.slice().sort((a, b) => a.spread - b.spread)
  const result = [...new Set([sorted[0], byGap[0], bySpread[0], byLeads[0], ...sorted])]
    .filter(Boolean)
    .slice(0, 3)
  return {
    current,
    alternatives: result,
    select: result.length && (current.issues.length || rank(result[0], current) < 0) ? 1 : 0,
  }
}
