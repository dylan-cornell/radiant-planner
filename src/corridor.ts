import { gridPitch, transitionLength } from './feeds.ts'
import { islandTurns, type Notch } from './islands.ts'
import type { Point, Pattern, Room } from './model.ts'
import type { CircuitPlan } from './piping.ts'

// Alternate nested turns between the inward and outward legs. The last
// U-turn returns into the other leg, so both ends exit on the same edge.
export function spiral(width: number, rows: number, s: number, fillCenter = false) {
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
    // When width limits the turns, extend the last U into the long
    // open center, one pitch clear of both neighboring passes.
    if (fillCenter && i === turns - 1 && i > 0 && bottom - top >= 3 * s - 1e-6) {
      const x = (i - 1) * s
      leg.pop()
      leg.push({ x: x + s, y: bottom }, { x: x + s, y: top + s }, { x, y: top + s })
    }
  }
  return [...legs[0], ...legs[1].reverse()]
}

export function snake(width: number, rows: number, s: number) {
  const points: Point[] = []
  for (let i = 0; i < rows; i++)
    points.push({ x: i % 2 ? width : 0, y: i * s }, { x: i % 2 ? 0 : width, y: i * s })
  return points
}

// The corridor axis is parallel to the stack of loop strips. Each strip
// begins at low and consumes whole pairs of passes in increasing order.
export type Band = {
  axis: 'x' | 'y'
  center: number
  side: number
  low: number
  pairs: number
  share: number
}
export type CorridorRun = { band?: Band; points: Point[]; leads: Point[][] }

// Join rectangular pieces before checking whether a keep-out reaches a wall.
// Beside a wall, also bridge seams too narrow for one pass, provided the
// edges line up to within half a pitch. Only the turn limits use this box.
// Clearance checks and the usable area still use the original zones.
function combinedCuts(blocked: Room[], row: CircuitPlan) {
  const {
    group: g,
    manifold: m,
    pex: { spacing: s },
  } = row
  type Box = { x: number; y: number; right: number; bottom: number }
  const boxes: Box[] = []
  const eps = 1e-7
  const contains = (a: Box, b: Box) =>
    a.x <= b.x + eps && a.right >= b.right - eps && a.y <= b.y + eps && a.bottom >= b.bottom - eps
  for (const q of blocked) {
    const c = q.clearance ?? 0
    let a = { x: q.x - c, y: q.y - c, right: q.x + q.w + c, bottom: q.y + q.h + c }
    for (let i = 0; i < boxes.length; ) {
      const b = boxes[i]
      const x = Math.min(a.x, b.x),
        y = Math.min(a.y, b.y)
      const right = Math.max(a.right, b.right),
        bottom = Math.max(a.bottom, b.bottom)
      const gapX = Math.max(a.x, b.x) - Math.min(a.right, b.right)
      const gapY = Math.max(a.y, b.y) - Math.min(a.bottom, b.bottom)
      const dx = Math.max(Math.abs(a.x - b.x), Math.abs(a.right - b.right))
      const dy = Math.max(Math.abs(a.y - b.y), Math.abs(a.bottom - b.bottom))
      const exact =
        contains(a, b) || contains(b, a) || (dy <= eps && gapX <= eps) || (dx <= eps && gapY <= eps)
      if (!exact) {
        const across =
          gapX < s && gapY < 0 && dy <= s / 2 && Math.min(x - g.x, g.x + g.w - right) <= 2 * s
        const down =
          gapY < s && gapX < 0 && dx <= s / 2 && Math.min(y - g.y, g.y + g.h - bottom) <= 2 * s
        if ((!across && !down) || (m && m.x >= x && m.x <= right && m.y >= y && m.y <= bottom)) {
          i++
          continue
        }
      }
      a = { x, y, right, bottom }
      boxes.splice(i, 1)
      i = 0 // The enlarged rectangle may now match another piece.
    }
    boxes.push(a)
  }
  return boxes
}

