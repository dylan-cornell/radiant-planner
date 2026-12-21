import test from 'node:test'
import assert from 'node:assert/strict'
import { sample, readPlan, allShapes, valid, resize } from '../src/model.ts'
import { footprint, reshape } from '../src/geometry.ts'
import { defaults } from '../src/piping.ts'
import { suggestGroups } from '../src/grouping.ts'

const options = { replace: false, split: false }
const single = { ...sample, rooms: [sample.rooms[0]] }
const center = {
  ...single.rooms[0],
  id: 'manual',
  name: 'Custom',
  openings: [],
  x: 54,
  y: 72,
  w: 72,
  h: 36,
  kind: 'group',
  assignment: { target: null, pex: defaults },
}
test('default groups are ordinary editable room outlines, with no duplicated groups on rerun', () => {
  const before = JSON.stringify(sample)
  const { proposed, added, stats } = suggestGroups(sample, options)
  assert.equal(added.length, 3)
  assert.equal(stats.remaining, 0)
  assert.ok(added.every((g) => !g.points && !g.openings.length))
  assert.deepEqual(readPlan(JSON.parse(JSON.stringify(proposed))), proposed)
  assert.equal(JSON.stringify(sample), before)
  assert.equal(suggestGroups(proposed, options).added.length, 0)
})
test('fill around an enclosed group and preserve its assignments, or opt into replacement', () => {
  const plan = { ...single, zones: [center] }
  const result = suggestGroups(plan, options)
  assert.equal(result.stats.remaining, 0)
  assert.ok(result.added.length >= 2)
  assert.ok(valid(allShapes(result.proposed)))
  assert.deepEqual(result.proposed.zones[0], center)
  const replace = suggestGroups(plan, { ...options, replace: true })
  assert.equal(replace.added.length, 1)
  assert.equal(replace.proposed.zones.length, 1)
  assert.equal(replace.added[0].assignment, undefined)
})
test('skip blocked rooms, preserve keep-outs, and deduct overlapping clearances once', () => {
  const blocked = { ...sample.rooms[0], kind: 'keepout', id: 'island', openings: [] }
  const result = suggestGroups(
    { ...sample, zones: [blocked, { ...blocked, id: 'other', clearance: 6 }] },
    options,
  )
  assert.equal(result.added.length, 2)
  assert.equal(result.stats.remaining, 0)
  assert.ok(result.stats.available < 260 * 144)
  assert.ok(result.proposed.zones.includes(blocked))
})
test('splitting uses PEX settings, excludes blocked area and allows shared-wall changes', () => {
  const split = { ...options, split: true }
  const { proposed, added } = suggestGroups(single, split)
  assert.deepEqual(
    added.map((g) => g.w),
    [120, 120],
  )
  const next = resize(allShapes(proposed), added[0], 'e', 12, 0)
  assert.ok(valid(next))
  assert.deepEqual(
    next.map((r) => r.w),
    [240, 132, 108],
  )
  const closer = suggestGroups({ ...single, pex: { ...defaults, spacing: 6 } }, split)
  assert.equal(closer.added.length, 3)
  const far = suggestGroups(
    {
      ...single,
      requireContact: false,
      manifolds: [{ x: 480, y: 108, id: 'a', name: 'Remote', ports: 6, vertical: false }],
    },
    split,
  )
  assert.ok(far.added.length > added.length)
  const blocked = { ...center, kind: 'keepout', assignment: undefined, x: 0, w: 48, h: 216, y: 0 }
  const balanced = suggestGroups({ ...single, zones: [blocked] }, split)
  assert.equal(balanced.added[0].w, 144)
  assert.equal(balanced.stats.remaining, 0)
  assert.deepEqual(
    balanced.circuits.groups.map((g) => g.floor),
    [2304, 2304],
  )
})
test('concave room and a group spanning a shared wall retain exact coverage', () => {
  const floor = reshape(sample.rooms[0], [
    { x: 0, y: 0 },
    { x: 240, y: 0 },
    { x: 240, y: 96 },
    { x: 180, y: 96 },
    { x: 180, y: 216 },
    { x: 0, y: 216 },
  ])
  const split = suggestGroups({ ...single, rooms: [floor] }, { ...options, split: true })
  assert.equal(split.stats.assigned, footprint(floor))
  const spanning = { ...center, x: 180, y: 0, w: 96, h: 48 }
  const filled = suggestGroups({ ...sample, zones: [spanning] }, options)
  assert.equal(filled.stats.remaining, 0)
  assert.ok(valid(allShapes(filled.proposed)))
})
