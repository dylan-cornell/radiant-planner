import { footprint, routingArea, vertices, reshape } from './geometry.ts'
import type { Pattern, Point, Room } from './model.ts'
import type { CircuitPlan, Schedule } from './piping.ts'
import { pathLength } from './connections.ts'
import type { Planner } from './connections.ts'
export const maxPorts = 48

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

// At a manifold near a corner, splitting creates tapered fields. Sweep
// along several directions to avoid tiny disconnected runs near the tip.
function sweep(row: CircuitPlan, blocked: Room[]) {
  let best = scan(row, blocked)
  if (!row.group.points || !row.manifold || best.length === row.count) return best
  const weight = (paths: Point[][]) => paths.reduce((n, p) => n + pathLength(p), 0)
  for (let step = 1; step < 6; step++) {
    const a = (step * Math.PI) / 12,
      c = Math.cos(a),
      s = Math.sin(a)
    const rotate = (g: Room) =>
      reshape(
        g,
        vertices(g).map((p) => ({ x: p.x * c + p.y * s, y: p.y * c - p.x * s })),
      )
    const passes = scan({ ...row, group: rotate(row.group) }, blocked.map(rotate))
    if (!passes.length || passes.length < row.count) continue
    if (!best.length || (passes.length < best.length && weight(passes) > 0.85 * weight(best))) {
      best = passes.map((ps) => ps.map((p) => ({ x: p.x * c - p.y * s, y: p.y * c + p.x * s })))
      if (best.length === row.count) break
    }
  }
  return best
}

function loop(points: Point[], row: CircuitPlan, i: number, connect: Planner) {
  const { pex, manifold: m } = row
  const start = points[0],
    end = points.at(-1)!
  const first = distance(points[1], start)
  const direction = { x: (points[1].x - start.x) / first, y: (points[1].y - start.y) / first }
  const { d, floor } = centerline(points, pex.spacing)
  const supply = m && connect(m, start, points[1], pex.spacing, 0, row.group)
  const back = m && connect(m, end, points.at(-2)!, pex.spacing, 1, row.group)
  const blocked = !!m && (!supply || !back)
  const leads = supply && back ? [supply.points, back.points.slice().reverse()] : []
  const travel = leads.reduce((sum, path) => sum + pathLength(path), 0)
  const total = floor + travel + 2 * pex.allowance
  return {
    d,
    floor,
    start,
    end,
    direction,
    travel,
    total,
    leads,
    blocked,
    shared: !!(supply?.shared || back?.shared),
    port: row.ports[i],
    over: !blocked && total > pex.limit + 1e-6,
  }
}

export type Loop = ReturnType<typeof loop>
export type Route = { row: CircuitPlan; pattern: Pattern; loops: Loop[]; issues: string[] }

// Mirror each rectangular field independently. A reachable pair in the
// perimeter lanes takes priority over an approach across a heated field.
function oriented(points: Point[], row: CircuitPlan, i: number, connect: Planner, regular: boolean) {
  const first = loop(points, row, i, connect)
  if (!regular || !row.manifold) return first
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y)
  const x = Math.min(...xs) + Math.max(...xs),
    y = Math.min(...ys) + Math.max(...ys)
  const score = (l: Loop) => (l.blocked ? Infinity : (l.shared ? 1e7 : 0) + l.travel)
  let best = first
  for (const flip of [1, 2, 3]) {
    const trial = loop(
      points.map((p) => ({ x: flip & 1 ? x - p.x : p.x, y: flip & 2 ? y - p.y : p.y })),
      row,
      i,
      connect,
    )
    if (score(trial) < score(best)) best = trial
  }
  return best
}

export function field(
  row: CircuitPlan,
  zones: Room[],
  preferred: Pattern,
  connect: Planner,
  budget = 60000,
) {
  const { group: g, count } = row
  const blocked = zones.filter((r) => {
    const c = r.clearance ?? 0
    return (
      r.kind === 'keepout' &&
      r.x - c < g.x + g.w &&
      r.x + r.w + c > g.x &&
      r.y - c < g.y + g.h &&
      r.y + r.h + c > g.y
    )
  })
  const regular = (!g.points || Math.abs(footprint(g) - g.w * g.h) < 1e-6) && !blocked.length
  const pattern = regular ? preferred : 'serpentine'
  if (count > maxPorts) throw Error('More than 48 loops required. Split this group.')
  const points = !count ? [] : regular ? rectangles(row, pattern) : sweep(row, blocked)
  const size = points.reduce((n, p) => n + p.length, 0)
  if (size > budget) throw Error('Preview is too large. Use wider spacing or a smaller plan.')
  const loops = points.map((p, i) => oriented(p, row, i, connect, regular))
  return { regular, pattern, loops, size }
}

export function generateRoutes(schedule: Schedule, zones: Room[], preferred: Pattern): Route[] {
  let budget = 60000
  return schedule.groups.map((row) => {
    const issues = row.warning ? [row.warning] : []
    if (row.contactError) return { row, pattern: preferred, issues, loops: [] }
    try {
      const { regular, pattern, loops, size } = field(row, zones, preferred, schedule.connect, budget)
      budget -= size
      // Unreserved ends have no physical destination. Retain the floor
      // drawing but do not draw a connection or charge fictional travel.
      for (const l of loops)
        if (!l.port && row.manifold && !l.blocked) {
          l.leads = []
          l.travel = 0
          l.total = l.floor + 2 * row.pex.allowance
          l.over = l.total > row.pex.limit + 1e-6
          l.shared = false
        }
      if (!loops.length && row.count)
        issues.push('No passes fit. Review spacing, clearances or group width.')
      if (loops.length) {
        if (!regular)
          issues.push('Irregular area uses serpentine passes. Check gaps, turns and separate runs.')
        if (loops.length !== row.count)
          issues.push(
            'Run count differs from the port estimate. Split this group and review assignments.',
          )
        if (loops.some((l) => l.blocked) && !row.warning)
          issues.push('No clear path to the manifold. Move it or review exclusions.')
        if (loops.some((l) => l.shared)) issues.push('Check lead crossings through the heated area.')
        if (loops.some((l) => l.over))
          issues.push('Loop limit exceeded. Split the group or move its manifold closer.')
      }
      return { row, pattern, issues, loops }
    } catch (error) {
      issues.push(error instanceof Error ? error.message : 'Unable to route this group.')
      return { row, pattern: preferred, issues, loops: [] }
    }
  })
}
