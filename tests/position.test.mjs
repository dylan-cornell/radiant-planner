import test from 'node:test'
import assert from 'node:assert/strict'
import { bounds, readPlan } from '../src/model.ts'
import {
  parseOffset,
  offsetValue,
  offset,
  place,
  checkPlacement,
  changeReference,
  equipmentConflict,
} from '../src/position.ts'

const left = { id: 'left', name: 'Left', x: -120, y: 24, w: 240, h: 180, openings: [] }
const right = { ...left, id: 'right', name: 'Right', x: 120, w: 300, h: 240 }
const zone = {
  ...left,
  id: 'ko',
  name: 'Cabinet',
  kind: 'keepout',
  x: -110,
  y: 42,
  w: 60,
  h: 48,
  clearance: 3,
}
const plan = { name: 'Shop', rooms: [left, right], zones: [zone] }
const start = { x: false, y: false, center: false }

test('imperial offsets use inches by default and accept feet, fractions and plan notation', () => {
  for (const value of ['30.5', '30 1/2', '30-1/2"', '2′ 6 1/2″', '2 ft 6.5 in', `2'-6 1/2"`])
    assert.equal(parseOffset(value, 'ft'), 30.5)
  assert.equal(parseOffset('5/8', 'ft'), 0.625)
  assert.equal(parseOffset('1.5 ft', 'ft'), 18)
  for (const value of ['', '-1', '1/0', '1 3/0', '2 6', '5 inches extra', '1e3', '0.5 m'])
    assert.ok(Number.isNaN(parseOffset(value, 'ft')), value)
})

test('metric offsets use millimeters and keep fractional inches through conversions', () => {
  for (const value of ['250', '250 mm', '25cm', '0.25 m', '0,25m'])
    assert.equal(parseOffset(value, 'm'), 250 / 25.4)
  for (const value of ['-1', '2 ft', '1/2', '3.4.5'])
    assert.ok(Number.isNaN(parseOffset(value, 'm')), value)
  assert.equal(offsetValue(7.625, 'm'), '193.675')
  assert.equal(offsetValue(250 / 25.4, 'm'), '250')
})

test('edge and center offsets measure from either side, excluding clearance', () => {
  const far = { x: true, y: true, center: false }
  assert.equal(offset(left, zone, 'x', start), 10)
  assert.equal(offset(left, zone, 'y', start), 18)
  assert.equal(offset(left, zone, 'x', far), 170)
  assert.equal(offset(left, zone, 'y', far), 114)
  assert.equal(offset(left, zone, 'x', { ...far, center: true }), 200)
  assert.equal(offset(left, zone, 'y', { ...start, center: true }), 42)
  const moved = place(left, place(left, zone, 'x', far, 7.625), 'y', far, 10)
  assert.deepEqual(moved, { ...zone, x: 52.375, y: 146 })
  assert.deepEqual(readPlan({ ...plan, zones: [moved] }).zones[0], moved)
})

test('moving a polygon on one axis preserves its shape, clearance and other coordinate', () => {
  const polygon = {
    ...zone,
    points: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
    ],
  }
  for (const axis of ['x', 'y'])
    for (const far of [false, true])
      for (const center of [false, true]) {
        const anchor = { ...start, [axis]: far, center }
        const distance = 1250 / 25.4
        const moved = place(left, polygon, axis, anchor, distance)
        assert.ok(Math.abs(offset(left, moved, axis, anchor) - distance) < 1e-10)
        assert.deepEqual({ ...moved, [axis]: polygon[axis] }, polygon)
      }
})

test('reference changes preserve position when possible or transfer both selected offsets', () => {
  const frame = bounds(plan.rooms)
  assert.deepEqual(changeReference(zone, left, undefined, start), zone)
  assert.deepEqual(changeReference(zone, frame, left, start), zone)
  assert.deepEqual(changeReference(zone, left, right, start), { ...zone, x: 130 })
  const far = { x: true, y: true, center: true }
  assert.deepEqual(changeReference(zone, left, right, far), { ...zone, x: 190, y: 102 })
})

test('a keep-out can touch an edge and cross shared walls only with Entire floor', () => {
  const spanning = { ...zone, x: 100 }
  assert.ok(checkPlacement(plan, spanning, left))
  assert.equal(checkPlacement(plan, spanning, undefined), '')
  assert.equal(checkPlacement(plan, { ...zone, x: left.x, y: left.y }, left), '')
  assert.ok(checkPlacement(plan, { ...zone, x: left.x - 0.125 }, undefined))
  assert.ok(checkPlacement(plan, { ...zone, x: NaN }, undefined))
  assert.ok(checkPlacement({ ...plan, rooms: [left, { ...right, x: 125 }] }, spanning, undefined))
})

test('concave rooms check the actual outline of the proposed keep-out', () => {
  const points = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 0.5 },
    { x: 0.5, y: 0.5 },
    { x: 0.5, y: 1 },
    { x: 0, y: 1 },
  ]
  const room = { ...left, points }
  const atCorner = { ...zone, x: -30, y: 90 }
  const floor = { ...plan, rooms: [room] }
  assert.ok(checkPlacement(floor, atCorner, room))
  assert.ok(checkPlacement(floor, atCorner, undefined))
  assert.equal(checkPlacement(floor, { ...atCorner, points }, room), '')
})

test('equipment warnings include extra keep-out clearance', () => {
  assert.equal(equipmentConflict({ ...plan, manifolds: [{ x: -48, y: 52 }] }, zone), true)
  assert.equal(equipmentConflict({ ...plan, boiler: { x: -60, y: 52 } }, zone), true)
  assert.equal(equipmentConflict({ ...plan, boiler: { x: -46, y: 52 } }, zone), false)
})