// Classify from the original group bounds before any strips are shortened.
// A middle-of-wall exclusion must be approached end-on. Trimming the whole
// bank from that side instead would discard usable floor on both sides of it.
export function wallCuts(row: CircuitPlan, blocked: Room[], preferred?: Pattern) {
  const {
    group: g,
    pex: { spacing },
  } = row
  const gap = 2 * spacing
  const cuts = combinedCuts(blocked, row).map(({ x, y, right, bottom }) => {
    const atX = Math.min(x - g.x, g.x + g.w - right) <= gap
    const atY = Math.min(y - g.y, g.y + g.h - bottom) <= gap
    return { x, y, w: right - x, h: bottom - y, atX, atY }
  })
  const m = row.manifold
  const corner = m && (m.x === g.x || m.x === g.x + g.w) && (m.y === g.y || m.y === g.y + g.h)
  // A spiral request at a corner can still use the perimeter solution.
  // Serpentine layouts can instead fold the outer turns around the island.
  const island =
    !!m &&
    (!corner || preferred === 'serpentine' || !!m.feeds?.axis) &&
    cuts.some((q) => !q.atX && !q.atY)
  const alongX = cuts.every((q) => q.atX || (island && !q.atY))
  const alongY = cuts.every((q) => q.atY || (island && !q.atX))
  return { cuts, alongX, alongY, island }
}

// One short pass limits the entire spiral. Try a second division at the
// first and last pair affected by each wall notch. Assign extra loops to
// the sections with the most tubing per loop, then rank the actual paths.
function spiralPairs(
  notches: Notch[],
  start: number,
  pairs: number,
  s: number,
  span: number,
  n: number,
) {
  const boundaries = new Set([0, pairs])
  const clamp = (k: number) => Math.max(0, Math.min(pairs, k))
  for (const q of notches) {
    boundaries.add(clamp(Math.floor((q.y - start + 1e-7) / (2 * s))))
    boundaries.add(clamp(Math.ceil((q.end - start - 1e-7) / (2 * s))))
  }
  if (boundaries.size > n + 1) return
  const edges = [...boundaries].sort((a, b) => a - b)
  const sections = edges.slice(1).map((end, i) => {
    const first = edges[i]
    let width = span
    for (const q of notches)
      if (q.y < start + end * 2 * s - 1e-7 && q.end > start + first * 2 * s + 1e-7)
        width = Math.min(width, q.near)
    return { size: end - first, width, loops: 1 }
  })
  const load = (q: (typeof sections)[number]) => (q.size > q.loops ? (q.width * q.size) / q.loops : 0)
  for (let i = sections.length; i < n; i++) {
    const next = sections.reduce((a, b) => (load(a) >= load(b) ? a : b))
    next.loops++
  }
  return sections.flatMap(({ size, loops }) =>
    Array.from({ length: loops }, (_, i) => Math.floor(size / loops) + (i < size % loops ? 1 : 0)),
  )
}

