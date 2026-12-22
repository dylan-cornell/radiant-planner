import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluate } from '../src/optimize.ts'
import { suggestGroups } from '../src/grouping.ts'
import { nearWall, wallProblem, wallRules, setbackSummary } from '../src/setbacks.ts'
import { readPlan, resize } from '../src/model.ts'
import { withLock, snapshot, review } from '../src/manual.ts'
import { reshape } from '../src/geometry.ts'
import { defaults } from '../src/piping.ts'

const a = { id: 'a', name: 'A', x: 0, y: 0, w: 180, h: 120, openings: [] },
  b = { ...a, x: 180, id: 'b', name: 'B' }
const g = { ...a, id: 'g', kind: 'group' },
  h = { ...b, id: 'h', kind: 'group' }
const m = { id: 'm1', x: 90, y: 6, name: 'M1', ports: 12, vertical: false },
  n = { ...m, x: 270, id: 'm2', name: 'M2' }
const plan = {
  name: 'rooms',
  rooms: [a, b],
  zones: [g, h],
  manifolds: [m, n],
  routing: 'serpentine',
  pex: { ...defaults, spacing: 6 },
  wallSetbacks: { interior: 12, exterior: 6, feeds: 3 },
}
const restore = (p) => readPlan(JSON.parse(JSON.stringify(p)))
const floor = (r) => r.loops.flatMap((l) => l.trace)
function verified(p) {
  const result = evaluate(p)
  assert.deepEqual(result.issues, [])
  assert.ok(result.count)
  for (const r of result.routes) {
    assert.ok(r.loops.length)
    assert.equal(review(p, result.routes, r, snapshot(r)).error, '')
    assert.ok(r.loops.every((l) => l.port && l.leads.length === 2 && !l.blocked && !l.over))
  }
  return result.routes
}

test('interior walls affect both rooms, overrides replace defaults and follow a moved wall', () => {
  for (const routing of ['serpentine', 'spiral']) {
    const [left, right] = verified({ ...plan, routing })
    assert.ok(floor(left).every((p) => p.x >= 6 && p.x <= 168 && p.y >= 6 && p.y <= 114))
    assert.ok(floor(right).every((p) => p.x >= 192 && p.x <= 354 && p.y >= 6 && p.y <= 114))
  }
  const custom = restore({
    ...plan,
    rooms: [
      { ...a, wallOverrides: [{ edge: 1, floor: 8 }] },
      { ...b, wallOverrides: [{ edge: 3, floor: 7 }] },
    ],
  })
  const shared = wallRules(custom).filter((w) => w.interior)
  assert.equal(shared.length, 1)
  assert.equal(shared[0].floor, 8)
  const [l, r] = verified(custom)
  assert.ok(floor(l).every((p) => p.x <= 172) && floor(r).every((p) => p.x >= 188))
  const moved = resize(custom.rooms, custom.rooms[0], 'e', 12, 0)
  const changed = wallRules({ ...custom, rooms: moved }).find((w) => w.interior)
  assert.equal(changed.floor, 8)
  assert.equal(changed.a.x, 192)
})

test('a partially shared wall is split at each neighbor and group seams are not walls', () => {
  const rooms = [a, { ...b, y: 24, h: 60 }]
  const east = wallRules({ ...plan, rooms }).filter((w) => w.a.x === 180 && w.b.x === 180)
  assert.deepEqual(
    east.map((w) => [w.a.y, w.b.y, w.floor]),
    [
      [0, 24, 6],
      [24, 84, 12],
      [84, 120, 6],
    ],
  )
  assert.equal(
    wallRules({ ...plan, rooms: [{ ...a, w: 360 }] }).some((w) => w.interior),
    false,
  )
})

test('positive shared-wall minimum prevents through-runs and auto-generation separates the rooms', () => {
  for (const interior of [2, 12]) {
    const p = { ...plan, wallSetbacks: { interior }, zones: [{ ...g, w: 360 }] }
    const result = evaluate(p)
    assert.equal(result.count, 0)
    assert.match(result.issues.join(), /wall setback divides/i)
    const proposal = suggestGroups(p, { replace: true, split: false })
    assert.deepEqual(
      proposal.added.map((r) => r.w),
      [180, 180],
    )
    verified(proposal.proposed)
  }
})

test('wall-mounted markers stay fixed unless a feed minimum makes the connection impossible', () => {
  const p = {
    ...plan,
    manifolds: [
      { ...m, x: 0, y: 0 },
      { ...n, x: 360, y: 0 },
    ],
    wallSetbacks: { exterior: 12, interior: 12 },
  }
  const routes = verified(p)
  for (const [i, r] of routes.entries()) {
    assert.ok(floor(r).every((q) => q.y >= 12 && q.y <= 108))
    assert.equal(r.loops[0].leads[0][0].x, p.manifolds[i].x)
    assert.equal(r.loops[0].leads[0][0].y, 0)
  }
  const blocked = evaluate({ ...p, wallSetbacks: { ...p.wallSetbacks, feeds: 1 } })
  assert.equal(blocked.count, 0)
  assert.match(blocked.issues.join(), /manifold inside the feed wall setback/i)
  const custom = { ...plan, rooms: [{ ...a, wallOverrides: [{ edge: 0, feeds: 7 }] }, b] }
  assert.ok(nearWall(m, wallRules(custom)))
  assert.ok(!nearWall(n, wallRules(custom)))
})

