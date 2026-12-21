import { footprint, routingArea } from './geometry.ts'
import type { Pattern, Point, Room } from './model.ts'
import type { CircuitPlan, Schedule } from './piping.ts'
import { maxPorts } from './piping.ts'

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const coord = (p: Point) => p.x + ',' + p.y
// The path and the length use the same tangent quarter circles. Each pair
// shares at most one full segment, including at a semicircular turnaround.
function centerline(points: Point[], spacing: number) {
  let d = 'M' + coord(points[0]),
    floor = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1]
    const before = distance(a, b)
    floor += before
    if (!c) {
      d += ' L' + coord(b)
      break
    }
    const after = distance(b, c)
    const turn = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (!turn) continue
    const radius = Math.min(spacing, before, after) / 2
    const tangent = (p: Point, len: number) =>
      coord({ x: b.x + ((p.x - b.x) * radius) / len, y: b.y + ((p.y - b.y) * radius) / len })
    d +=
      ' L' +
      tangent(a, before) +
      ' A' +
      radius +
      ' ' +
      radius +
      ' 0 0 ' +
      (turn > 0 ? 1 : 0) +
      ' ' +
      tangent(c, after)
    floor -= (2 - Math.PI / 2) * radius
  }
  return { d, floor }
}

// Alternate nested turns between the inward and outward legs. The last
// U-turn returns into the other leg, so both ends exit on the same edge.
function spiral(width: number, rows: number, s: number) {
  const legs: Point[][] = [[], []]
  for (let i = 0; i < rows / 2; i++) {
    const leg = legs[i % 2],
      top = i * s,
      bottom = (rows - i - 1) * s,
      right = width - i * s
    leg.push(
      { x: Math.max(i - 2, 0) * s, y: top },
      { x: right, y: top },
      { x: right, y: bottom },
      { x: Math.max(0, i - (i === rows / 2 - 1 ? 1 : 0)) * s, y: bottom },
    )
  }
  return [...legs[0], ...legs[1].reverse()]
}

function snake(width: number, rows: number, s: number) {
  const points: Point[] = []
  for (let i = 0; i < rows; i++)
    points.push({ x: i % 2 ? width : 0, y: i * s }, { x: i % 2 ? 0 : width, y: i * s })
  return points
}

function rectangles(row: CircuitPlan, pattern: Pattern) {
  const {
    group: g,
    count,
    manifold: m,
    pex: { spacing: s },
  } = row
  const splitX = g.w >= g.h
  const w = splitX ? g.w / count : g.w,
    h = splitX ? g.h : g.h / count
  const transpose = h > w
  const width = Math.max(w, h) - s
  let rows = Math.floor(Math.min(w, h) / s + 1e-9)
  if (pattern === 'spiral') rows -= rows % 2
  if (rows < 2) return []
  const height = (rows - 1) * s
  const local = pattern === 'spiral' ? spiral(width, rows, s) : snake(width, rows, s)
  return Array.from({ length: count }, (_, i) => {
    const cx = g.x + w * (splitX ? i + 0.5 : 0.5),
      cy = g.y + h * (splitX ? 0.5 : i + 0.5)
    const sx = m && m.x > cx ? -1 : 1,
      sy = m && m.y > cy ? -1 : 1
    return local.map((p) => {
      const x = p.x - width / 2,
        y = p.y - height / 2
      return { x: cx + sx * (transpose ? y : x), y: cy + sy * (transpose ? x : y) }
    })
  })
}

type Lane = { left: number; right: number; y: number }
type Run = { lanes: Lane[]; fromLeft: boolean }
type Edge = [Point, Point]
const atY = ([a, b]: Edge, y: number) => a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)

// A connector must stay in the same inset region through the whole gap,
// including any holes too small to intersect a scan line.
function canJoin(edges: Edge[], x: number, lo: number, hi: number) {
  for (const [a, b] of edges) {
    if (Math.max(a.y, b.y) <= lo || Math.min(a.y, b.y) >= hi) continue
    if (a.x === b.x) {
      if (a.x === x) return false
      continue
    }
    if (x < Math.min(a.x, b.x) || x > Math.max(a.x, b.x)) continue
    const y = a.y + ((x - a.x) * (b.y - a.y)) / (b.x - a.x)
    if (y > lo && y < hi) return false
  }
  return true
}

