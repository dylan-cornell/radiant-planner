import type { Plan, Point, Room } from './model.ts'
import { connectionRegion, inside, intersects, vertices, reshape, clearPoint } from './geometry.ts'
import { feedConflict } from './crossings.ts'
import { pathInside, pathLength } from './connections.ts'

export type Boiler = Point & { spacing: number; clearance: number }
export const boilerId = '@boiler'
export const boilerDefaults = { spacing: 4, clearance: 4 }
export function validBoiler(b: Boiler) {
  return (
    !!b &&
    [b.x, b.y, b.spacing, b.clearance].every(Number.isFinite) &&
    Math.abs(b.x) < 1e6 &&
    Math.abs(b.y) < 1e6 &&
    b.spacing >= 1 &&
    b.spacing <= 48 &&
    b.clearance >= 0 &&
    b.clearance <= 120
  )
}

type Axis = 'x' | 'y'
const other = (k: Axis) => (k === 'x' ? 'y' : 'x')
const axes: Axis[] = ['x', 'y']
const epsilon = 1e-6
const diff = (p: Point, q: Point) => Math.hypot(q.x - p.x, q.y - p.y)
const box = (a: Point, b: Point): Room => ({
  kind: 'keepout',
  id: '',
  name: 'Boiler line clearance',
  openings: [],
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
})
export function overlaps(a: Room, b: Room) {
  return (
    a.x < b.x + b.w - epsilon &&
    a.x + a.w > b.x + epsilon &&
    a.y < b.y + b.h - epsilon &&
    a.y + a.h > b.y + epsilon
  )
}
function simplify(ps: Point[]) {
  const line: Point[] = []
  for (const p of ps) {
    const b = line.at(-1),
      a = line.at(-2)
    if (b && diff(b, p) < epsilon) continue
    if (a && b && axes.some((k) => a[k] === b[k] && b[k] === p[k])) {
      if ((b.x - a.x) * (p.x - b.x) + (b.y - a.y) * (p.y - b.y) < 0) return []
      line.pop()
    }
    line.push({ x: p.x, y: p.y })
  }
  return line
}
// Flat ends terminate at the equipment faces. A square at each elbow
// covers the full outside corner of both parallel centerlines.
function pair(points: Point[], b: Boiler) {
  const half = b.spacing / 2,
    radius = half + b.clearance
  const normals: Point[] = []
  const masks: Room[] = []
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      z = points[i]
    if (diff(a, z) < (i === 1 || i === points.length - 1 ? radius : 2 * radius) - epsilon) return
    const dx = Math.sign(z.x - a.x),
      dy = Math.sign(z.y - a.y)
    if (dx && dy) return
    normals.push({ x: -dy, y: dx })
    const start = i === 1 ? 0 : radius,
      end = i === points.length - 1 ? 0 : radius
    const mask = box(
      { x: a.x - dx * start - dy * radius, y: a.y - dy * start + dx * radius },
      { x: z.x + dx * end + dy * radius, y: z.y + dy * end - dx * radius },
    )
    if (masks.slice(0, -1).some((q) => overlaps(q, mask))) return
    masks.push(mask)
  }
  const leg = (delta: number) =>
    points.map((p, i) => ({
      x: p.x + delta * ((normals[i - 1]?.x ?? 0) + (normals[i]?.x ?? 0)),
      y: p.y + delta * ((normals[i - 1]?.y ?? 0) + (normals[i]?.y ?? 0)),
    }))
  const supply = leg(half),
    back = leg(-half).reverse()
  return { masks, supply, back, supplyLength: pathLength(supply), returnLength: pathLength(back) }
}

// Try short orthogonal paths first. The outer coordinates of obstacles
// and the inner coordinates of walls also provide lanes for detours.
function* paths(a: Point, z: Point, k: Axis, lanes: Record<Axis, number[]>, r: number) {
  const j = other(k)
  yield [a, { ...a, [k]: z[k] }, z]
  const bends = lanes[k].filter(
    (x) => Math.abs(x - a[k]) >= r - epsilon && Math.abs(x - z[k]) >= r - epsilon,
  )
  for (const x of bends) yield [a, { ...a, [k]: x }, { ...z, [k]: x }, z]
  for (const x of bends.slice(0, 10))
    for (const y of lanes[j].slice(0, 12)) {
      if (Math.abs(y - a[j]) < 2 * r - epsilon || Math.abs(y - z[j]) < r - epsilon) continue
      yield [a, { ...a, [k]: x }, { x: 0, y: 0, [k]: x, [j]: y }, { ...z, [j]: y }, z]
    }
}

