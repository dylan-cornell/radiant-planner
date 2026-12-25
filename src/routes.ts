import {
  checkFeeds,
  crowdMessage,
  inCorridor,
  outgoing,
  connectionConflict,
  type Outgoing,
  type DiagonalOverride,
} from './feeds.ts'
import { leadGeometry, leadTurn, type LeadGeometry } from './leadBends.ts'
import { wallProblem, floorBands, routingGroup } from './setbacks.ts'
import { balanceRows } from './balance.ts'
import { overlaps } from './boiler.ts'
import { crossesFloor, feedConflict, floorProblem } from './crossings.ts'
import {
  perimeterRuns,
  corridors,
  spiral,
  snake,
  wallCuts,
  type Band,
  type CorridorRun,
} from './corridor.ts'
import { connectionRegion, footprint, routingArea, vertices, reshape, spacingGaps } from './geometry.ts'
import type { RouteLock } from './manual.ts'
import type { Pattern, Point, Room } from './model.ts'
import type { CircuitPlan, Schedule } from './piping.ts'
import { pathInside, pathLength } from './connections.ts'
import type { Planner } from './connections.ts'
export const maxPorts = 48

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const coord = (p: Point) => p.x + ',' + p.y
// The path and the length use the same tangent quarter circles. Each pair
// shares at most one full segment, including at a semicircular turnaround.
function centerline(points: Point[], spacing: number) {
  let minRadius = Infinity
  const bends: [Point, Point][] = []
  const trace = [points[0]]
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
    if (Math.abs(turn) <= 1e-8 * before * after) continue
    const radius = Math.min(spacing, before, after) / 2
    minRadius = Math.min(minRadius, radius)
    const tangent = (p: Point, len: number) => ({
      x: b.x + ((p.x - b.x) * radius) / len,
      y: b.y + ((p.y - b.y) * radius) / len,
    })
    const from = tangent(a, before),
      to = tangent(c, after)
    bends.push([from, to])
    // Two chords approximate each quarter turn for the spacing overlay.
    const k = 1 - Math.SQRT1_2
    trace.push(
      from,
      { x: b.x + k * (from.x + to.x - 2 * b.x), y: b.y + k * (from.y + to.y - 2 * b.y) },
      to,
    )
    d +=
      ' L' + coord(from) + ' A' + radius + ' ' + radius + ' 0 0 ' + (turn > 0 ? 1 : 0) + ' ' + coord(to)
    floor -= (2 - Math.PI / 2) * radius
  }
  trace.push(points.at(-1)!)
  return { d, floor, bends, minRadius, trace }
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
function scan(
  row: CircuitPlan,
  blocked: Room[],
  transpose = row.group.h > row.group.w,
  fromLeft: boolean | 'edge' | 'divided' = true,
) {
  const {
    group: g,
    pex: { spacing: s },
  } = row
  const swap = (p: Point) => (transpose ? { x: p.y, y: p.x } : p)
  // Normalize a perimeter sweep to the manifold corner. Reflect before
  // clipping so a mirrored island gets exactly the same strip ownership.
  const reflect = (p: Point) =>
    typeof fromLeft === 'boolean'
      ? p
      : {
          x: row.manifold?.x === g.x + g.w ? 2 * g.x + g.w - p.x : p.x,
          y: row.manifold?.y === g.y + g.h ? 2 * g.y + g.h - p.y : p.y,
        }
  const rings = routingArea(g, blocked, s / 2)
  const edges: Edge[] = rings.flatMap((r) =>
    r.map((a, i): Edge => [swap(reflect(a)), swap(reflect(r[(i + 1) % r.length]))]),
  )
  if (!edges.length) return []
  const h = transpose ? g.w : g.h,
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
    // Continue both sides of an island through the unobstructed rows.
    // Leave a pitch between opposing turns and give the nearer side
    // slightly more area to compensate for its shorter perimeter feeds.
    if (fromLeft === 'divided' && xs.length === 2) {
      const mid = (transpose ? g.y : g.x) + (transpose ? g.h : g.w) * 0.53
      if (xs[0] + 1.5 * s < mid && xs[1] - 1.5 * s > mid) xs.splice(1, 0, mid - s / 2, mid + s / 2)
    }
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
        const start = transpose ? g.y : g.x
        const run = {
          lanes: [lane],
          fromLeft: typeof fromLeft === 'boolean' ? fromLeft : lane.left - start < s,
        }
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
    const n = longest.lanes.length
    const split = typeof fromLeft !== 'boolean' && n >= 4 ? 2 * Math.round(n / 4) : Math.ceil(n / 2)
    const lanes = longest.lanes.splice(split)
    runs.splice(runs.indexOf(longest) + 1, 0, {
      lanes,
      fromLeft: longest.fromLeft === (longest.lanes.length % 2 === 0),
    })
  }
  return runs.map(({ lanes, fromLeft }) =>
    lanes.flatMap(({ left, right, y }, i) => {
      const forward = fromLeft === (i % 2 === 0)
      return [
        reflect(swap({ x: forward ? left : right, y })),
        reflect(swap({ x: forward ? right : left, y })),
      ]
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

function loop(
  points: Point[],
  row: CircuitPlan,
  i: number,
  connect: Planner,
  paired?: Point[][],
  curves?: LeadGeometry[],
) {
  const { pex, manifold: m } = row
  const start = points[0],
    end = points.at(-1)!
  const first = distance(points[1], start)
  const direction = { x: (points[1].x - start.x) / first, y: (points[1].y - start.y) / first }
  const { d, floor, bends, minRadius, trace } = centerline(points, pex.spacing)
  let leads = paired ?? []
  let shared = false
  if (m && !paired) {
    const supply = connect(m, start, points[1], pex.spacing, 0, row.group)
    const back = connect(m, end, points.at(-2)!, pex.spacing, 1, row.group)
    if (supply && back) {
      leads = [supply.points, back.points.slice().reverse()]
      shared = supply.shared || back.shared
    }
  }
  const blocked = !!m && !leads.length
  const travel = leads.reduce((sum, path, j) => sum + (curves?.[j].length ?? pathLength(path)), 0)
  const total = floor + travel + 2 * pex.allowance
  return {
    d,
    points,
    bends,
    trace,
    spacing: pex.spacing,
    minRadius,
    tight: minRadius + 1e-6 < (pex.radius ?? 0),
    floor,
    start,
    end,
    direction,
    travel,
    curves,
    total,
    leads,
    blocked,
    shared,
    port: row.ports[i],
    over: !blocked && total > pex.limit + 1e-6,
  }
}

// Restore endpoint identity after JSON round trips, but only for matching
// coordinates. A detached path must fail validation instead of snapping.
export function lockedLoops(row: CircuitPlan, lock: RouteLock) {
  const fixed = { ...row, pex: { ...row.pex, spacing: lock.spacing }, ports: lock.ports }
  return lock.runs.map(({ points, leads }, i) => {
    const paths = leads.map((path, j) =>
      path.map((p, k) => {
        const end = j ? points.at(-1)! : points[0]
        return (j ? k === 0 : k === path.length - 1) && distance(p, end) < 1e-6 ? end : p
      }),
    )
    const curves = leads.some((path) => path.some((p) => p.bendRadius !== undefined))
      ? paths.map((ps) => leadGeometry(ps, row.pex.radius ?? 0))
      : undefined
    return {
      ...loop(points, fixed, i, () => undefined, curves?.map((c) => c.trace) ?? paths, curves),
      toPort: lock.runs[i].toPort,
      connectionOverride: lock.runs[i].connectionOverride,
      diagonalOverride: lock.runs[i].diagonalOverride,
      pattern: lock.runs[i].pattern ?? lock.pattern,
      band: lock.divisions?.[i],
    }
  })
}

export type Loop = ReturnType<typeof loop> & {
  toPort?: boolean
  connectionOverride?: number
  diagonalOverride?: DiagonalOverride
  pickups?: number
  pattern?: Pattern
  band?: Band
}
export type Route = {
  feedConflict?: boolean
  crowded?: boolean
  congested?: Set<Point[]>
  row: CircuitPlan
  pattern: Pattern
  loops: Loop[]
  issues: string[]
}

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

function disconnect(l: Loop, row: CircuitPlan) {
  l.leads = []
  l.curves = undefined
  l.travel = 0
  l.total = l.floor + 2 * row.pex.allowance
  l.blocked = true
  l.over = false
  l.shared = false
}

// Rank measured circuits, including the two leads and end allowances. Validate
// shifted fans against every pass and every other feed before accepting them.
function rankFields(choices: Loop[][], row: CircuitPlan, onCrowded?: () => void, detours = false) {
  const { goal, tolerance } = row.optimization ?? { goal: 'coverage', tolerance: 10 }
  const options = choices
    .filter((ls) => ls.length && !ls.some((l) => l.blocked))
    .map((loops) => {
      const lengths = loops.map((l) => l.total)
      const peak = Math.max(...lengths)
      const mean = lengths.reduce((a, b) => a + b) / loops.length
      const spread = peak - Math.min(...lengths)
      const missed = Math.max(0, spread - (mean * tolerance) / 100)
      const travel = loops.reduce((n, l) => n + l.travel, 0) / loops.length
      const unused =
        Math.max(
          0,
          (row.floorTarget ?? row.floor) -
            loops.reduce((n, l) => n + l.floor + (row.manifold?.feeds?.integrated ? l.travel : 0), 0),
        ) / loops.length
      const excess = Math.max(0, peak - row.pex.limit)
      const cost =
        (goal === 'balance' ? missed * 6 + spread : 0.28 * spread) +
        (goal === 'feeds' ? 4 : 0.45) * travel +
        (goal === 'coverage' ? 6 : 1.5) * unused
      return { loops, excess, cost, tight: loops.some((l) => l.tight) }
    })
    .sort((a, b) => Number(a.tight) - Number(b.tight) || a.excess - b.excess || a.cost - b.cost)
  let preview: Loop[] | undefined
  let fewest = Infinity
  for (const { loops } of options) {
    if (loops.some((l) => inCorridor(row.manifold, l.points))) continue
    const paths: Point[][] = []
    let valid = true
    for (const l of loops)
      for (const [j, lead] of l.leads.entries()) {
        const path = j ? lead.slice().reverse() : lead
        if (
          crossesFloor(path, j ? l.end : l.start, loops) ||
          paths.some((p) => feedConflict(p, path))
        ) {
          valid = false
          break
        }
        paths.push(path)
      }
    if (valid) {
      // An early turn near an island can steal a pass already used by a detour.
      if ((detours || loops.some((l) => l.pickups)) && loops.some((_, i) => floorProblem(loops, i)))
        continue
      const { conflicts } = checkFeeds(row.manifold, loops)
      if (!conflicts.size) return loops
      // Keep only a crossing-free diagnostic preview if no fit exists.
      if (
        row.manifold?.feeds?.integrated &&
        conflicts.size < fewest &&
        (!preview || !loops.some((l) => l.over || l.tight))
      ) {
        preview = loops
        fewest = conflicts.size
      }
      onCrowded?.()
    }
  }
  return preview
}

export function field(
  row: CircuitPlan,
  zones: Room[],
  preferred: Pattern,
  connect: Planner,
  budget = 60000,
) {
  const walls = row.walls ?? []
  if (!walls.length || row.group.lock || !row.count)
    return buildField(row, zones, preferred, connect, budget)
  const spacing = row.pex.spacing
  const check = (withFeeds: boolean) => {
    const group = routingGroup(row.group, floorBands(walls, row.group, spacing, withFeeds))
    const adjusted = { ...row, group }
    const original: Planner = (m, end, toward, s, side, _group, runs) =>
      connect(m, end, toward, s, side, row.group, runs)
    const result = buildField(adjusted, zones, preferred, original, budget, row.group)
    const error = wallProblem(walls, result.loops)
    if (error) throw Error(error)
    if (!result.loops.length || result.loops.some((l) => l.blocked))
      throw Error(
        'No clear route within the wall setbacks. Review walls, keep-outs and the manifold position.',
      )
    return result
  }
  try {
    return check(false)
  } catch (error) {
    if (row.manifold && walls.some((w) => w.feeds > w.floor)) return check(true)
    throw error
  }
}

function buildField(
  row: CircuitPlan,
  zones: Room[],
  preferred: Pattern,
  connect: Planner,
  budget = 60000,
  originalGroup = row.group,
) {
  const { group: g, count } = row
  if (g.lock) {
    const loops = lockedLoops(row, row.refreshed ?? g.lock)
    const size = loops.reduce((n, l) => n + l.points.length, 0)
    if (size > budget) throw Error('Preview is too large. Use wider spacing or a smaller plan.')
    return { regular: true, pattern: row.refreshed?.pattern ?? g.lock.pattern, loops, size }
  }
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
  const mains = row.reserved?.filter((r) => overlaps(g, r)) ?? []
  const rectangle = !g.points || Math.abs(footprint(g) - g.w * g.h) < 1e-6
  const edges = wallCuts(row, blocked, preferred)
  const { alongX, alongY } = edges
  const regular = rectangle && !mains.length && !blocked.length
  const pattern = rectangle && !edges.island ? preferred : 'serpentine'
  const partialRows = pattern === 'serpentine' && row.optimization?.partialRows
  function shifts(extent: number) {
    const steps = [0]
    if (count > 1 && count <= 16 && (row.floorTarget ?? row.floor) / row.pex.spacing < 12000)
      for (let d = 0.5; d <= extent; d += 0.5) steps.push(-d, d)
    return steps
  }

  function consider(choices: Loop[][], runs: CorridorRun[], free?: (p: Point[]) => boolean) {
    const fits = (ls: Loop[]) =>
      (!free || ls.every((l) => free(l.points) && l.bends.every(free) && l.leads.every(free))) &&
      !wallProblem(row.walls ?? [], ls)
    // The detailed collision review for detours is quadratic. Use the
    // same point ceiling as editable/saved groups for these candidates.
    if (
      runs.reduce((n, r) => n + r.points.length, 0) > (edges.island ? Math.min(budget, 4096) : budget)
    )
      return
    const ls = runs.map(({ points, leads, band }, i) => {
      const radius = row.pex.radius
      const curves =
        row.manifold?.feeds?.integrated && radius
          ? leads.map((path) => {
              const controls = path.map((p, j) =>
                leadTurn(path, j) ? { ...p, bendRadius: radius } : p,
              )
              return leadGeometry(controls, radius)
            })
          : undefined
      return { ...loop(points, row, i, connect, curves?.map((c) => c.trace) ?? leads, curves), band }
    })
    if (ls.some((l) => l.curves?.some((c) => c.error))) return
    if (row.divisions) {
      const paths = balanceRows(
        ls,
        row.pex,
        [],
        row.divisions.map((b) => b.share),
      )
      choices.push(
        ls.map((l, i) => ({
          ...loop(paths?.[i] ?? l.points, row, i, connect, l.leads, l.curves),
          band: { ...l.band!, share: row.divisions![i].share },
        })),
      )
      return
    }
    if (!fits(ls)) return
    choices.push(ls)
    if (!partialRows || count < 2) return
    const chosen: number[] = []
    const paths = balanceRows(ls, row.pex, chosen)
    if (!paths || paths.reduce((n, p) => n + p.length, 0) > budget) return
    const adjusted = paths.map((p, i) => ({
      ...loop(p, row, i, connect, ls[i].leads, ls[i].curves),
      band: ls[i].band ? { ...ls[i].band!, share: chosen[i] } : undefined,
      pickups: (p.length - ls[i].points.length) / 6,
    }))
    if (fits(adjusted)) choices.push(adjusted)
  }
  let spacingConflict = false
  const constrained =
    !!row.divisions ||
    !!row.walls?.length ||
    !!row.manifold?.feeds?.axis ||
    !!row.manifold?.feeds?.integrated ||
    !!row.manifold?.feeds?.spacing
  if (
    (!regular || constrained) &&
    (alongX || alongY) &&
    rectangle &&
    count &&
    count <= maxPorts &&
    row.manifold
  ) {
    const free = pathInside(
      connectionRegion(
        [originalGroup],
        constrained ? [...zones, ...(row.reserved ?? [])] : [...blocked, ...mains],
        0,
      ).free,
    )
    const choices: Loop[][] = []
    const extent = partialRows && edges.cuts.length ? 4 : alongX !== alongY || regular ? 3 : 1.5
    const steps = row.divisions || row.manifold.feeds?.axis ? [0] : shifts(extent)
    if (row.manifold.feeds?.integrated && steps.length > 1) {
      const step = (row.manifold.feeds.outerSpacing ?? row.pex.spacing) / (2 * row.pex.spacing)
      if (!steps.includes(step)) steps.push(-step, step)
    }
    if (edges.island && !row.divisions && !row.manifold.feeds?.axis) {
      // Try placing the lanes on either side if the island blocks the
      // natural axis. Allow space for the outward and returning pipes.
      const m = row.manifold,
        s = row.pex.spacing
      const margin =
        s +
        (m.feeds?.integrated ? (m.feeds.outerSpacing ?? s) : m.feeds?.spacing || Math.min(2.5, s / 2)) *
          count *
          2
      for (const q of edges.cuts.filter((q) => !q.atX && !q.atY).slice(0, 3)) {
        if (alongX) steps.push((q.x - margin - m.x) / s, (q.x + q.w + margin - m.x) / s)
        if (alongY) steps.push((q.y - margin - m.y) / s, (q.y + q.h + margin - m.y) / s)
      }
    }
    // One half-pass can move an entire bank of short takeoffs past the
    // connection circle. Try finer offsets near the marker as well.
    if (row.manifold.feeds?.spacing && steps.length > 1 && row.optimization)
      steps.push(-1 / 6, 1 / 6, -1 / 3, 1 / 3)
    const trial = (candidate: CircuitPlan) => {
      choices.length = 0
      for (const step of steps)
        for (const runs of corridors(
          candidate,
          pattern,
          step * row.pex.spacing,
          mains,
          edges,
          originalGroup,
        ))
          consider(choices, runs, free)
      return row.divisions
        ? choices[0]
        : rankFields(
            choices,
            row,
            () => {
              spacingConflict = true
            },
            edges.island,
          )
    }
    let best = trial(row)
    const rules = row.manifold.feeds
    // A maximum is not a target. A shorter fan can fit even when the
    // largest fan collides with a nearby turn. Apply the original limits.
    if (
      rules?.integrated &&
      !row.divisions &&
      (rules.transition ?? 48) > 48 &&
      (!best || checkFeeds(row.manifold, best).problem)
    ) {
      for (const transition of [72, 48]) {
        if (transition >= (rules.transition ?? 48)) continue
        const option = trial({ ...row, manifold: { ...row.manifold, feeds: { ...rules, transition } } })
        if (option && !checkFeeds(row.manifold, option).problem) {
          best = option
          break
        }
      }
    }
    if (best)
      return {
        regular: true,
        pattern,
        loops: best,
        size: best.reduce((n, l) => n + l.points.length, 0),
      }
  }
  if (row.divisions)
    throw Error('No route fits these boundaries. Check the corridor, wall clearances and obstacles.')
  if (row.manifold?.feeds?.integrated && rectangle && (alongX || alongY))
    throw Error(
      'No clear grid route fits. Review feed spacing, bend radius, obstacles and manifold position.',
    )
  if (row.manifold?.feeds?.axis && spacingConflict) throw Error(crowdMessage)
  if (row.manifold?.feeds?.axis)
    throw Error(
      'No clear route with this feed corridor. Adjust direction, width or offset, or choose Auto.',
    )
  blocked.push(...mains)
  if (count > maxPorts) throw Error('More than 48 loops required. Split this group.')
  if (regular && count && row.manifold && !constrained) {
    if (row.optimization) {
      const choices: Loop[][] = []
      for (const step of shifts(3))
        for (const runs of corridors(row, pattern, step * row.pex.spacing)) consider(choices, runs)
      const ranked = rankFields(choices, row)
      if (ranked)
        return {
          regular,
          pattern,
          loops: ranked,
          size: ranked.reduce((n, l) => n + l.points.length, 0),
        }
    }
    // Compare both corridor axes and loop splits. Prefer even loop
    // lengths and coverage, with a small bias for the manifold orientation.
    let best: Loop[] | undefined,
      score = Infinity,
      leastExcess = Infinity
    for (const candidate of corridors(row, pattern)) {
      if (candidate.reduce((n, p) => n + p.points.length, 0) > budget)
        throw Error('Preview is too large. Use wider spacing or a smaller plan.')
      const loops = candidate.map(({ points, leads, band }, i) => ({
        ...loop(points, row, i, connect, leads),
        band,
      }))
      const peak = Math.max(...loops.map((l) => l.total))
      const travel = loops.reduce((sum, l) => sum + l.travel, 0)
      const floor = loops.reduce((sum, l) => sum + l.floor, 0)
      const aligned = (loops[0].direction.x === 0) !== row.manifold.vertical
      const cost =
        peak +
        (peak - Math.min(...loops.map((l) => l.total))) / 2 +
        (travel + 2 * (row.floor - floor)) / count +
        (aligned ? 0 : row.pex.spacing * 10)
      const excess = Math.max(0, peak - row.pex.limit)
      if (excess < leastExcess || (excess === leastExcess && cost < score)) {
        leastExcess = excess
        best = loops
        score = cost
      }
    }
    if (best)
      return { regular, pattern, loops: best, size: best.reduce((n, l) => n + l.points.length, 0) }
  }
  const points = !count ? [] : regular ? rectangles(row, pattern) : sweep(row, blocked)
  const build = (points: Point[][]) => {
    const size = points.reduce((n, p) => n + p.length, 0)
    if (size > budget) throw Error('Preview is too large. Use wider spacing or a smaller plan.')
    const loops = points.map((p, i) => oriented(p, row, i, connect, regular))
    if (row.manifold) {
      const runs = loops.map((l) => l.points)
      for (const [i, l] of loops.entries()) {
        if (!l.leads.length) continue
        const leads = l.leads.slice()
        for (const [j, path] of leads.entries()) {
          const end = j ? l.end : l.start
          if (!crossesFloor(path, end, loops)) continue
          const toward = j ? l.points.at(-2)! : l.points[1]
          const detour = connect(row.manifold, end, toward, row.pex.spacing, j, g, runs)
          if (!detour || crossesFloor(detour.points, end, loops)) {
            disconnect(l, row)
            break
          }
          leads[j] = j ? detour.points.reverse() : detour.points
        }
        if (!l.blocked && leads.some((p, j) => p !== l.leads[j])) {
          loops[i] = loop(l.points, row, i, connect, leads)
          loops[i].shared = true
        }
      }
    }
    return loops
  }
  const base = build(points)
  let loops = base
  if (row.optimization && !regular && row.manifold && count && count <= 16 && !mains.length) {
    const choices = [base]
    const local = pathInside(connectionRegion([g], blocked, 0).free)
    for (const transpose of [false, true])
      for (const fromLeft of ['edge', 'divided', true, false] as const) {
        try {
          const paths = scan(row, blocked, transpose, fromLeft)
          if (!paths.length || paths.length > Math.max(count, base.length)) continue
          if (typeof fromLeft !== 'boolean') {
            const runs = perimeterRuns(row, paths, transpose)
            if (!runs || runs.reduce((n, r) => n + r.points.length, 0) > budget) continue
            const lanes = runs.map(({ points, leads }, i) => loop(points, row, i, connect, leads))
            if (lanes.every((l) => local(l.points) && l.bends.every(local) && l.leads.every(local)))
              choices.push(lanes)
          } else choices.push(build(paths))
        } catch {
          /* A different scan direction can exceed the preview budget. */
        }
      }
    loops = rankFields(choices, row) ?? base
  }
  if (spacingConflict && (!loops.length || loops.some((l) => l.blocked))) throw Error(crowdMessage)
  return {
    regular,
    pattern: regular ? pattern : 'serpentine',
    loops,
    size: loops.reduce((n, l) => n + l.points.length, 0),
  }
}

export function generateRoutes(
  schedule: Schedule,
  zones: Room[],
  preferred: Pattern,
  reportGaps = true,
): Route[] {
  let budget = 60000
  const routes: Route[] = schedule.groups.map((row) => {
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
        if (
          reportGaps &&
          regular &&
          (row.reserved?.length || zones.some((z) => z.kind === 'keepout'))
        ) {
          const gaps = spacingGaps(
            [
              { ...row.group, kind: undefined },
              ...zones.filter((q) => q.kind === 'keepout'),
              ...(row.reserved ?? []),
            ],
            [
              {
                spacing: row.group.lock?.spacing ?? row.pex.spacing,
                paths: loops.flatMap((l) => [l.trace, ...l.leads]),
              },
            ],
          )
          if (gaps.area > gaps.usable * 0.1)
            issues.push(
              Math.round((100 * gaps.area) / gaps.usable) +
                '% of usable group area has spacing gaps. Check Show gaps in Optimize routes.',
            )
        }
        if (!regular)
          issues.push('Irregular area uses serpentine passes. Check gaps, turns and separate runs.')
        if (loops.length !== row.count)
          issues.push(
            'Run count differs from the port estimate. Split this group and review assignments.',
          )
        if (loops.some((l) => l.blocked) && !row.warning)
          issues.push('No clear path to the manifold. Move it or review exclusions.')
        if (loops.some((l) => l.tight))
          issues.push('Floor bend below the minimum radius. Adjust the spacing or edit the run.')
        if (loops.some((l) => l.over))
          issues.push('Loop limit exceeded. Split the group or move its manifold closer.')
      }
      return { row, pattern, issues, loops }
    } catch (error) {
      issues.push(error instanceof Error ? error.message : 'Unable to route this group.')
      return { row, pattern: preferred, issues, loops: [] }
    }
  })

  // Check the complete plan as drawn, including remote connections that
  // may pass through other groups when manifold contact is switched off.
  const floor = routes.flatMap((r) => r.loops)
  for (const { row, loops, issues } of routes) {
    let conflict = false
    for (const l of loops) {
      if (l.leads.some((path, i) => crossesFloor(path, i ? l.end : l.start, floor))) {
        disconnect(l, row)
        conflict = true
      }
    }
    if (conflict) issues.push('Feed would cross a floor run. Move the manifold or split this group.')
  }
  // An automatic layout remains editable when its feeds need separating.
  // Check again after changes to adjacent groups or remote manifolds.
  const feeds: { route: Route; feed: Outgoing }[] = []
  for (const route of routes) {
    for (const loop of route.loops) {
      for (const i of loop.leads.keys()) {
        const feed = outgoing(route.row.manifold, loop, i)
        for (const existing of feeds) {
          if (existing.route.feedConflict && route.feedConflict) continue
          if (connectionConflict(feed, existing.feed)) {
            existing.route.feedConflict = true
            route.feedConflict = true
          }
        }
        feeds.push({ route, feed })
      }
    }
  }
  for (const m of new Set(routes.map((r) => r.row.manifold))) {
    if (!m?.feeds?.spacing && !m?.feeds?.integrated) continue
    const bank = routes.filter((r) => r.row.manifold?.id === m.id)
    const { conflicts, problem } = checkFeeds(
      m,
      bank.flatMap((r) => r.loops),
    )
    if (problem)
      for (const r of bank) {
        if (!r.loops.some((l) => l.leads.some((path) => conflicts.has(path)))) continue
        r.crowded = true
        r.congested = conflicts
        r.issues.push(problem)
      }
  }
  for (const r of routes) {
    const diagonals = r.loops
      .filter((l) => l.diagonalOverride)
      .map(
        (l) =>
          'P' +
          l.port +
          ' ' +
          (l.diagonalOverride === 'both' ? 'supply and return' : l.diagonalOverride),
      )
    if (diagonals.length)
      r.issues.push(
        'Diagonal override on ' +
          diagonals.join(', ') +
          '. Check feed paths beyond the transition before installation.',
      )
    const overrides = r.loops.filter((l) => l.connectionOverride).map((l) => l.port)
    if (overrides.length)
      r.issues.push(
        'Connection override on ' +
          (overrides.length === 1 ? 'port ' : 'ports ') +
          overrides.join(', ') +
          '. Verify feed separation at the manifold before installation.',
      )
    if (r.feedConflict)
      r.issues.push('Feeds cross or overlap. Adjust the feed points or split the group.')
    else if (r.loops.some((l) => l.shared)) r.issues.push('Check separation along shared feed paths.')
  }
  return routes
}
