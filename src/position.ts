import { clearPoint, inside } from './geometry.ts'
import { bounds, type Plan, type Room, type Units } from './model.ts'

type Frame = Pick<Room, 'x' | 'y' | 'w' | 'h'>
export type Axis = 'x' | 'y'
export type Anchor = { x: boolean; y: boolean; center: boolean }

// Positions use small units, unlike overall room dimensions. Keep inches at
// full precision internally even when the readout rounds a converted value.
export function offsetValue(inches: number, units: Units) {
  return String(+(inches * (units === 'm' ? 25.4 : 1)).toFixed(4))
}

export function parseOffset(text: string, units: Units) {
  const value = text.trim().toLowerCase().replace(/[′’]/g, "'").replace(/[″”]/g, '"').replace(',', '.')
  if (units === 'm') {
    const match = value.match(/^(\d+(?:\.\d*)?|\.\d+)\s*(mm|cm|m)?$/)
    return match
      ? (Number(match[1]) * (match[2] === 'm' ? 1000 : match[2] === 'cm' ? 10 : 1)) / 25.4
      : NaN
  }
  const feet = value.match(/^(\d+(?:\.\d*)?|\.\d+)\s*(?:ft|')\s*(.*)$/)
  const base = feet ? Number(feet[1]) * 12 : 0
  if (feet && !feet[2]) return base
  const rest = (feet ? feet[2].replace(/^-\s*/, '') : value).replace(/\s*(?:in|")$/, '')
  if (/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(rest)) return base + Number(rest)
  const fraction = rest.match(/^(?:(\d+)(?:\s+|-))?(\d+)\s*\/\s*(\d+)$/)
  if (!fraction || Number(fraction[3]) === 0) return NaN
  return base + Number(fraction[1] ?? 0) + Number(fraction[2]) / Number(fraction[3])
}

// false means left/top, true means right/bottom. The clearance envelope is
// deliberately excluded. For polygons these are the outline's extrema.
export function offset(frame: Frame, zone: Room, axis: Axis, anchor: Anchor) {
  const side = axis === 'x' ? 'w' : 'h'
  const start = zone[axis] - frame[axis]
  const gap = anchor[axis] ? frame[side] - zone[side] - start : start
  return gap + (anchor.center ? zone[side] / 2 : 0)
}
export function place(frame: Frame, zone: Room, axis: Axis, anchor: Anchor, value: number) {
  const side = axis === 'x' ? 'w' : 'h'
  const gap = value - (anchor.center ? zone[side] / 2 : 0)
  const start = anchor[axis] ? frame[side] - zone[side] - gap : gap
  return { ...zone, [axis]: frame[axis] + start }
}

export function changeReference(zone: Room, from: Frame, to: Room | undefined, anchor: Anchor) {
  if (!to || inside(zone, [to])) return zone
  // Transferring to a different room keeps both selected offsets.
  const x = offset(from, zone, 'x', anchor)
  const y = offset(from, zone, 'y', anchor)
  return place(to, place(to, zone, 'x', anchor, x), 'y', anchor, y)
}
export function checkPlacement(plan: Plan, zone: Room, room: Room | undefined) {
  const floors = room ? [room] : plan.rooms
  const frame = room ?? bounds(floors)
  if (
    !Number.isFinite(zone.x) ||
    !Number.isFinite(zone.y) ||
    Math.abs(zone.x) >= 1e6 ||
    Math.abs(zone.y) >= 1e6 ||
    zone.x < frame.x - 1e-6 ||
    zone.y < frame.y - 1e-6 ||
    zone.x + zone.w > frame.x + frame.w + 1e-6 ||
    zone.y + zone.h > frame.y + frame.h + 1e-6 ||
    !inside(zone, floors)
  ) {
    return room && plan.rooms.length > 1
      ? 'Keep the whole shape inside this room, or select Entire floor to cross a shared wall.'
      : 'Keep the whole shape inside the floor outline.'
  }
  return ''
}
export function equipmentConflict(plan: Plan, zone: Room) {
  return (
    (plan.manifolds ?? []).some((m) => !clearPoint(m, [zone])) ||
    (!!plan.boiler && !clearPoint(plan.boiler, [zone]))
  )
}
