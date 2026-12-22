import type { Point } from './model.ts'

// Work in one bank's local coordinates. A pair of passes has one outer
// U-turn. A turn next to an island can continue along its far side and
// return through the untouched strip between the island and the wall.
export type Notch = { near: number; far: number; y: number; end: number; island: boolean }
type Hook = { far: number; direction: number; count: number }
export function islandTurns(
  notches: Notch[],
  start: number,
  pairs: number,
  s: number,
  span: number,
  n: number,
) {
  const hooks = new Map<number, Hook>()
  const reach = Array<number>(pairs).fill(span)
  const spans = notches.map((q) => {
    const first = Math.max(0, Math.floor((q.y - start + 1e-7) / (2 * s)))
    const last = Math.min(pairs - 1, Math.ceil((q.end - start - 1e-7) / (2 * s)) - 1)
    for (let k = first; k <= last; k++) reach[k] = Math.min(reach[k], q.near)
    return { q, first, last }
  })
  for (const { q, first, last } of spans) {
    if (!q.island || last < first) continue
    // Do not send two paths into the same pocket.
    if (
      span - q.far < 3 * s - 1e-6 ||
      spans.some((b) => b.q !== q && b.first <= last && b.last >= first)
    )
      return
    const above = first - 1,
      below = last + 1
    const full = (k: number) => reach[k] === span && !hooks.has(k)
    if (!full(above) && !full(below)) return
    const size = last - first + 1
    const top = full(above) ? (full(below) ? Math.ceil(size / 2) : size) : 0
    if (top) hooks.set(above, { far: q.far, direction: 1, count: top })
    if (size > top) hooks.set(below, { far: q.far, direction: -1, count: size - top })
  }
  // Split at cumulative tubing length, accounting for the extra turns.
  // Each cut leaves at least one complete pair for every remaining loop.
  const sums = [0]
  for (const [k, width] of reach.entries()) {
    const extra = hooks.get(k)
    sums.push(sums[k] + width + (extra ? extra.count * (span - extra.far) : 0))
  }
  const counts = []
  let i = 0
  for (let j = 1; j < n; j++) {
    const target = (sums[pairs] * j) / n,
      from = i
    i++
    while (i < pairs - (n - j) && Math.abs(sums[i + 1] - target) < Math.abs(sums[i] - target)) i++
    counts.push(i - from)
  }
  counts.push(pairs - i)
  function extend(path: Point[], y: number, sign: number, inset: number) {
    // Walk backwards so inserting one detour cannot change earlier indices.
    for (let k = path.length - 3; k >= 1; k -= 4) {
      const u = path[k],
        v = path[k + 1]
      const key = Math.floor((y + (sign * (u.y + v.y)) / 2 - start) / (2 * s))
      const hook = hooks.get(key)
      if (!hook) continue
      const rise = hook.direction * sign * s
      const base = rise > 0 ? u : v
      const outer = base.x,
        inner = hook.far + s / 2 - inset
      const points: Point[] = [base]
      for (let t = 2 * hook.count + 1; t >= 3; t -= 2) {
        const at = base.y + t * rise
        points.push(
          { x: t === 2 * hook.count + 1 ? outer : outer - s, y: at },
          { x: inner, y: at },
          { x: inner, y: at - rise },
          { x: outer - s, y: at - rise },
        )
      }
      points.push({ x: outer - s, y: base.y + rise })
      path.splice(k, 2, ...(rise > 0 ? points : points.reverse()))
    }
  }
  return { counts, extend }
}
