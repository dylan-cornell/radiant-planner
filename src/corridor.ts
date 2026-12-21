import type { Point, Pattern } from './model.ts'
import type { CircuitPlan } from './piping.ts'

// Alternate nested turns between the inward and outward legs. The last
// U-turn returns into the other leg, so both ends exit on the same edge.
export function spiral(width: number, rows: number, s: number) {
  // A narrow field can run out of columns before it runs out of rows.
  const turns = Math.min(rows / 2, Math.floor((width / s + 1 + 1e-8) / 2))
  const legs: Point[][] = [[], []]
  for (let i = 0; i < turns; i++) {
    const leg = legs[i % 2],
      top = i * s,
      bottom = (rows - i - 1) * s,
      right = width - i * s
    leg.push(
      { x: Math.max(i - 2, 0) * s, y: top },
      { x: right, y: top },
      { x: right, y: bottom },
      { x: Math.max(0, i - (i === turns - 1 ? 1 : 0)) * s, y: bottom },
    )
  }
  return [...legs[0], ...legs[1].reverse()]
}

export function snake(width: number, rows: number, s: number) {
  const points: Point[] = []
  for (let i = 0; i < rows; i++)
    points.push({ x: i % 2 ? width : 0, y: i * s }, { x: i % 2 ? 0 : width, y: i * s })
  return points
}

type Run = { points: Point[]; leads: Point[][] }

// Work in coordinates relative to the manifold, with the feed corridor
// along the local y axis. Each bank of strips opens onto its own side.
export function* corridors(row: CircuitPlan, pattern: Pattern) {
  const {
    group: g,
    manifold: m,
    count,
    pex: { spacing: s },
  } = row
  if (!m || m.x < g.x || m.x > g.x + g.w || m.y < g.y || m.y > g.y + g.h) return
  for (const swap of [!m.vertical, m.vertical]) {
    const left = swap ? m.y - g.y : m.x - g.x
    const right = (swap ? g.h : g.w) - left
    const height = swap ? g.w : g.h
    const top = swap ? g.x - m.x : g.y - m.y
    const world = (x: number, y: number) => ({ x: m.x + (swap ? y : x), y: m.y + (swap ? x : y) })

    function bank(span: number, side: number, n: number): Run[] {
      if (!n) return []
      // Allocate whole pairs across the bank, with the longer strips
      // nearest the manifold where their feeds are shortest.
      const pairs = Math.floor(height / (2 * s) + 1e-9)
      if (pairs < n) return []
      const order = Array.from({ length: n }, (_, i) => i)
      const distance = (i: number) => Math.abs(top + (height * (i + 0.5)) / n)
      order.sort((a, b) => distance(a) - distance(b))
      let cursor = top + (height - 2 * s * pairs) / 2
      const strips = Array.from({ length: n }, (_, i) => {
        const rows = 2 * (Math.floor(pairs / n) + (order.indexOf(i) < pairs % n ? 1 : 0))
        const depth = (rows - 1) * s
        const center = cursor + (rows * s) / 2
        cursor += rows * s
        const sign = center >= 0 ? 1 : -1
        const y = center - (sign * depth) / 2
        return { rows, depth, sign, y, next: y + sign * (pattern === 'spiral' ? s : depth) }
      })
      // Peel the nearest feeds off first. The farthest pipes stay closest
      // to the corridor axis, so a turn never cuts through a longer feed.
      const lanes = new Map<number, Point[]>()
      const pitch = Math.min(2.5, s / 2)
      const offsets = new Map<number, number>()
      const targets = strips.flatMap(({ y, next }) => [y, next])
      for (const sign of [-1, 1]) {
        const ordered = targets.filter((y) => sign * y > 1e-7).sort((a, b) => sign * (b - a))
        const fan = Math.min(Math.abs(ordered.at(-1) ?? 0) / 2, pitch * ordered.length)
        ordered.forEach((y, i) => {
          const offset = (i + 1) * pitch
          offsets.set(y, offset)
          lanes.set(y, [world(side * offset, sign * fan), world(side * offset, y)])
        })
      }
      const runs: Run[] = []
      for (const { rows, depth, sign, y, next } of strips) {
        // Only reserve lanes that actually pass this strip.
        const last = y + sign * depth
        let inset = s / 2
        for (const [target, offset] of offsets) {
          if (target > 0 ? target >= Math.min(y, last) - 1e-7 : target <= Math.max(y, last) + 1e-7)
            inset = Math.max(inset, offset + pitch)
        }
        const width = span - inset - s / 2
        if (width < s || (pattern === 'spiral' && rows > 2 && width < 3 * s)) return []
        // Center the remaining passes when the last spiral turn is limited
        // by the width instead of the depth.
        const reach =
          pattern === 'spiral' && width < depth
            ? (2 * Math.floor((width / s + 1 + 1e-8) / 2) - 1) * s
            : width
        const path = pattern === 'spiral' ? spiral(reach, rows, s) : snake(reach, rows, s)

        const points = path.map((p) =>
          world(side * (inset + (width - reach) / 2 + p.x), y + sign * p.y),
        )
        const lead = (p: Point, d: number) => [world(0, 0), ...(lanes.get(d) ?? []), p]
        runs.push({ points, leads: [lead(points[0], y), lead(points.at(-1)!, next).reverse()] })
      }
      return runs
    }

    const near = Math.min(left, right)
    if (near < 1.5 * s) {
      const runs = bank(Math.max(left, right), left < right ? 1 : -1, count)
      if (runs.length) yield runs
      continue
    }
    if (count === 1) {
      // For a single loop join the far ends across the corridor. The two
      // short leads meet the remaining open ends on the manifold side.
      const a = bank(left, -1, 1)[0],
        b = bank(right, 1, 1)[0]
      if (!a || !b) continue
      const far = (p: Point) => Math.abs(swap ? p.x - m.x : p.y - m.y)
      if (far(a.points[0]) > far(a.points.at(-1)!)) {
        for (const run of [a, b]) {
          run.points.reverse()
          run.leads.reverse().forEach((l) => l.reverse())
        }
      }
      yield [
        { points: [...a.points, ...b.points.reverse()], leads: [a.leads[0], b.leads[0].reverse()] },
      ]
      continue
    }
    const ideal = (count * left) / (left + right)
    for (const n of new Set([Math.floor(ideal), Math.ceil(ideal)])) {
      if (n < 1 || n >= count) continue
      const a = bank(left, -1, n),
        b = bank(right, 1, count - n)
      if (a.length + b.length === count) yield [...a, ...b]
    }
  }
}
