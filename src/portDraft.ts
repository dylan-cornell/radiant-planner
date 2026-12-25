import type { FeedIssue } from './feeds.ts'
import { snapshot, review, validLock, type RouteLock, type RunPath } from './manual.ts'
import type { Plan } from './model.ts'
import { lockedLoops, type Route } from './routes.ts'
import { connectPort } from './ports.ts'

// Geometry stays in floor order. Editing a port changes the two endpoints
// and the schedule together, without permuting passes, locks or history.
export type Draft = Map<Route, RouteLock>
type Slot = { route: Route; index: number; reserved: boolean }
export function startDraft(routes: Route[], active: Route) {
  const draft: Draft = new Map()
  const m = active.row.manifold
  for (const r of routes) {
    if (
      r === active ||
      (m &&
        r.row.manifold?.id === m.id &&
        r.loops.length &&
        r.loops.length === r.row.ports.length &&
        r.loops.every((l) => l.port && !l.blocked && l.leads.length === 2))
    )
      draft.set(r, snapshot(r))
  }
  return draft
}
export function slots(routes: Route[], draft: Draft, active: Route) {
  const m = active.row.manifold
  const bank = new Map<number, Slot>()
  if (m)
    for (const r of routes) {
      if (r.row.manifold?.id !== m.id) continue
      const lock = draft.get(r)
      const ports = lock?.ports ?? r.row.ports
      ports.forEach((port, index) => {
        if (port) bank.set(port, { route: r, index, reserved: !lock })
      })
    }
  return bank
}
export function setPath(draft: Draft, route: Route, index: number, run: RunPath) {
  const lock = draft.get(route)!
  if (lock.runs[index] === run) return draft
  const runs = lock.runs.slice()
  runs[index] = run
  return new Map(draft).set(route, { ...lock, runs })
}

export function assignPort(
  routes: Route[],
  draft: Draft,
  route: Route,
  index: number,
  port: number,
  trim = 0,
) {
  const m = route.row.manifold
  const lock = draft.get(route)
  if (!m || !lock || !lock.ports[index] || !Number.isInteger(port) || port < 1 || port > m.ports)
    return draft
  const from = lock.ports[index]
  const other = slots(routes, draft, route).get(port)
  if (other?.reserved || (from === port && lock.runs[index].toPort && !trim)) return draft
  const next = new Map(draft)
  function move(r: Route, i: number, n: number, drop: number) {
    const group = next.get(r)!
    const runs = group.runs.slice(),
      ports = group.ports.slice()
    ports[i] = n
    runs[i] = connectPort(runs[i], m!, n, true, drop)
    next.set(r, { ...group, runs, ports })
  }
  move(route, index, port, trim)
  if (other && from !== port) move(other.route, other.index, from, 0)
  return next
}

export function changes(base: Draft, draft: Draft, route: Route) {
  const original = base.get(route)!
  const current = draft.get(route)!
  return current.runs.flatMap((r, i) =>
    r !== original.runs[i] || current.ports[i] !== original.ports[i] ? [i] : [],
  )
}

// Use the same set of protected runs for validation and persistence.
// Port swaps count as edits on both sides, even across groups.
function lockForSave(base: Draft, draft: Draft, route: Route, active: Route, index?: number) {
  const lock = draft.get(route)!
  const saved = route.row.group.lock
  if (index === undefined || (saved && !saved.fixed)) return lock
  const fixed = new Set([...(saved?.fixed ?? []), ...changes(base, draft, route)])
  if (route === active) fixed.add(index)
  return fixed.size < lock.runs.length ? { ...lock, fixed: [...fixed] } : lock
}

export function reviewDraft(
  plan: Plan,
  routes: Route[],
  base: Draft,
  draft: Draft,
  active: Route,
  details?: FeedIssue[],
  partialIndex?: number,
) {
  const touched = Array.from(draft.keys()).filter((r) => r === active || changes(base, draft, r).length)
  // Validate against the other ends of swaps as they now stand, including
  // neighbors in another group on this manifold.
  const preview = routes.map((r) => {
    const lock = draft.get(r)
    return lock && touched.includes(r) && validLock(lock)
      ? { ...r, loops: lockedLoops(r.row, lock) }
      : r
  })
  const check = (r: Route) =>
    review(
      plan,
      preview,
      preview[routes.indexOf(r)],
      lockForSave(base, draft, r, active, partialIndex),
      details,
    )
  const result = check(active)
  let error = result.error
  for (const r of touched) {
    if (error) break
    if (r !== active) {
      const problem = check(r).error
      if (problem) error = r.row.group.name + ' · ' + problem
    }
  }
  return { ...result, error, preview, touched }
}

export function saveDraft(
  plan: Plan,
  base: Draft,
  draft: Draft,
  active: Route,
  index: number,
  partial: boolean,
): Plan {
  const updated = new Map<string, RouteLock>()
  for (const route of draft.keys()) {
    const changed = changes(base, draft, route)
    if (route !== active && !changed.length) continue
    updated.set(
      route.row.group.id,
      lockForSave(base, draft, route, active, partial ? index : undefined),
    )
  }
  return {
    ...plan,
    zones: plan.zones?.map((g) => {
      const lock = updated.get(g.id)
      return lock ? { ...g, lock } : g
    }),
  }
}
