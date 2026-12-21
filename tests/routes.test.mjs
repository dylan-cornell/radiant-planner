import test from 'node:test'
import assert from 'node:assert/strict'
import { sample, allShapes, readPlan } from '../src/model.ts'
import { coverage, reshape } from '../src/geometry.ts'
import { schedule, defaults } from '../src/piping.ts'
import { suggestGroups } from '../src/grouping.ts'
import { pathLength } from '../src/connections.ts'
import { generateRoutes } from '../src/routes.ts'

const group = { ...sample.rooms[0], kind: 'group', id: 'g', openings: [] }
const m = { name: 'West', id: 'm', x: 0, y: 0, ports: 6, vertical: false }
const plan = { ...sample, zones: [group], manifolds: [m] }
function run(p, pattern = 'spiral') {
  const result = schedule(p, coverage(allShapes(p)).usable)
  return generateRoutes(result, p.zones, pattern)
}

test('spiral and serpentine layouts are distinct, repeatable and round-trip through plan files', () => {
  const { proposed } = suggestGroups(sample, { split: false, replace: false })
  const p = { ...proposed, routing: 'spiral' }
  const initial = run(p)
  const loaded = readPlan(JSON.parse(JSON.stringify(p)))
  assert.deepEqual(run(loaded, loaded.routing), initial)
  assert.deepEqual(
    initial.map((r) => r.loops.length),
    [2, 1, 1],
  )
  assert.throws(() => readPlan({ ...p, routing: 'invalid' }))
  const snake = run(p, 'serpentine')
  for (const [i, r] of initial.entries()) {
    for (const [j, l] of r.loops.entries()) {
      assert.notEqual(l.d, snake[i].loops[j].d)
      assert.ok(l.d.includes(' A'))
      assert.equal(Math.hypot(l.start.x - l.end.x, l.start.y - l.end.y), defaults.spacing)
      assert.equal(l.travel, 0)
      assert.equal(l.total, l.floor)
      assert.ok(l.floor > 0 && !l.over)
    }
  }
})

test('a two-pass turnaround includes one semicircle and the two straight lengths', () => {
  const g = { ...group, w: 120, h: 18 }
  for (const pattern of ['spiral', 'serpentine']) {
    const [route] = run({ ...sample, zones: [g] }, pattern)
    const [l] = route.loops
    assert.deepEqual(l.start, { x: 4.5, y: 4.5 })
    assert.deepEqual(l.end, { x: 4.5, y: 13.5 })
    assert.ok(Math.abs(l.floor - (2 * (120 - 9 - 4.5) + Math.PI * 4.5)) < 1e-6)
  }
})

test('endpoint travel, per-end slack, multiple manifolds and pinned ports use the assigned group', () => {
  const second = { ...m, id: 'm2', x: 240, y: 216 }
  const pex = { ...defaults, spacing: 8, allowance: 15, limit: 4200 }
  const [r] = run({
    ...plan,
    manifolds: [m, second],
    zones: [{ ...group, assignment: { target: 'm2', pins: [4, 1], pex } }],
  })
  assert.deepEqual(r.issues, [])
  assert.deepEqual(
    r.loops.map((l) => l.port),
    [4, 1],
  )
  for (const l of r.loops) {
    const d = (p) => Math.hypot(p.x - second.x, p.y - second.y)
    const [supply, back] = l.leads
    assert.deepEqual(supply[0], { x: second.x, y: second.y })
    assert.deepEqual(supply.at(-1), l.start)
    assert.deepEqual(back[0], l.end)
    assert.deepEqual(back.at(-1), supply[0])
    assert.ok(l.travel >= d(l.start) + d(l.end))
    assert.ok(Math.abs(l.total - l.floor - pathLength(supply) - pathLength(back) - 30) < 1e-6)
    assert.ok(l.start.y > 200)
  }
})

test('an unrouteable width or exhausted length budget cannot silently produce a route', () => {
  const [narrow] = run({ ...plan, zones: [{ ...group, h: 10 }] })
  assert.equal(narrow.loops.length, 0)
  assert.match(narrow.issues.join(' '), /No passes/)
  const [impossible] = run({ ...plan, pex: { ...defaults, allowance: 60, limit: 96 } })
  assert.equal(impossible.loops.length, 0)
  assert.match(impossible.issues.join(' '), /limit/)
  const [big] = run({ ...plan, pex: { ...defaults, limit: 12 } })
  assert.equal(big.loops.length, 0)
  assert.match(big.issues.join(' '), /48 loops/)
})

test('a full-height keep-out leaves separate runs with clearance and does not invent ports', () => {
  const wall = { ...group, kind: 'keepout', id: 'wall', x: 96, w: 48, clearance: 6 }
  const [r] = run({
    ...plan,
    requireContact: false,
    zones: [group, wall],
    pex: { ...defaults, limit: 8000 },
  })
  assert.equal(r.pattern, 'serpentine')
  assert.equal(r.row.count, 1)
  assert.equal(r.loops.length, 2)
  assert.equal(r.loops[1].port, undefined)
  assert.match(r.issues.join(' '), /port estimate/)
  for (const [i, l] of r.loops.entries()) {
    const xs = [...l.d.matchAll(/([-\d.]+),[-\d.]+/g)].map((m) => Number(m[1]))
    assert.ok(xs.length > 10)
    assert.ok(xs.every((x) => (i ? x >= 154.5 : x <= 85.5)))
  }
})

test('an island needs a third connected loop, and insufficient capacity exposes the over-limit floor run', () => {
  const island = { ...group, kind: 'keepout', id: 'island', x: 96, y: 80, w: 48, h: 56, clearance: 6 }
  const [connected] = run({ ...plan, zones: [group, island] })
  assert.equal(connected.loops.length, 3)
  assert.ok(connected.loops.every((l) => !l.over && l.leads.length === 2 && l.port))
  const [r] = run({ ...plan, manifolds: [{ ...m, ports: 2 }], zones: [group, island] })
  assert.match(r.issues.join(' '), /free ports/)
  assert.ok(r.loops.some((l) => l.over))
  assert.ok(r.loops.every((l) => l.over === l.total > r.row.pex.limit))
  assert.match(r.issues.join(' '), /limit exceeded/)
})

test('concave outlines use clipped passes and fully blocked groups are flagged', () => {
  const g = reshape(group, [
    { x: 0, y: 0 },
    { x: 200, y: 0 },
    { x: 200, y: 72 },
    { x: 90, y: 72 },
    { x: 90, y: 150 },
    { x: 0, y: 150 },
  ])
  const [r] = run({ ...plan, zones: [g] })
  assert.equal(r.pattern, 'serpentine')
  assert.ok(r.loops.length)
  for (const l of r.loops) {
    for (const [, x, y] of l.d.matchAll(/([-\d.]+),([-\d.]+)/g)) assert.ok(+x < 90 || +y < 72)
  }
  const [empty] = run({ ...plan, zones: [g, { ...group, kind: 'keepout', id: 'empty' }] })
  assert.equal(empty.loops.length, 0)
  assert.match(empty.issues.join(' '), /No usable area/)
})
