import test from 'node:test'
import assert from 'node:assert/strict'
import { resize, valid, sample, area, length, parseLength, readPlan } from '../src/model.ts'
const { rooms } = sample
test('shared wall moves both neighbors without changing total area', () => {
  const next = resize(rooms, rooms[0], 'e', 12, 0)
  assert.ok(valid(next))
  assert.deepEqual(
    next.map((r) => r.w),
    [252, 144, 144],
  )
  assert.deepEqual(
    next.map((r) => r.x),
    [0, 252, 252],
  )
  assert.equal(
    area(
      rooms.reduce((a, r) => a + r.w * r.h, 0),
      'ft',
    ),
    '620 ft²',
  )
})
test('corners, minimum sizes, overlaps and single-room resizing', () => {
  assert.ok(valid(resize(rooms, rooms[0], 'nw', -10, -10)))
  assert.ok(!valid(resize(rooms, rooms[0], 'e', 150, 0)))
  assert.ok(!valid(resize(rooms, rooms[0], 'e', 10, 0, false)))
  assert.ok(valid(resize(rooms, rooms[0], 'e', -10, 0, false)))
})
test('units and typed measurements', () => {
  assert.equal(parseLength('12′ 6.5″', 'ft'), 150.5)
  assert.equal(parseLength('12.5', 'ft'), 150)
  assert.equal(parseLength('18"', 'ft'), 18)
  assert.equal(length(23.999, 'ft'), '2′ 0″')
  assert.equal(parseLength('2.54 m', 'm'), 100)
  assert.ok(Number.isNaN(parseLength('-3', 'ft')))
})
test('file validation', () => {
  assert.deepEqual(readPlan(JSON.parse(JSON.stringify(sample))), sample)
  for (const data of [
    {},
    { name: 'bad', rooms: [rooms[0], rooms[0]] },
    { name: 'bad', rooms: [{ ...rooms[0], w: '10' }] },
  ])
    assert.throws(() => readPlan(data))
})
