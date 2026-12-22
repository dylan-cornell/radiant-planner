import type { Point } from './model.ts'
import type { Loop } from './routes.ts'
import type { Pex } from './piping.ts'

// Signed length changes to strips i and i+1 at their shared boundary.
// Only serpentine strips on the same side of a feed corridor can share rows.
type Transfer = { left: number; right: number; apply?: (paths: Point[][]) => void }
type State = Transfer & { cost: number; previous?: State }

function boundary(loops: Loop[], i: number, s: number) {
  const options: Transfer[] = [{ left: 0, right: 0 }]
  const a = loops[i],
    b = loops[i + 1]
  if (!b || a.direction.x !== b.direction.x || a.direction.y !== b.direction.y) return options
  const x = a.direction.x ? 'x' : 'y',
    y = x === 'x' ? 'y' : 'x'
  const sign = a.direction[x]
  const firstA = a.start[y] > a.end[y],
    firstB = b.start[y] < b.end[y]
  const upper = firstA ? a.start : a.end,
    lower = firstB ? b.start : b.end
  if (Math.abs(lower[y] - upper[y] - s) > 1e-6) return options
  // Use coordinates increasing away from the feed corridor, including
  // on the mirrored and transposed sides of a manifold.
  const outer = (l: Loop, first: boolean) => sign * l.points.at(first ? 1 : -2)![x]
  const loss = (6 * (2 - Math.PI / 2) * s) / 2 // six additional rounded quarter turns
  for (const forward of [true, false]) {
    const donor = forward ? i : i + 1,
      receiver = forward ? i + 1 : i
    const start = forward ? firstA : firstB,
      enter = forward ? firstB : firstA
    const tip = outer(loops[donor], start)
    const adjacent = outer(loops[receiver], enter)
    const from = forward ? upper : lower,
      to = forward ? lower : upper
    // Retain a pitch on either side of every new turn. A shorter
    // neighboring pass (e.g. at a keep-out) limits the dogleg too.
    const min = Math.max(sign * from[x] + s, sign * to[x])
    const max = Math.min(tip, adjacent) - 3 * s
    if (min > max) continue
    // Bound the number of cut positions even for unusually long rows.
    const steps = Math.min(48, Math.ceil((max - min) / s))
    for (let j = 0; j <= steps; j++) {
      const cut = max - ((max - min) * j) / Math.max(1, steps)
      const amount = 2 * (tip - cut)
      options.push({
        left: forward ? -amount : amount - loss,
        right: forward ? amount - loss : -amount,
        apply(paths) {
          const shorten = paths[donor],
            extend = paths[receiver]
          const k = start ? 1 : shorten.length - 3
          for (const index of [k, k + 1]) shorten[index] = { ...shorten[index], [x]: sign * cut }
          const point = (u: number, v: number) => ({ ...to, [x]: sign * u, [y]: v })
          const far = 2 * from[y] - to[y]
          const pickup = [
            point(cut + s, to[y]),
            point(cut + s, far),
            point(tip, far),
            point(tip, from[y]),
            point(cut + 2 * s, from[y]),
            point(cut + 2 * s, to[y]),
          ]
          extend.splice(enter ? 1 : extend.length - 1, 0, ...(enter ? pickup : pickup.reverse()))
        },
      })
    }
  }
  return options
}

// Dynamic programming over the strip boundaries. For each possible
// outgoing transfer retain the cheapest prefix, including actual feed
// lengths and both end allowances. The last boundary has zero flow.
export function balanceRows(loops: Loop[], pex: Pex) {
  const s = pex.spacing
  const target = loops.reduce((n, l) => n + l.total, 0) / loops.length
  let states: State[] = [{ left: 0, right: 0, cost: 0 }]
  for (const [i, l] of loops.entries()) {
    states = boundary(loops, i, s).map((option) => {
      let cost = Infinity,
        previous: State | undefined
      for (const prev of states) {
        // A two-pass strip has just one outer turn to give away.
        if (l.points.length === 4 && prev.apply && option.apply && (prev.right < 0 || option.left < 0))
          continue
        const length = l.total + prev.right + option.left
        const error = (length - target) ** 2 + 1000 * Math.max(0, length - pex.limit) ** 2
        const score = prev.cost + error
        if (score < cost) {
          cost = score
          previous = prev
        }
      }
      // Avoid adding a pickup for a negligible improvement in balance.
      return { ...option, cost: cost + (option.apply ? 9 * s * s : 0), previous }
    })
  }
  const paths = loops.map((l) => l.points.slice())
  let changed = false
  for (let state: State | undefined = states[0]; state; state = state.previous)
    if (state.apply) {
      state.apply(paths)
      changed = true
    }
  return changed ? paths : undefined
}