test('changing setbacks suspends incompatible locks, rejects edits and restores original runs', () => {
  const p = { ...plan, wallSetbacks: undefined }
  const routes = verified(p)
  const lock = snapshot(routes[0])
  const locked = withLock(p, 'g', lock)
  const tighter = { ...locked, wallSetbacks: { exterior: 24 } }
  assert.match(review(tighter, routes, routes[0], lock).error, /wall setback/)
  const invalid = evaluate(tighter)
  assert.equal(invalid.routes[0].loops.length, 0)
  assert.match(invalid.issues.join(), /wall setback/)
  assert.deepEqual(snapshot(verified(restore(locked))[0]), lock)
  assert.match(
    review({ ...p, wallSetbacks: { feeds: 7 } }, routes, routes[0], lock).error,
    /feed violates/,
  )
})

test('diagonal walls and crossings are checked over whole pipe segments', () => {
  const room = reshape(a, [
    { x: 0, y: 0 },
    { x: 180, y: 0 },
    { x: 180, y: 90 },
    { x: 130, y: 120 },
    { x: 0, y: 120 },
  ])
  const p = { ...plan, rooms: [room], zones: [{ ...room, id: 'pg', kind: 'group' }], manifolds: [] }
  const r = evaluate(p).routes[0]
  assert.ok(r.loops.length)
  assert.ok(floor(r).every((q) => q.y <= 114.001 && q.x <= 174.001 && q.y >= 5.999 && q.x >= 5.999))
  const seg = [
    { x: 155, y: 60 },
    { x: 155, y: 150 },
  ]
  assert.match(wallProblem(wallRules(p), [{ points: seg, bends: [], leads: [] }]), /exterior/)
  assert.match(
    wallProblem(wallRules(plan), [
      {
        points: [],
        bends: [],
        leads: [
          [
            { x: 150, y: 50 },
            { x: 210, y: 50 },
          ],
        ],
      },
    ]),
    /feed/,
  )
})

test('legacy files retain their original routes, excessive and malformed values are handled', () => {
  const old = { ...plan, wallSetbacks: undefined }
  assert.deepEqual(wallRules(restore(old)), [])
  assert.deepEqual(
    verified(old).map(snapshot),
    verified({ ...plan, wallSetbacks: { exterior: 0, interior: 0, feeds: 0 } }).map(snapshot),
  )
  assert.match(setbackSummary(plan, 'm'), /Exterior 152.4 mm/)
  assert.equal(evaluate({ ...plan, wallSetbacks: { exterior: 100 } }).count, 0)
  for (const settings of [
    null,
    [],
    { exterior: -1 },
    { interior: '4' },
    { feeds: 1201 },
    { feeds: null },
  ])
    assert.throws(() => restore({ ...plan, wallSetbacks: settings }))
  for (const list of [
    [{ edge: -1 }],
    [{ edge: 4, floor: 6 }],
    [{ edge: 1, feeds: -1 }],
    [{ edge: 2 }, { edge: 2 }],
  ])
    assert.throws(() => restore({ ...plan, rooms: [{ ...a, wallOverrides: list }, b] }))
})

test('shop with two keep-outs keeps supply, return and balanced floor passes at least six inches from walls', () => {
  const room = { ...a, w: 576, h: 360 }
  const p = {
    ...plan,
    rooms: [room],
    manifolds: [{ ...m, x: 60 }],
    zones: [
      { ...room, kind: 'group', id: 'g' },
      { ...a, id: 'k', kind: 'keepout', x: 6, y: 6, w: 36, h: 84 },
      { ...b, id: 'k2', kind: 'keepout', x: 414, y: 156, w: 156, h: 54 },
    ],
    wallSetbacks: { exterior: 6, feeds: 6 },
    optimization: { goal: 'balance', tolerance: 10, partialRows: true },
  }
  const [spaced] = verified({ ...p, manifolds: [{ ...m, x: 60, feeds: { spacing: 1, radius: 12 } }] })
  assert.equal(spaced.crowded, undefined)
  assert.ok(spaced.loops.length >= 10)
  for (const exterior of [6, 0]) {
    const [r] = verified({ ...p, wallSetbacks: { exterior, feeds: 6 } })
    for (const l of r.loops) {
      for (const q of l.leads.flat()) assert.ok(Math.min(q.x, q.y, 576 - q.x, 360 - q.y) >= 6)
      for (const q of l.trace) assert.ok(Math.min(q.x, q.y, 576 - q.x, 360 - q.y) >= exterior)
    }
  }
})