// Irregular groups use scan lines. Only connect consecutive passes when a
// common turn fits. Separate chains remain visible as separate circuits.
function scan(row: CircuitPlan, blocked: Room[]) {
  const {
    group: g,
    pex: { spacing: s },
  } = row
  const transpose = g.h > g.w
  const swap = (p: Point) => (transpose ? { x: p.y, y: p.x } : p)
  const rings = routingArea(g, blocked, s / 2)
  const edges: Edge[] = rings.flatMap((r) =>
    r.map((a, i): Edge => [swap(a), swap(r[(i + 1) % r.length])]),
  )
  if (!edges.length) return []
  const h = Math.min(g.w, g.h),
    rows = Math.floor(h / s)
  if (rows * edges.length > 2000000) throw Error('Divide this complex group into smaller shapes.')
  const runs: Run[] = []
  let prev: Run[] = []
  for (let j = 0; j < rows; j++) {
    const y = (transpose ? g.x : g.y) + h / 2 + (j - (rows - 1) / 2) * s
    // Sample just inside the last boundary when the span is an exact multiple.
    const scanY = y + (j === rows - 1 ? -1 : 1) * 0.0002
    const xs = edges
      .filter(([a, b]) => a.y > scanY !== b.y > scanY)
      .map((e) => atY(e, scanY))
      .sort((a, b) => a - b)
    const next: Run[] = []
    for (let k = 1; k < xs.length; k += 2) {
      const lane = { left: xs[k - 1], right: xs[k], y: scanY }
      if (lane.right - lane.left < s) continue
      let joined = false
      for (const [i, run] of prev.entries()) {
        const last = run.lanes.at(-1)!
        const right = run.fromLeft === (run.lanes.length % 2 === 1)
        const leftEnd = Math.max(last.left, lane.left) + 0.0001
        const rightEnd = Math.min(last.right, lane.right) - 0.0001
        if (rightEnd - leftEnd < s) continue
        const x = right ? rightEnd : leftEnd
        if (!canJoin(edges, x, last.y, scanY)) continue
        if (right) last.right = lane.right = x
        else last.left = lane.left = x
        run.lanes.push(lane)
        next.push(run)
        prev.splice(i, 1)
        joined = true
        break
      }
      if (!joined) {
        const run = { lanes: [lane], fromLeft: true }
        next.push(run)
        runs.push(run)
        if (runs.length > maxPorts)
          throw Error('Too many separate runs. Split the group around the exclusions.')
      }
    }
    prev = next
  }
  while (runs.length && runs.length < row.count) {
    const longest = runs.reduce((a, b) => (a.lanes.length >= b.lanes.length ? a : b))
    if (longest.lanes.length < 2) break
    const lanes = longest.lanes.splice(Math.ceil(longest.lanes.length / 2))
    runs.splice(runs.indexOf(longest) + 1, 0, {
      lanes,
      fromLeft: longest.fromLeft === (longest.lanes.length % 2 === 0),
    })
  }
  return runs.map(({ lanes, fromLeft }) =>
    lanes.flatMap(({ left, right, y }, i) => {
      const forward = fromLeft === (i % 2 === 0)
      return [swap({ x: forward ? left : right, y }), swap({ x: forward ? right : left, y })]
    }),
  )
}

function loop(points: Point[], row: CircuitPlan, i: number) {
  const { pex, manifold: m } = row
  const start = points[0],
    end = points.at(-1)!
  const direction = { x: Math.sign(points[1].x - start.x), y: Math.sign(points[1].y - start.y) }
  const { d, floor } = centerline(points, pex.spacing)
  const travel = m ? distance(m, start) + distance(m, end) : 0
  const total = floor + travel + 2 * pex.allowance
  return {
    d,
    floor,
    start,
    end,
    direction,
    travel,
    total,
    port: row.ports[i],
    over: total > pex.limit + 1e-6,
  }
}
export type Loop = ReturnType<typeof loop>
export type Route = { row: CircuitPlan; pattern: Pattern; loops: Loop[]; issues: string[] }
export function generateRoutes(schedule: Schedule, zones: Room[], preferred: Pattern): Route[] {
  const exclusions = zones.filter((r) => r.kind === 'keepout')
  let budget = 60000
  return schedule.groups.map((row) => {
    const { group: g, count } = row
    const blocked = exclusions.filter((r) => {
      const c = r.clearance ?? 0
      return r.x - c < g.x + g.w && r.x + r.w + c > g.x && r.y - c < g.y + g.h && r.y + r.h + c > g.y
    })
    const regular = (!g.points || Math.abs(footprint(g) - g.w * g.h) < 1e-6) && !blocked.length
    const pattern = regular ? preferred : 'serpentine'
    const issues = row.warning ? [row.warning] : []
    let loops: Loop[] = []
    try {
      if (count > maxPorts) throw Error('More than 48 loops required. Split this group.')
      if (count) {
        const points = regular ? rectangles(row, pattern) : scan(row, blocked)
        const size = points.reduce((n, p) => n + p.length, 0)
        if (size > budget) throw Error('Preview is too large. Use wider spacing or a smaller plan.')
        budget -= size
        loops = points.map((p, i) => loop(p, row, i))
        if (!loops.length) issues.push('No passes fit. Review spacing, clearances or group width.')
        else {
          if (!regular)
            issues.push('Irregular area uses serpentine passes. Check gaps, turns and separate runs.')
          if (loops.length !== count)
            issues.push(
              'Run count differs from the port estimate. Split this group and review assignments.',
            )
          if (loops.some((l) => l.over))
            issues.push('Loop limit exceeded. Split the group or move its manifold closer.')
        }
      }
    } catch (error) {
      issues.push(error instanceof Error ? error.message : 'Unable to route this group.')
    }
    return { row, pattern, issues, loops }
  })
}
