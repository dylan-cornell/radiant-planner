import type { Point } from './model.ts'
import type { RunPath } from './manual.ts'
import { pathLength } from './connections.ts'

// Only the original intersection and its radius are stored in the project.
// Endpoints stay shared with the floor for the connection and crossing checks.
export type LeadPoint = Point & { bendRadius?: number }
type Bend = {
  index: number
  radius: number
  sweep: number
  trim: number
  from: Point
  to: Point
}
const distance = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y)
const eps = 1e-6
export const validRadius = (r: number) => Number.isFinite(r) && r > 0 && r <= 48

export function leadTurn(path: Point[], i: number) {
  const a = path[i - 1],
    p = path[i],
    b = path[i + 1]
  return !!a && !!b && Math.abs((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) >= 1e-7
}

function bend(points: Point[], i: number, radius: number): Bend | undefined {
  const a = points[i - 1],
    b = points[i],
    c = points[i + 1]
  if (!a || !c || !validRadius(radius)) return
  const before = distance(a, b),
    after = distance(b, c)
  if (Math.min(before, after) <= eps) return
  const ux = (b.x - a.x) / before,
    uy = (b.y - a.y) / before
  const vx = (c.x - b.x) / after,
    vy = (c.y - b.y) / after
  const sweep = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  if (Math.abs(sweep) < eps || Math.PI - Math.abs(sweep) < eps) return
  const trim = radius * Math.tan(Math.abs(sweep) / 2)
  return {
    index: i,
    radius,
    sweep,
    trim,
    from: { x: b.x - ux * trim, y: b.y - uy * trim },
    to: { x: b.x + vx * trim, y: b.y + vy * trim },
  }
}

function fitError(points: LeadPoint[], i: number, radius: number, minimum: number) {
  if (!validRadius(radius)) return 'Enter a positive radius up to 48 in (1219.2 mm).'
  if (radius + eps < minimum) return 'Radius is below the PEX minimum.'
  const arc = bend(points, i, radius)
  if (!arc) return 'Select a turn between two straight segments.'
  for (const j of [i - 1, i + 1]) {
    const r = points[j].bendRadius
    const taken = r ? (bend(points, j, r)?.trim ?? 0) : 0
    if (arc.trim + taken > distance(points[i], points[j]) + eps)
      return 'Not enough straight pipe. Move the point or use a smaller radius.'
  }
  return ''
}

// An extra handle can run past the floor connection and then retrace the
// same pipe. Work from the manifold toward the floor on either lead.
export function removeBendTail(run: RunPath, lead: number): RunPath {
  const path = run.leads[lead]
  if (path.length < 4 || run.points.length < 2) return run
  const ps = lead ? path.slice().reverse() : path
  const end = lead ? run.points.length - 1 : 0
  const tip = run.points[end],
    next = run.points[lead ? end - 1 : 1]
  const span = distance(tip, next)
  if (span <= eps || distance(tip, ps.at(-1)!) > eps) return run
  const dx = (next.x - tip.x) / span,
    dy = (next.y - tip.y) / span
  const along = (p: Point) => (p.x - tip.x) * dx + (p.y - tip.y) * dy
  const aligned = (p: Point) => Math.abs((p.x - tip.x) * dy - (p.y - tip.y) * dx) <= eps
  let i = ps.length - 2
  while (i > 1 && !ps[i].bendRadius && aligned(ps[i]) && along(ps[i]) >= -eps) i--
  const corner = ps[i]
  if (i === ps.length - 2 || !corner.bendRadius || !aligned(corner) || along(corner) >= -eps) return run
  const arc = bend(ps, i, corner.bendRadius)
  if (!arc) return run
  // Preserve the original join when possible. If the tangent extends onto
  // the pass, move only the shared endpoint, never through the next turn.
  const shift = along(arc.to)
  if (shift >= span - eps) return run
  const joint = shift > eps ? arc.to : tip
  const cleaned = [...ps.slice(0, i + 1), joint]
  if (fitError(cleaned, i, corner.bendRadius, 0)) return run
  const points = run.points.slice()
  points[end] = joint
  const leads = run.leads.slice()
  leads[lead] = lead ? cleaned.reverse() : cleaned
  return { ...run, points, leads }
}

// Bulk rounding keeps custom bends. Reserve the space for each accepted turn
// before considering the next one, including two bends on a shared leg.
export function roundLeads(
  run: RunPath,
  radius: number,
  minimum: number,
  selected?: { lead: number; index: number },
) {
  let changed = 0
  const skippedPoints = new Map<LeadPoint, string>()
  const leads = run.leads.map((path, j) => {
    if (selected && selected.lead !== j) return path
    const next = path.slice()
    for (let i = 1; i < next.length - 1; i++) {
      if (selected ? i !== selected.index : next[i].bendRadius !== undefined) continue
      const problem = fitError(next, i, radius, minimum)
      if (problem) {
        skippedPoints.set(next[i], problem)
        continue
      }
      next[i] = { ...next[i], bendRadius: radius }
      changed++
    }
    return next
  })
  let result = changed ? { ...run, leads } : run
  for (const [j, path] of leads.entries()) {
    if (selected && selected.lead !== j) continue
    result = removeBendTail(result, j)
    if (result.leads[j].length < path.length) {
      const kept = new Set(result.leads[j])
      for (const p of path) if (!kept.has(p)) skippedPoints.delete(p)
    }
  }
  const trimmed = leads.some((ps, i) => ps.length > result.leads[i].length)
  return {
    run: result,
    changed,
    trimmed,
    skipped: skippedPoints.size,
    error: skippedPoints.values().next().value ?? '',
  }
}

export function leadGeometry(controls: LeadPoint[], minimum: number) {
  const vertices: Point[] = [controls[0]]
  const trace: Point[] = [controls[0]]
  const arcs: Bend[] = []
  let length = pathLength(controls)
  let error = ''
  for (let i = 1; i < controls.length; i++) {
    const point = controls[i],
      radius = point.bendRadius
    const problem = radius === undefined ? '' : fitError(controls, i, radius, minimum)
    if (problem) error ||= 'Point ' + i + ' · ' + problem
    if (radius === undefined || problem) {
      if (distance(vertices.at(-1)!, point) <= eps && vertices.length > 1) {
        // Preserve endpoint identity when a bend consumes the entire final leg.
        const last = arcs.at(-1)
        if (last && last.to === vertices.at(-1)) last.to = point
        vertices[vertices.length - 1] = trace[trace.length - 1] = point
      } else {
        vertices.push(point)
        trace.push(point)
      }
      continue
    }
    const arc = bend(controls, i, radius)!
    const prev = vertices.at(-1)!
    if (distance(prev, arc.from) <= eps) arc.from = prev
    else {
      vertices.push(arc.from)
      trace.push(arc.from)
    }
    arcs.push(arc)
    length += radius * Math.abs(arc.sweep) - 2 * arc.trim
    // The SVG, CAD bulge and takeoff use the exact arc. Sample it for the
    // existing segment checks, with chord deviation below 0.002 inches.
    const angle = Math.min(Math.PI / 18, 2 * Math.acos(Math.max(0, 1 - 0.002 / radius)))
    const count = Math.ceil(Math.abs(arc.sweep) / angle)
    if (trace.length + count > 4096)
      return {
        controls,
        vertices: controls,
        trace: controls,
        arcs: [] as Bend[],
        length: pathLength(controls),
        error: 'Too many rounded points on this lead. Simplify the path.',
      }
    const dir = Math.sign(arc.sweep)
    const dx = (point.x - arc.from.x) / arc.trim,
      dy = (point.y - arc.from.y) / arc.trim
    const cx = arc.from.x - dir * dy * radius,
      cy = arc.from.y + dir * dx * radius
    const start = Math.atan2(arc.from.y - cy, arc.from.x - cx)
    for (let k = 1; k < count; k++) {
      const t = start + (arc.sweep * k) / count
      trace.push({ x: cx + radius * Math.cos(t), y: cy + radius * Math.sin(t) })
    }
    vertices.push(arc.to)
    trace.push(arc.to)
  }
  return { controls, vertices, trace, arcs, length, error }
}
export type LeadGeometry = ReturnType<typeof leadGeometry>

export function leadPath(geometry: LeadGeometry) {
  const turns = new Map(geometry.arcs.map((a) => [a.to, a]))
  return geometry.vertices
    .map((p, i) => {
      const arc = turns.get(p)
      const cmd = arc
        ? 'A' + arc.radius + ' ' + arc.radius + ' 0 0 ' + (arc.sweep > 0 ? 1 : 0) + ' '
        : i
          ? 'L'
          : 'M'
      return cmd + p.x + ',' + p.y
    })
    .join(' ')
}
