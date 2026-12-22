import type { Band } from './corridor.ts'
import type { Plan } from './model.ts'
import { field, type Route, type Loop } from './routes.ts'
import { review, snapshot, type RouteLock } from './manual.ts'

export function divisionsOf(route: Route) {
  const { row, loops } = route
  if (
    !row.manifold ||
    loops.length < 2 ||
    (row.group.lock && !row.group.lock.divisions) ||
    loops.some((l) => !l.band || !l.port || l.blocked || l.leads.length !== 2)
  )
    return
  return loops.map((l) => l.band!)
}

export function seams(bands: Band[], movable: boolean) {
  const result: number[] = []
  for (let i = 0; i < bands.length - 1; i++) {
    if (bands[i].side === bands[i + 1].side) result.push(i)
    else if (movable) result.push(-1)
  }
  return result
}

// One extra outward pass must come back to the same bank. Moving both
// passes together keeps the port order and all other strip depths intact.
export function moveSeam(bands: Band[], i: number, firstPairs: number, spacing: number) {
  const a = bands[i],
    b = bands[i + 1]
  const delta = firstPairs - a.pairs
  if (!Number.isInteger(delta) || !delta || a.side !== b.side || firstPairs < 1 || b.pairs <= delta)
    return bands
  return bands.map((band, j) => {
    if (j === i) return { ...a, pairs: firstPairs, share: 0 }
    if (j === i + 1) return { ...b, pairs: b.pairs - delta, low: b.low + delta * spacing * 2 }
    return band
  })
}

export function draftDivision(plan: Plan, routes: Route[], route: Route, divisions: Band[]) {
  const { row, pattern } = route
  const base = snapshot(route)
  try {
    const { loops }: { loops: Loop[] } = field(
      {
        ...row,
        divisions,
        count: base.runs.length,
        group: { ...row.group, lock: undefined },
        pex: { ...row.pex, spacing: base.spacing },
      },
      plan.zones ?? [],
      pattern,
      () => undefined,
    )
    if (loops.length !== divisions.length || loops.some((l) => !l.band))
      throw Error('The number of loops changed. Regenerate this group first.')
    const lock: RouteLock = {
      ...base,
      divisions: loops.map((l) => l.band!),
      runs: loops.map(({ points, leads }) => ({ points, leads })),
    }
    const result = review(plan, routes, route, lock)
    return { ...result, lock }
  } catch (error) {
    return {
      loops: [],
      lock: undefined,
      error: error instanceof Error ? error.message : 'Unable to build the selected division.',
    }
  }
}
