import { requiresContact, touches } from './connections.ts'
import { automaticLimit, automaticTransition, transitionLength, validFeeds } from './feeds.ts'
import { coverage } from './geometry.ts'
import { review, snapshot } from './manual.ts'
import type { Plan } from './model.ts'
import { schedule, type Manifold } from './piping.ts'
import { generateRoutes, type Route } from './routes.ts'

export type TransitionSearch = { plan: Plan; id: string }
export type TransitionResult = {
  transition: number
  routes: Route[]
  count: number
  longest: number
  limit: number
  warnings: string[]
}
export type TransitionMessage =
  | { checking: number }
  | { result: TransitionResult | null }
  | { error: string }

// A longer option is a suggestion only. The saved limit stays in force until Apply.
export const searchLimit = (m: Manifold) => Math.max(automaticLimit, transitionLength(m))

function incomplete({ row, loops, crowded, feedConflict }: Route) {
  return (
    row.warning ||
    crowded ||
    feedConflict ||
    !loops.length ||
    loops.length !== row.count ||
    (!row.group.lock &&
      row.group.assignment?.pins?.some((port, i) => port && loops[i]?.port !== port)) ||
    loops.some((l) => !l.port || l.blocked || l.leads.length !== 2 || l.over || l.tight)
  )
}

export function findTransition(
  search: TransitionSearch,
  progress?: (inches: number) => void,
): TransitionResult | null {
  const result = scan(search, progress, false)
  if (result === undefined) throw Error('Assign a heating group to this manifold first.')
  return result
}

function scan(
  { plan, id }: TransitionSearch,
  progress: ((inches: number) => void) | undefined,
  automatic: boolean,
): TransitionResult | null | undefined {
  const ms = plan.manifolds ?? []
  const m = ms.find((item) => item.id === id)
  if (!m?.feeds?.integrated || !validFeeds(m.feeds))
    throw Error('Enable integrated feeds on this manifold first.')
  const zones = plan.zones ?? []
  const usable = coverage(zones).usable
  const pattern = plan.routing ?? 'spiral'
  const original = schedule(plan, usable)
  // A failed assignment may have lost its manifold in the schedule. Include
  // pinned groups and groups for which this marker is the only possible choice.
  const selected = original.groups.map(({ group, manifold }) => {
    if (manifold) return manifold.id === id
    if (group.lock) return group.lock.manifold === id
    if (group.assignment?.target !== undefined) return group.assignment.target === id
    const eligible = requiresContact(plan) ? ms.filter((item) => touches(group, item, zones)) : ms
    return eligible.length === 1 && eligible[0].id === id
  })
  if (!selected.some(Boolean)) return undefined
  const baseline = generateRoutes(original, zones, pattern, !automatic)
  const current = transitionLength(m)
  // Feasibility can change in either direction when a fan shifts past a
  // keep-out. Scan in order, including the exact saved value for metric plans.
  const steps = Array.from({ length: Math.floor(searchLimit(m)) }, (_, i) => i + 1)
  if (!Number.isInteger(current)) steps.splice(Math.floor(current), 0, current)
  for (const transition of steps) {
    progress?.(transition)
    const next = {
      ...plan,
      manifolds: ms.map((item) => (item === m ? { ...m, feeds: { ...m.feeds, transition } } : item)),
    }
    const trial = transition === current ? original : schedule(next, usable)
    // Never improve one bank by silently reassigning groups or losing a port
    // on another bank. Unrelated existing problems can be fixed separately.
    if (
      trial.groups.some((row, i) =>
        selected[i]
          ? row.manifold?.id !== id || row.warning || !row.count
          : row.manifold?.id !== original.groups[i].manifold?.id ||
            row.ports.join() !== original.groups[i].ports.join(),
      )
    )
      continue
    const routes = trial === original ? baseline : generateRoutes(trial, zones, pattern, !automatic)
    if (
      routes.some(
        (r, i) =>
          !selected[i] &&
          (r.loops.length !== baseline[i].loops.length ||
            r.loops.some((l, j) => l.blocked && !baseline[i].loops[j].blocked) ||
            (r.feedConflict && !baseline[i].feedConflict)),
      )
    )
      continue
    const bank = routes.filter((_, i) => selected[i])
    if (bank.some(incomplete) || bank.some((r) => review(next, routes, r, snapshot(r)).error)) continue
    const runs = bank.flatMap((r) => r.loops.map((l) => ({ total: l.total, limit: r.row.pex.limit })))
    const longest = runs.reduce((a, b) => (a.total >= b.total ? a : b))
    return {
      transition,
      routes,
      count: runs.length,
      longest: longest.total,
      limit: longest.limit,
      warnings: [...new Set(bank.flatMap((r) => r.issues))],
    }
  }
  return null
}

// A null length identifies a bank that was checked but has no passing route.
// Unused manifolds are omitted. Keep geometry out of the worker response.
export type Sizing = { id: string; length: number | null }
export type SizingMessage = { checking: number; bank: number } | { sizes: Sizing[] } | { error: string }

export function sizedPlan(plan: Plan, sizes: Sizing[]): Plan {
  let changed = false
  const manifolds = plan.manifolds?.map((m) => {
    if (!automaticTransition(m)) return m
    const transition = sizes.find((s) => s.id === m.id)?.length ?? undefined
    if (m.feeds?.transition === transition) return m
    changed = true
    return { ...m, feeds: { ...m.feeds, automatic: true, transition } }
  })
  return changed ? { ...plan, manifolds } : plan
}

// Start every new layout from the same 4 ft baseline. Apply each passing
// bank before searching the next, retaining the cross-bank checks in scan.
export function sizeTransitions(plan: Plan, checking?: (bank: number, inches: number) => void) {
  const sizes: Sizing[] = []
  const base = sizedPlan(plan, [])
  for (const [i, m] of (base.manifolds ?? []).entries()) {
    if (!automaticTransition(m)) continue
    const result = scan({ plan: sizedPlan(base, sizes), id: m.id }, (n) => checking?.(i + 1, n), true)
    if (result !== undefined) sizes.push({ id: m.id, length: result?.transition ?? null })
  }
  return sizes
}
