import test from 'node:test'
import assert from 'node:assert/strict'
import { readPlan, sample, allShapes } from '../src/model.ts'
import { coverage } from '../src/geometry.ts'
import { estimate, defaults, schedule, withoutManifold } from '../src/piping.ts'

const [living, kitchen] = sample.rooms
const m1 = { id: 'm1', name: 'West', x: 120, y: 108, ports: 6, vertical: false }
const m2 = { id: 'm2', name: 'East', x: 318, y: 60, ports: 6, vertical: true }
const a = { ...living, id: 'a', kind: 'group', openings: [] }
const b = { ...kitchen, id: 'b', kind: 'group', openings: [] }
// Remote fallback and remote pinned assignments require the rule to be off.
const setup = { ...sample, requireContact: false, zones: [a, b], manifolds: [m1, m2] }
const run = (p) => schedule(p, coverage(allShapes(p)).usable)
test('floor area, spacing, paired travel and allowances determine port demand', () => {
  const result = estimate(360 * 144, defaults, 240)
  assert.equal(result.count, 2)
  assert.equal(result.total / 12, 560)
  assert.equal(estimate(360 * 144, { ...defaults, allowance: 120 }, 240).count, 2)
  assert.equal(estimate(360 * 144, { ...defaults, allowance: 121 }, 240).count, 3)
  assert.equal(estimate(360 * 144, defaults, 1800).total, null)
  assert.equal(estimate(0, defaults, 1800).count, 0)
  assert.equal(estimate(360 * 144, { ...defaults, spacing: 6 }, 0).count, 3)
})
test('automatic groups use the closest feasible manifold and move when capacity or position changes', () => {
  assert.deepEqual(
    run(setup).groups.map((g) => g.manifold.id),
    ['m1', 'm2'],
  )
  const fallback = run({ ...setup, manifolds: [{ ...m1, ports: 1 }, m2] })
  assert.equal(fallback.groups[0].manifold.id, 'm2')
  assert.equal(run({ ...setup, manifolds: [{ ...m1, x: -1000 }, m2] }).groups[0].manifold.id, 'm2')
  const insufficient = run({ ...setup, manifolds: [{ ...m1, ports: 1 }] })
  assert.equal(insufficient.groups[0].manifold, undefined)
  assert.match(insufficient.groups[0].warning, /enough free ports/)
  assert.equal(insufficient.groups[1].ports[0], 1)
})
test('manual choices and pinned ports precede automatic reservations', () => {
  const fixed = { ...b, assignment: { target: 'm1', pins: [1] } }
  const result = run({ ...setup, zones: [a, fixed] })
  assert.deepEqual(
    result.groups.map((g) => g.ports),
    [[2, 3], [1]],
  )
  const constrained = run({
    ...setup,
    zones: [{ ...a, assignment: { target: 'm1', pins: [1, 3] } }, fixed],
  })
  assert.match(constrained.groups[1].warning, /unavailable/)
  assert.deepEqual(constrained.groups[1].ports, [0])
  assert.equal(constrained.banks.get('m1')[0].group.id, 'a')
  const reduced = run({
    ...setup,
    manifolds: [{ ...m1, ports: 1 }],
    zones: [{ ...a, assignment: { target: 'm1', pins: [2] } }],
  })
  assert.match(reduced.groups[0].warning, /unavailable/)
  const tooSmall = run({
    ...setup,
    manifolds: [{ ...m1, ports: 1 }],
    zones: [{ ...a, assignment: { target: 'm1' } }],
  })
  assert.match(tooSmall.groups[0].warning, /Too few/)
})
test('group override uses net area and survives manual manifold deletion', () => {
  const ex = { ...a, id: 'island', kind: 'keepout', w: 120, h: 72 }
  const pex = { ...defaults, spacing: 12 }
  const p = { ...setup, zones: [{ ...a, assignment: { target: 'm1', pex, pins: [3] } }, b, ex] }
  const first = run(p).groups[0]
  assert.equal(first.floor, 3600)
  // 300 ft on the floor leaves no room for the manifold leads on one port.
  assert.deepEqual(first.ports, [3, 1])
  assert.ok(first.leads > 0)
  assert.equal(first.total, first.floor + 2 * first.leads)
  const removed = withoutManifold(p, 'm1')
  assert.equal(removed.zones[0].assignment.pex, pex)
  assert.equal(removed.zones[0].assignment.target, null)
  assert.equal(run(removed).groups[0].manifold, undefined)
  assert.equal(run(removed).groups[1].manifold.id, 'm2')
})
test('saved piping plans reject invalid dimensions, pins and references', () => {
  const p = { ...setup, pex: defaults, zones: [{ ...a, assignment: { target: 'm1', pins: [1, 2] } }] }
  assert.deepEqual(readPlan(JSON.parse(JSON.stringify(p))), p)
  assert.deepEqual(readPlan(sample), sample)
  for (const change of [
    { pex: { ...defaults, spacing: 0 } },
    { manifolds: [m1, m1] },
    { manifolds: [{ ...m1, ports: 0 }] },
    { zones: [{ ...a, assignment: { target: 'm3' } }] },
    { zones: [{ ...b, assignment: { target: 'm1', pins: [-1] } }] },
  ])
    assert.throws(() => readPlan({ ...p, ...change }))
})
