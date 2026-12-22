import { validHeat, type HeatSettings } from './heatSettings.ts'
import { validSetbacks, type Setbacks, type Override } from './setbacks.ts'
import { validBoiler, type Boiler } from './boiler.ts'
import { validLog } from './installation.ts'
import type { Installation } from './installation.ts'
import { validLock } from './manual.ts'
import type { RouteLock } from './manual.ts'
import { validPiping } from './piping.ts'
import type { Manifold, Pex, Assignment } from './piping.ts'
import { intersects, inside, simple, palette } from './geometry.ts'
// All coordinates are in inches. Conversion only happens at the display boundary.
export type Point = { x: number; y: number }
export type Side = 'n' | 's' | 'e' | 'w'
export type Opening = { kind: 'door' | 'window'; side: Side; fraction: number; width: number }
export type Room = Point & {
  name: string
  id: string
  w: number
  h: number
  openings: Opening[]
  points?: Point[]
  kind?: 'group' | 'keepout'
  color?: number
  wallOverrides?: Override[]
  clearance?: number
  assignment?: Assignment
  lock?: RouteLock
}
export type Pattern = 'spiral' | 'serpentine'
export type Optimization = {
  goal: 'balance' | 'coverage' | 'feeds'
  tolerance: number
  partialRows?: boolean
}
export type Plan = {
  heat?: HeatSettings
  wallSetbacks?: Setbacks
  boiler?: Boiler
  installation?: Installation
  optimization?: Optimization
  requireContact?: boolean
  colorLoops?: boolean
  routing?: Pattern
  name: string
  rooms: Room[]
  zones?: Room[]
  manifolds?: Manifold[]
  pex?: Pex
}
export type Units = 'ft' | 'm'
export const blank: Plan = { name: 'Untitled plan', rooms: [] }
export const sample: Plan = {
  name: 'Main floor',
  rooms: [
    {
      name: 'Living Room',
      id: 'living',
      x: 0,
      y: 0,
      w: 240,
      h: 216,
      openings: [
        { side: 'n', kind: 'window', fraction: 0.5, width: 78 },
        { side: 'w', kind: 'window', fraction: 0.48, width: 68 },
        { side: 's', kind: 'door', fraction: 0.24, width: 36 },
        { side: 's', kind: 'window', fraction: 0.73, width: 54 },
      ],
    },
    {
      name: 'Kitchen',
      id: 'kitchen',
      x: 240,
      y: 0,
      w: 156,
      h: 120,
      openings: [
        { side: 'n', kind: 'window', fraction: 0.5, width: 60 },
        { side: 'w', kind: 'door', fraction: 0.68, width: 36 },
      ],
    },
    {
      name: 'Office',
      id: 'office',
      x: 240,
      y: 120,
      w: 156,
      h: 120,
      openings: [
        { side: 'e', kind: 'window', fraction: 0.46, width: 54 },
        { side: 'w', kind: 'door', fraction: 0.28, width: 36 },
      ],
    },
  ],
}
export const right = (r: Room) => r.x + r.w
export const bottom = (r: Room) => r.y + r.h
const overlap = (a: number, b: number, c: number, d: number) => Math.min(b, d) - Math.max(a, c) > 1e-6
export function conflict(rooms: Room[]) {
  return rooms.some((a, i) =>
    rooms
      .slice(i + 1)
      .some(
        (b) =>
          a.kind === b.kind &&
          a.kind !== 'keepout' &&
          overlap(a.x, right(a), b.x, right(b)) &&
          overlap(a.y, bottom(a), b.y, bottom(b)) &&
          intersects(a, b),
      ),
  )
}
export const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
export const minSize = 12
export function bounds(rooms: Room[]) {
  const x = Math.min(...rooms.map((r) => r.x)),
    y = Math.min(...rooms.map((r) => r.y))
  return { x, y, w: Math.max(...rooms.map(right)) - x, h: Math.max(...rooms.map(bottom)) - y }
}
export function area(n: number, u: Units) {
  return +(n * (u === 'ft' ? 1 / 144 : 0.0254 ** 2)).toFixed(u === 'ft' ? 2 : 3) + ' ' + u + '²'
}
export function length(n: number, u: Units) {
  if (u === 'm') return +(n * 0.0254).toFixed(3) + ' m'
  const inches = Math.round(n * 100) / 100
  return Math.floor(inches / 12) + '′ ' + +(inches % 12).toFixed(2) + '″'
}
export function parseLength(text: string, u: Units) {
  const value = text.trim().replace(/[′’]/g, "'").replace(/[″”]/g, '"').replace(/,/g, '.')
  if (u === 'm') return /^\d*\.?\d+\s*m?$/.test(value) ? parseFloat(value) / 0.0254 : NaN
  const m = value.match(/^(?:(\d+)\s*'\s*)?(?:(\d*\.?\d+)\s*(")?)?$/)
  if (!m || (!m[1] && !m[2])) return NaN
  return Number(m[1] || 0) * 12 + Number(m[2] || 0) * (m[1] || m[3] ? 1 : 12)
}
// Moving a shared wall changes the adjoining rooms while keeping their far walls fixed.
export function resize(
  rooms: Room[],
  r: Room,
  handle: string,
  dx: number,
  dy: number,
  linked = true,
): Room[] {
  return rooms.map((b) => {
    let { x, y } = b,
      endX = right(b),
      endY = bottom(b)
    if (b.id === r.id) {
      if (handle.includes('w')) x += dx
      if (handle.includes('e')) endX += dx
      if (handle.includes('n')) y += dy
      if (handle.includes('s')) endY += dy
    } else if (linked && b.kind === r.kind && !b.points && !r.points && r.kind !== 'keepout') {
      if (overlap(b.y, endY, r.y, bottom(r))) {
        if (handle.includes('w') && near(endX, r.x)) endX += dx
        if (handle.includes('e') && near(x, right(r))) x += dx
      }
      if (overlap(b.x, right(b), r.x, right(r))) {
        if (handle.includes('n') && near(endY, r.y)) endY += dy
        if (handle.includes('s') && near(y, bottom(r))) y += dy
      }
    }
    return { ...b, x, y, w: endX - x, h: endY - y }
  })
}
export function problem(shapes: Room[]) {
  if (shapes.length > 250) return 'This plan has reached the 250 shape limit.'
  const floors = shapes.filter((r) => !r.kind)
  for (const r of shapes) {
    const min = r.kind ? 1 : minSize
    if (
      !(
        r.w >= min &&
        r.h >= min &&
        r.w <= 12000 &&
        r.h <= 12000 &&
        Math.abs(r.x) < 1e6 &&
        Math.abs(r.y) < 1e6
      )
    )
      return r.kind
        ? 'Zone dimensions must be between 1 inch and 1,000 ft.'
        : 'Room dimensions must be between 1 and 1,000 ft.'
    if (!simple(r)) return 'Use 3–128 corners and avoid crossing or retracing edges.'
  }
  if (conflict(floors)) return 'Rooms cannot overlap.'
  if (conflict(shapes.filter((r) => r.kind === 'group'))) return 'Heating groups cannot overlap.'
  if (shapes.some((r) => r.kind && !inside(r, floors)))
    return 'Keep groups and keep-outs inside the floor. Adjust the zones or walls first.'
  return ''
}
export function valid(rooms: Room[]) {
  return !problem(rooms)
}
export function allShapes(p: Plan) {
  return [...p.rooms, ...(p.zones ?? [])]
}
export function readPlan(data: unknown): Plan {
  const p = data as Plan
  if (
    !p ||
    typeof p.name !== 'string' ||
    (p.heat !== undefined && !validHeat(p.heat)) ||
    (p.colorLoops !== undefined && typeof p.colorLoops !== 'boolean') ||
    (p.requireContact !== undefined && typeof p.requireContact !== 'boolean') ||
    (p.routing !== undefined && p.routing !== 'spiral' && p.routing !== 'serpentine') ||
    (p.boiler !== undefined && !validBoiler(p.boiler)) ||
    (p.installation !== undefined && !validLog(p.installation)) ||
    (p.optimization !== undefined &&
      (!p.optimization ||
        !['balance', 'coverage', 'feeds'].includes(p.optimization.goal) ||
        (p.optimization.partialRows !== undefined && typeof p.optimization.partialRows !== 'boolean') ||
        !Number.isFinite(p.optimization.tolerance) ||
        p.optimization.tolerance < 0 ||
        p.optimization.tolerance > 100)) ||
    !Array.isArray(p.rooms) ||
    !(p.zones === undefined || Array.isArray(p.zones)) ||
    p.rooms.some((r) => !r || r.kind !== undefined) ||
    !validSetbacks(p) ||
    p.zones?.some((r) => !r || r.wallOverrides !== undefined || !['group', 'keepout'].includes(r.kind!))
  )
    throw Error('Invalid plan')
  const shapes = allShapes(p)
  if (
    shapes.length > 250 ||
    !shapes.every((r) => {
      if (r.points !== undefined) {
        if (
          !Array.isArray(r.points) ||
          r.points.length > 128 ||
          !r.points.every((p) => p && [p.x, p.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1))
        )
          return false
        for (const axis of ['x', 'y'] as const)
          if (!r.points.some((p) => p[axis] === 0) || !r.points.some((p) => p[axis] === 1)) return false
      }
      if (
        r.clearance !== undefined &&
        (r.kind !== 'keepout' || !Number.isFinite(r.clearance) || r.clearance < 0 || r.clearance > 1200)
      )
        return false
      if (r.color !== undefined && (!Number.isInteger(r.color) || !palette[r.color])) return false
      return (
        typeof r.name === 'string' &&
        typeof r.id === 'string' &&
        !!r.id &&
        [r.x, r.y, r.h, r.w].every(Number.isFinite) &&
        Array.isArray(r.openings) &&
        r.openings.length <= 100 &&
        r.openings.every(
          (o) =>
            o &&
            ['door', 'window'].includes(o.kind) &&
            ['n', 's', 'w', 'e'].includes(o.side) &&
            Number.isFinite(o.width) &&
            o.width > 0 &&
            Number.isFinite(o.fraction) &&
            o.fraction >= 0 &&
            o.fraction <= 1,
        )
      )
    }) ||
    new Set(shapes.map((r) => r.id)).size !== shapes.length ||
    shapes.some((r) => r.lock !== undefined && (r.kind !== 'group' || !validLock(r.lock))) ||
    !validPiping(p, shapes) ||
    !valid(shapes)
  )
    throw Error('Invalid floor plan')
  return p
}
