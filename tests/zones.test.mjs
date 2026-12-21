import test from 'node:test'
import assert from 'node:assert/strict'
import { sample, readPlan, valid, allShapes, resize } from '../src/model.ts'
import {
  coverage,
  footprint,
  perimeter,
  reshape,
  vertices,
  inside,
  labelPoint,
} from '../src/geometry.ts'

const rect = { x: 0, y: 0, w: 120, h: 120, openings: [], name: 'Study', id: 'room' }
const shape = (pairs) =>
  reshape(
    rect,
    pairs.map(([x, y]) => ({ x, y })),
  )
const l = shape([
  [0, 0],
  [120, 0],
  [120, 48],
  [48, 48],
  [48, 120],
  [0, 120],
])
const group = { ...rect, id: 'g', kind: 'group' }
const keep = { ...rect, kind: 'keepout', x: 24, y: 24, w: 24, h: 24, id: 'k' }
test('L-shaped room area, perimeter, label and bounding box scaling', () => {
  assert.equal(footprint(l), 9216)
  assert.equal(perimeter(l), 480)
  const label = labelPoint(l, [])
  assert.ok(label.x < 48 || label.y < 48)
  const [next] = resize([l], l, 'e', 120, 0)
  assert.equal(footprint(next), 18432)
  assert.deepEqual(vertices(next)[3], { x: 96, y: 48 })
})
test('walls can touch and rooms can occupy the unused corner of an L', () => {
  const corner = { ...rect, id: 'other', x: 48, y: 48, w: 72, h: 72 }
  assert.ok(valid([l, corner]))
  assert.ok(!valid([l, { ...corner, x: 47 }]))
  assert.ok(valid([l, corner, group]))
  assert.ok(!inside(group, [l]))
  assert.ok(!valid([l, group]))
  assert.ok(
    !valid([
      l,
      shape([
        [0, 0],
        [120, 120],
        [80, 0],
        [0, 120],
      ]),
    ]),
  )
})
test('groups may cross rooms and share a boundary but cannot overlap', () => {
  const a = { ...group, w: 60 },
    b = { ...group, x: 60, w: 60, id: 'b' }
  assert.ok(valid([rect, a, b]))
  assert.ok(!valid([rect, a, { ...b, x: 59 }]))
  assert.ok(!valid([rect, a, { ...keep, x: -1 }]))
  const plan = [rect, a, b, { ...keep, x: 48 }]
  const out = coverage(plan)
  assert.equal(out.assigned, 13824)
  assert.equal(out.usable.get('g'), 6912)
  assert.equal(out.remaining, 0)
})
test('overlapping keep-outs count once and round clearances clip at the floor edge', () => {
  const zones = [rect, group, keep, { ...keep, x: 36, id: 'k2' }]
  assert.ok(valid(zones))
  assert.equal(coverage(zones).available, 14400 - 36 * 24)
  assert.equal(coverage(zones).assigned, 14400 - 36 * 24)
  const buffered = { ...keep, x: 0, y: 0, clearance: 6 }
  assert.ok(
    Math.abs(coverage([rect, buffered]).available - (14400 - 24 * 24 - 2 * 24 * 6 - 9 * Math.PI)) < 1,
  )
})
test('old and new project formats round trip, including zones and vertices', () => {
  const plan = {
    name: 'Renovation',
    rooms: [l],
    zones: [{ ...l, kind: 'group', id: 'g', color: 2 }, keep],
  }
  for (const p of [sample, plan]) assert.deepEqual(readPlan(JSON.parse(JSON.stringify(p))), p)
  assert.equal(allShapes(plan).length, 3)
  for (const bad of [
    { ...keep, clearance: -1 },
    { ...keep, x: 99 },
    { ...group, color: 7 },
    { ...keep, points: [{}] },
    { ...keep, id: 'room' },
  ])
    assert.throws(() => readPlan({ ...plan, zones: [bad] }))
})