// Work in coordinates relative to the manifold, with the feed corridor
// along the local y axis. Each bank of strips opens onto its own side.
export function* corridors(
  row: CircuitPlan,
  pattern: Pattern,
  shift = 0,
  mains: Room[] = [],
  edges = wallCuts(row, []),
  original = row.group,
) {
  const {
    group: g,
    manifold: marker,
    count,
    pex: { spacing: s },
  } = row
  if (
    !marker ||
    marker.x < original.x ||
    marker.x > original.x + original.w ||
    marker.y < original.y ||
    marker.y > original.y + original.h
  )
    return
  // The lane origin may move inside the trimmed rectangle. Both leads
  // still terminate at the real manifold and include that distance.
  const m = {
    ...marker,
    x: Math.max(g.x, Math.min(marker.x, g.x + g.w)),
    y: Math.max(g.y, Math.min(marker.y, g.y + g.h)),
  }
  const custom = row.divisions
  const rules = m.feeds
  const { cuts, alongX, alongY } = edges
  for (const swap of [!m.vertical, m.vertical]) {
    if (custom) {
      if (swap !== (custom[0].axis === 'x')) continue
      shift = custom[0].center - (swap ? m.y : m.x)
      if (
        rules?.axis &&
        (rules.axis !== custom[0].axis ||
          Math.abs((swap ? marker.y : marker.x) + (rules.offset ?? 0) - custom[0].center) > 1e-6)
      )
        continue
    } else if (rules?.axis) {
      if (swap !== (rules.axis === 'x') || shift !== 0) continue
      shift = (rules.offset ?? 0) + (swap ? marker.y - m.y : marker.x - m.x)
    }
    if (!(swap ? alongY : alongX)) continue
    // Slide the lane axis while leaving the manifold and exterior walls fixed.
    const left = (swap ? m.y - g.y : m.x - g.x) + shift
    const right = (swap ? g.h : g.w) - left
    if (
      rules?.axis
        ? Math.min(left, right) < 0
        : shift && (count === 1 || Math.min(left, right) < 1.5 * s)
    )
      continue

    const world = (x: number, y: number) => ({
      x: m.x + (swap ? y : x + shift),
      y: m.y + (swap ? x + shift : y),
    })

    function bank(span: number, side: number, n: number, align = false): CorridorRun[] {
      if (!n) return []
      let height = swap ? g.w : g.h
      let top = swap ? g.x - m.x : g.y - m.y
      let bottom = top + height
      const obstacles = []
      const notches: Notch[] = []
      // Project each exclusion onto this side of the feed corridor.
      // Shorten only the strips behind a corner keep-out. The other
      // side retains the full wall length.
      let exit = 0,
        sideClearance = Infinity
      for (const q of [...cuts, ...mains]) {
        const x = (swap ? q.y - m.y : q.x - m.x) - shift,
          y = swap ? q.x - m.x : q.y - m.y
        const edge = x + (swap ? q.h : q.w),
          end = y + (swap ? q.w : q.h)
        const far = side > 0 ? edge : -x,
          near = side > 0 ? x : -edge
        if (far <= 0 || near >= span) continue
        sideClearance = Math.min(sideClearance, near)
        const transverse = far > span * 0.25 || (near >= 0 && end - y <= 2 * s)
        const keepout = 'atX' in q
        if (keepout && !(q.atX && q.atY)) {
          // A keep-out along the far wall shortens individual turns.
          // Reject this orientation if doing so would strand floor behind it.
          const island = !q.atX && !q.atY
          if (near <= 0 || (island ? pattern !== 'serpentine' : span - far > 2 * s)) return []
          notches.push({ near, far, y, end, island })
          continue
        }
        if (keepout || transverse) {
          if (y - top < bottom - end) {
            top = Math.max(top, end)
            if (near <= 0) exit = Math.max(exit, end)
          } else {
            bottom = Math.min(bottom, y)
            if (near <= 0) exit = Math.min(exit, y)
          }
        } else obstacles.push({ far, y, end })
      }
      height = bottom - top
      // Allocate whole pairs across the bank, with the longer strips
      // nearest the manifold where their feeds are shortest.
      const pairs = Math.floor(height / (2 * s) + 1e-9)
      if (pairs < n) return []
      const assigned = custom?.filter((b) => b.side === side)
      if (
        assigned &&
        (assigned.length !== n || assigned.reduce((sum, b) => sum + b.pairs, 0) !== pairs)
      )
        return []
      const order = Array.from({ length: n }, (_, i) => i)
      const distance = (i: number) => Math.abs(top + (height * (i + 0.5)) / n)
      order.sort((a, b) => distance(a) - distance(b))
      let cursor = top + (height - 2 * s * pairs) / 2
      const interior = notches.some((q) => q.island)
      const turns = interior ? islandTurns(notches, cursor, pairs, s, span, n) : undefined
      if (interior && !turns) return []
      const aligned =
        align && notches.length ? spiralPairs(notches, cursor, pairs, s, span, n) : undefined
      if (align && notches.length && !aligned) return []
      const strips = Array.from({ length: n }, (_, i) => {
        const rows =
          2 *
          (assigned?.[i].pairs ??
            aligned?.[i] ??
            turns?.counts[i] ??
            Math.floor(pairs / n) + (order.indexOf(i) < pairs % n ? 1 : 0))
        const low = cursor + (swap ? m.x : m.y)
        const depth = (rows - 1) * s
        const center = cursor + (rows * s) / 2
        cursor += rows * s
        const sign = center >= 0 ? 1 : -1
        const y = center - (sign * depth) / 2
        return { low, rows, depth, sign, y, next: y + sign * (pattern === 'spiral' ? s : depth) }
      })
      // Peel the nearest feeds off first. The farthest pipes stay closest
      // to the corridor axis, so a turn never cuts through a longer feed.
      const lanes = new Map<number, Point[]>()
      const pitch = rules?.integrated ? gridPitch(m, s) : rules?.spacing || Math.min(2.5, s / 2)
      const offsets = new Map<number, number>()
      const targets = strips.flatMap(({ y, next }) => [y, next])
      for (const sign of [-1, 1]) {
        const lip = Math.max(
          0,
          ...obstacles
            .filter((o) => (sign > 0 ? o.end > 0 && o.y <= 0 : o.y < 0 && o.end >= 0))
            .map((o) => o.far),
        )
        const ordered = targets
          .filter((y) => sign * y > 1e-7 || (lip && Math.abs(y) < 1e-7))
          .sort((a, b) => sign * (b - a))
        const fan = Math.min(
          (Math.abs(ordered.at(-1) ?? 0) - Math.abs(exit)) / 2,
          // Keep both banks' takeoffs close to the same line when the
          // corridor slides sideways to balance unequal pass lengths.
          alongX !== alongY && shift && !mains.length ? s / 4 : pitch * ordered.length,
        )
        if (rules?.integrated && !exit && !lip) {
          // Split the fan at 45 degrees. Keep compact takeoffs inside the
          // transition. When space is insufficient, checkFeeds flags the
          // compressed candidate so it remains a diagnostic preview only.
          const t = transitionLength(m)
          const opposite = Math.min(...targets.filter((y) => sign * y <= 0).map(Math.abs))
          const first = Math.min(Math.abs(ordered.at(-1) ?? 0), Math.max(pitch / 2, pitch - opposite))
          const origin = world(0, 0)
          const along = swap ? 'y' : 'x',
            across = swap ? 'x' : 'y'
          const dx = side * (origin[along] - marker![along])
          const dy = sign * (origin[across] - marker![across])
          // The farthest connections leave parallel to the corridor. The
          // others first travel across the grid, then turn into their lane.
          const vertical = Math.max(
            0,
            Math.min(ordered.length, Math.floor((t * Math.SQRT1_2 - dx) / pitch + 0.5)),
          )
          const outer = ordered.length - vertical

          const yEdge = t * Math.SQRT1_2
          const scale = outer ? Math.min(1, Math.max(0, yEdge - dy) / (first + (outer - 1) * pitch)) : 1
          ordered.forEach((y, i) => {
            let offset = (i + 0.5) * pitch
            offsets.set(y, offset)
            const lane: Point[] = []
            const outside = sign > 0 ? top : -bottom
            if (outside > 0 && i === ordered.length - 1 && sideClearance > 0)
              offset = Math.min(offset, sideClearance * 0.98)
            const x = dx + offset,
              height = dy + Math.abs(y)
            const at = (u: number, v: number) => world(side * (u - dx), sign * (v - dy))
            const angle = (((i + 0.5) / ordered.length) * Math.PI) / 2
            if (i < vertical || x <= 0) {
              const rise = Math.min(
                height,
                Math.max(outside > 0 ? Math.min(t / 2, height / 2) : 0, Math.abs(x) / Math.tan(angle)),
                Math.sqrt(Math.max(0, t * t - x * x)),
              )
              if (rise > 1e-6 && rise < height - 1e-6 && Math.abs(x) > 1e-6) lane.push(at(x, rise))
            } else {
              const level = Math.min(height, dy + (first + (ordered.length - 1 - i) * pitch) * scale)
              const width = Math.min(
                x,
                Math.max(dx + (vertical - 0.5) * pitch, level * Math.tan(angle)),
                Math.sqrt(Math.max(0, t * t - level * level)),
              )
              if (width < x - 1e-6) lane.push(at(width, level))
              if (level < height - 1e-6) lane.push(at(x, level))
            }
            lane.push(world(side * offset, y))
            lanes.set(y, lane)
          })
          continue
        }
        ordered.forEach((y, i) => {
          const offset = lip + (i + 1) * pitch
          offsets.set(y, offset)
          // A transverse supply ends at the manifold. Leave the opposite
          // face in order before fanning out beyond its clearance.
          const approach = exit
            ? [world((-side * pitch * (ordered.length - i)) / (ordered.length + 1), exit)]
            : []
          const turn = lip ? (-sign * (i + 1) * pitch) / ordered.length : exit + sign * fan
          lanes.set(y, [...approach, world(side * offset, turn), world(side * offset, y)])
        })
      }
      const runs: CorridorRun[] = []
      for (const { low, rows, depth, sign, y, next } of strips) {
        // Only reserve lanes that actually pass this strip.
        const last = y + sign * depth
        let inset = Math.max(s / 2, rules?.axis ? (rules.width ?? 0) / 2 : 0)
        for (const o of obstacles)
          if (o.y < Math.max(y, last) + s / 2 && o.end > Math.min(y, last) - s / 2)
            inset = Math.max(inset, o.far + s / 2)
        for (const [target, offset] of offsets) {
          if (target > 0 ? target >= Math.min(y, last) - 1e-7 : target <= Math.max(y, last) + 1e-7)
            inset = Math.max(inset, offset + pitch)
        }
        const limit = (a: number, b: number) => {
          let outer = span
          for (const q of notches)
            if (q.y < Math.max(a, b) + s / 2 - 1e-7 && q.end > Math.min(a, b) - s / 2 + 1e-7)
              outer = Math.min(outer, q.near)
          return outer - inset - s / 2
        }
        const width = pattern === 'spiral' ? limit(y, last) : span - inset - s / 2
        if (width < s || (pattern === 'spiral' && rows > 2 && width < 3 * s)) return []
        // Center the remaining passes when the last spiral turn is limited
        // by the width instead of the depth.
        const reach =
          pattern === 'spiral' && width < depth
            ? (2 * Math.floor((width / s + 1 + 1e-8) / 2) - 1) * s
            : width
        const path =
          pattern === 'spiral'
            ? spiral(reach, rows, s, !!row.optimization || !!cuts.length || !!mains.length)
            : snake(reach, rows, s)

        // Each serpentine U-turn has two passes. Keep their outer
        // endpoints aligned and leave the feed side at its original inset.
        if (notches.length && pattern === 'serpentine') {
          for (let i = 1; i < path.length; i += 4) {
            const length = limit(y + sign * path[i].y, y + sign * path[i + 1].y)
            if (length < s) return []
            path[i].x = path[i + 1].x = length
          }
        }
        turns?.extend(path, y, sign, inset)
        // A single strip below a corner cut can start its first pass
        // beside the obstruction. Replace the end of its supply lane
        // with an odd number of passes running alongside the keep-out.
        let supplyY = y
        if (
          !rules?.integrated &&
          !interior &&
          n === 1 &&
          count > 1 &&
          row.optimization?.partialRows &&
          pattern === 'serpentine' &&
          !mains.length &&
          Number.isFinite(sideClearance) &&
          sign * y >= 2 * s
        ) {
          const room = Math.min(sideClearance - inset - s / 2, path[1].x - s)
          const passes = Math.floor((room / s + 1) / 2) * 2 - 1
          if (passes > 0 && passes <= 512) {
            const lane = lanes.get(y)!
            // Keep the new terminal beyond the fan, even on a mirrored bank.
            const fan = Math.abs(swap ? lane[0].x - m.x : lane[0].y - m.y)
            supplyY = sign * Math.max(s, fan + 1e-4)
            const delta = sign * (supplyY - y)
            const extra = [{ x: 0, y: delta }]
            for (let i = 1; i <= passes; i++) {
              const x = i * s
              extra.push({ x, y: i % 2 ? delta : 0 }, { x, y: i % 2 ? 0 : delta })
            }
            path.splice(0, 1, ...extra)
            lanes.set(supplyY, [...lane.slice(0, -1), world(side * offsets.get(y)!, supplyY)])
          }
        }
        const points = path.map((p) =>
          world(side * (inset + (width - reach) / 2 + p.x), y + sign * p.y),
        )
        const lead = (p: Point, d: number) => [
          { x: marker!.x, y: marker!.y },
          ...(lanes.get(d) ?? []),
          p,
        ]
        const band: Band = {
          axis: swap ? 'x' : 'y',
          center: (swap ? m.y : m.x) + shift,
          side,
          low,
          pairs: rows / 2,
          share: 0,
        }
        runs.push({
          band,
          points,
          leads: [lead(points[0], supplyY), lead(points.at(-1)!, next).reverse()],
        })
      }
      return runs
    }

    const alignments =
      !custom && pattern === 'spiral' && count > 2 && cuts.some((q) => q.atX !== q.atY)
        ? [false, true]
        : [false]
    const near = Math.min(left, right)
    if (near < 1.5 * s) {
      for (const align of alignments) {
        const runs = bank(Math.max(left, right), left < right ? 1 : -1, count, align)
        if (runs.length) yield runs
      }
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
    for (const n of custom
      ? [custom.filter((b) => b.side < 0).length]
      : new Set([Math.floor(ideal), Math.ceil(ideal)])) {
      if (n < 1 || n >= count) continue
      for (const align of alignments) {
        const a = bank(left, -1, n, align),
          b = bank(right, 1, count - n, align)
        if (a.length + b.length === count) yield [...a, ...b]
      }
    }
  }
}

// Reserve perimeter lanes for clipped serpentine runs. A detached strip
// behind an island can open on the far wall and be fed around the top.
// Work in the scan's frame with the corner manifold as the origin.
export function perimeterRuns(
  row: CircuitPlan,
  paths: Point[][],
  transpose: boolean,
): CorridorRun[] | undefined {
  const {
    group: g,
    manifold: m,
    pex: { spacing: s },
  } = row
  if (!m || !paths.length) return
  const sx = m.x === g.x ? 1 : m.x === g.x + g.w ? -1 : 0
  const sy = m.y === g.y ? 1 : m.y === g.y + g.h ? -1 : 0
  if (!sx || !sy) return
  const world = (u: number, v: number) => ({
    x: m.x + sx * (transpose ? v : u),
    y: m.y + sy * (transpose ? u : v),
  })
  const width = transpose ? g.h : g.w
  const local = paths.map((ps) =>
    ps.map((p) => {
      const x = sx * (p.x - m.x),
        y = sy * (p.y - m.y)
      return transpose ? { x: y, y: x } : { x, y }
    }),
  )
  const ends = local.flatMap((ps) => [ps[0], ps.at(-1)!])
  const left = ends.filter((p) => p.x < s)
  const right = ends.filter((p) => p.x > width - s)
  if (left.length + right.length !== ends.length) return
  const pitch = m.feeds?.integrated ? gridPitch(m, s) : m.feeds?.spacing || Math.min(2.5, s / 2)
  const nearInset = Math.max(s / 2, (left.length + 1) * pitch)
  const farInset = Math.max(s / 2, (right.length + 1) * pitch)
  if (nearInset + farInset + 2 * s >= width) return
  const fan = Math.min(...local.flat().map((p) => p.y)) / 2
  const farPitch = Math.min(pitch, (fan * 2) / (right.length + 1))
  if (right.length && farPitch < 1) return
  const lanes = new Map<Point, Point[]>()
  for (const side of [left, right]) {
    side.sort((p, q) => q.y - p.y)
    for (const [i, p] of side.entries()) {
      const d = (i + 1) * (side === left ? pitch : farPitch)
      const lane =
        side === left
          ? [world(d, fan), world(d, p.y)]
          : [world(nearInset * 2, d), world(width - d, d), world(width - d, p.y)]
      lanes.set(p, [world(0, 0), ...lane])
    }
  }
  const result: CorridorRun[] = []
  for (const ps of local) {
    const points = ps.map((p) => world(Math.max(nearInset, Math.min(width - farInset, p.x)), p.y))
    for (let i = 1; i < points.length; i += 2)
      if (Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y) < s - 1e-4) return
    result.push({
      points,
      leads: [
        [...lanes.get(ps[0])!, points[0]],
        [points.at(-1)!, ...lanes.get(ps.at(-1)!)!.slice().reverse()],
      ],
    })
  }
  return result
}