function calculate(plan: Plan, b: Boiler) {
  const banks = plan.manifolds ?? []
  const keepouts = (plan.zones ?? []).filter((z) => z.kind === 'keepout')
  const radius = b.spacing / 2 + b.clearance
  const free = connectionRegion(plan.rooms, keepouts, 0)
  const within = pathInside(free.free)
  const blocks = free.blocked.map((ring) => reshape(box(b, b), ring))
  const walls = free.floor.flat()
  const extent = (k: Axis) => {
    const ns = walls.map((w) => w[k])
    return { lo: Math.min(...ns), hi: Math.max(...ns) }
  }
  const bounds = { x: extent('x'), y: extent('y') }
  // Prefer runs near the perimeter over cutting through the middle of the slab.
  function interiorCost(ps: Point[]) {
    let cost = 0
    for (let i = 1; i < ps.length; i++) {
      const a = ps[i - 1],
        d = ps[i]
      const j = a.x === d.x ? 'x' : 'y'
      const { lo, hi } = bounds[j]
      cost += (diff(a, d) * Math.min(a[j] - lo, hi - a[j])) / (hi - lo)
    }
    return cost
  }
  const pipes: Point[][] = []

  const masks: Room[] = []
  const fits = (m: Room) => {
    if (masks.some((q) => overlaps(m, q))) return false
    const corners = vertices(m)
    return (
      within([...corners, corners[0]]) &&
      inside(m, plan.rooms) &&
      !blocks.some((q) => overlaps(m, q) && intersects(m, q))
    )
  }
  function route(m: Point) {
    if (
      diff(b, m) < radius ||
      !clearPoint(b, keepouts) ||
      !clearPoint(m, keepouts) ||
      !within([b]) ||
      !within([m])
    )
      return
    const candidates: { ps: Point[]; cost: number }[] = []
    const coordinates = free.free.flat().concat(masks.flatMap(vertices))
    const lane = (k: Axis) => {
      const extra = coordinates.flatMap((p) => [p[k] - radius, p[k] + radius])
      const cost = (x: number) => Math.abs(x - b[k]) + Math.abs(x - m[k])
      return [...new Set(extra)]
        .sort((x, y) => cost(x) - cost(y) || Math.abs(x - b[k]) - Math.abs(y - b[k]))
        .slice(0, 32)
    }
    const lanes = { x: lane('x'), y: lane('y') }
    // Wall-mounted equipment can take off from its inside face.
    // Fan out additional ports only alongside an existing pair.
    function face(p: Point, j: Axis) {
      const { lo, hi } = bounds[j]
      return Math.max(lo + radius, Math.min(hi - radius, p[j]))
    }
    for (const k of axes) {
      const j = other(k)
      const base = face(b, j)
      const starts = [base]
      for (const mask of masks) {
        if (b[k] !== mask[k] && b[k] !== mask[k] + (k === 'x' ? mask.w : mask.h)) continue
        starts.push(mask[j] - radius, mask[j] + (j === 'x' ? mask.w : mask.h) + radius)
      }
      for (const along of new Set(starts)) {
        if (Math.abs(along - base) > banks.length * radius * 2) continue
        const start = { x: b.x, y: b.y, [j]: along }
        if (!within([b, start])) continue
        for (const dest of [m, { ...m, [k]: face(m, k) }, { ...m, [j]: face(m, j) }]) {
          if (dest !== m && (diff(dest, m) < epsilon || !within([m, dest]))) continue
          for (const path of paths(start, dest, k, lanes, radius)) {
            const ps = simplify(path)
            if (ps.length < 2 || ps[0][j] !== ps[1][j]) continue
            const end = ps.at(-1)!,
              penultimate = ps.at(-2)!
            if ((end.x - penultimate.x) * (m.x - end.x) + (end.y - penultimate.y) * (m.y - end.y) !== 0)
              continue
            const cost =
              pathLength(ps) + interiorCost(ps) + 2 * Math.abs(along - base) + (ps.length - 2) * radius
            candidates.push({ ps, cost })
          }
        }
      }
    }
    const tried = new Set<string>()
    for (const { ps } of candidates.sort((a, b) => a.cost - b.cost)) {
      const key = JSON.stringify(ps)
      if (tried.has(key)) continue
      tried.add(key)
      const trial = pair(ps, b)
      if (!trial || !trial.masks.every(fits)) continue
      if (
        trial.masks.some((q) =>
          banks.some((p) => p !== m && p.x > q.x && p.y > q.y && p.x < q.x + q.w && p.y < q.y + q.h),
        )
      )
        continue
      const outward = trial.back.slice().reverse()
      if (pipes.some((p) => feedConflict(p, trial.supply) || feedConflict(p, outward))) continue
      pipes.push(trial.supply, outward)
      masks.push(...trial.masks)
      return trial
    }
  }
  const pairs = new Map([...banks].sort((a, c) => diff(b, c) - diff(b, a)).map((m) => [m.id, route(m)]))
  const branches = banks.map((m, i) => ({
    id: m.id,
    ref: 'M' + (i + 1),
    name: m.name,
    pair: pairs.get(m.id),
  }))
  const warnings = branches
    .filter((t) => !t.pair)
    .map(
      (t) =>
        t.ref +
        ' · No clear boiler path. Move the equipment onto the slab or adjust spacing, clearance or keep-outs.',
    )
  if (!banks.length) warnings.push('Place a manifold to connect the boiler.')
  return { boiler: b, branches, masks, warnings }
}
export type Mains = ReturnType<typeof calculate>
const cache = new WeakMap<Plan, Mains>()
export function boilerLines(plan: Plan) {
  if (!plan.boiler) return
  let result = cache.get(plan)
  if (!result) {
    result = calculate(plan, plan.boiler)
    cache.set(plan, result)
  }
  return result
}
export function reserved(plan: Plan) {
  return boilerLines(plan)?.masks ?? []
}
