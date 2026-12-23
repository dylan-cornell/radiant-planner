import type { CircuitPlan, Manifold } from './piping.ts'
import type { Point } from './model.ts'
import type { RunPath } from './manual.ts'

// The two headers are stacked in plan view. Both leads terminate at the
// same projected port pair, numbered left to right or top to bottom.
export const defaultPitch = 2
export const validPitch = (v: number) => Number.isFinite(v) && v > 0 && v <= 48
// Watts IS-SS-Manifolds 2305, p. 2, dimension L in inches for M2–M12.
// The wall projection is estimated from the 2½″ lower axis plus ⅞″ radius.
const wattsLengths = [7.28, 9.25, 11.22, 13.19, 15.16, 17.13, 19.09, 21.06, 23.03, 25, 26.97]
const portSpan = (m: Manifold) => (m.ports - 1) * (m.portPitch ?? defaultPitch)
export function validBody(m: Manifold) {
  return (
    (m.bodyLength === undefined ||
      (Number.isFinite(m.bodyLength) && m.bodyLength > portSpan(m) && m.bodyLength <= 1e6)) &&
    (m.bodyDepth === undefined ||
      (Number.isFinite(m.bodyDepth) && m.bodyDepth > 0 && m.bodyDepth <= 1e6))
  )
}
export function manifoldSize(m: Manifold) {
  const span = portSpan(m)
  const listed = wattsLengths[m.ports - 2]
  const length = m.bodyLength ?? Math.max(listed ?? span + 5.31, span + 2)
  const depth = m.bodyDepth ?? 3.375
  const radius = Math.min((m.portPitch ?? defaultPitch) * 0.37, depth * 0.22, (length - span) * 0.4)
  return { length, depth, radius, listed: length === listed && m.bodyLength === undefined }
}
export function manifoldBounds(m: Manifold) {
  const { length, depth } = manifoldSize(m)
  const w = m.vertical ? depth : length,
    h = m.vertical ? length : depth
  return { x: m.x - w / 2, y: m.y - h / 2, w, h }
}
export function manifoldCorners(m: Manifold) {
  const { x, y, w, h } = manifoldBounds(m)
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ]
}
export const portOffset = (m: Manifold, port: number) =>
  (port - (m.ports + 1) / 2) * (m.portPitch ?? defaultPitch)
export function portPoint(m: Manifold, port: number): Point {
  const d = portOffset(m, port)
  return { x: m.x + (m.vertical ? 0 : d), y: m.y + (m.vertical ? d : 0) }
}

// Work in screen pixels so adjacent port numbers never share a drop target.
// The center and an assigned middle pair can coincide on an odd-sized bank.
export function portHit(m: Manifold, port: number, point: Point, scale: number, touch: boolean) {
  const target = portPoint(m, port)
  const pitch = (m.portPitch ?? defaultPitch) * scale
  const radius = Math.max(manifoldSize(m).radius * scale, pitch >= 22 ? (touch ? 20 : 14) : 6)
  const along = m.vertical ? 'y' : 'x'
  const dist = (p: Point) => Math.hypot(point.x - p.x, point.y - p.y) * scale
  const gap = dist(target)
  const center = dist(m)
  const separation = Math.abs(target[along] - m[along]) * scale
  if (
    gap <= radius &&
    Math.abs(point[along] - target[along]) * scale <= Math.max(5, pitch / 2) &&
    (separation < 10 || gap <= center)
  )
    return 'port'
  if (separation >= 10 && center <= Math.min(radius, pitch * 0.47)) return 'center'
}

// Dropping the nearest waypoint onto the port consumes that bend. Keep
// the rest of both paths intact, including their floor attachment points.
export function connectPort(
  run: RunPath,
  m: Manifold,
  port: number,
  toPort: boolean,
  dropBend = 0,
): RunPath {
  const p = toPort ? portPoint(m, port) : { x: m.x, y: m.y }
  const [supply, back] = run.leads
  const atTarget = (q: Point) => Math.hypot(q.x - p.x, q.y - p.y) <= 1e-6
  const trimSupply = supply.length > 2 && (dropBend === 1 || atTarget(supply[1]))
  const trimReturn = back.length > 2 && (dropBend === 2 || atTarget(back.at(-2)!))
  return {
    ...run,
    toPort: toPort || undefined,
    leads: [
      [p, ...supply.slice(trimSupply ? 2 : 1)],
      [...back.slice(0, trimReturn ? -2 : -1), p],
    ],
  }
}

// Only reassign by position when the port numbers are individually legible.
// Compact markers retain the existing single highlighted target.
export function numberedPort(m: Manifold, point: Point, scale: number, touch: boolean) {
  const pitch = m.portPitch ?? defaultPitch
  if (pitch * scale < 22) return
  const axis = m.vertical ? 'y' : 'x'
  const n = Math.round((point[axis] - m[axis]) / pitch + (m.ports + 1) / 2)
  if (n < 1 || n > m.ports) return
  const target = portPoint(m, n)
  if (
    Math.hypot(point.x - target.x, point.y - target.y) * scale <=
    Math.max(manifoldSize(m).radius * scale, touch ? 20 : 14)
  )
    return n
}

// Internal run ordinals still key inventory, colors, and calculated flows.
// Only the visible identity follows the assigned port.
export function loopLabel(row: CircuitPlan, port: number | undefined, ordinal: number) {
  return port ? (row.bankRef ? row.bankRef + '-' : '') + port : 'U' + ordinal
}
