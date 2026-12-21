import test from 'node:test'
import assert from 'node:assert/strict'
import { sample, allShapes, readPlan, valid } from '../src/model.ts'
import { coverage, containsPoint, reshape } from '../src/geometry.ts'
import { schedule } from '../src/piping.ts'
import { touches } from '../src/connections.ts'
import { suggestGroups } from '../src/grouping.ts'
import { generateRoutes } from '../src/routes.ts'

const west = { id: 'west', name: 'West', ports: 6, x: 0, y: 0, vertical: false }
const east = { ...west, id: 'east', name: 'East', x: 396, y: 240 }
const shape = { ...sample.rooms[0], kind: 'group', openings: [], id: 'g' }
const island = { ...shape, kind: 'keepout', id: 'k', x: 98, y: 68, w: 36, h: 48, clearance: 6 }
const split = { replace: false, split: true }
function check(plan) {
  return schedule(plan, coverage(allShapes(plan)).usable)
}
test('contact uses marker center, includes shared edges, excludes concavities and clearances', () => {
  const g = reshape(shape, [
    { x: 0, y: 0 },
    { x: 240, y: 0 },
    { x: 240, y: 72 },
    { x: 90, y: 72 },
    { x: 90, y: 216 },
    { x: 0, y: 216 },
  ])
  for (const [x, y] of [
    [0, 0],
    [50, 50],
    [90, 200],
    [240, 36],
  ])
    assert.ok(touches(g, { x, y }, []))
  for (const [x, y] of [
    [90.01, 200],
    [220, 200],
    [-0.01, 0],
  ])
    assert.ok(!touches(g, { x, y }, []))
  assert.ok(!touches(shape, { x: 93, y: 68 }, [island]))
  assert.ok(!touches(shape, { x: 101, y: 74 }, [island]))
})
test('corner, shared wall and multiple manifolds get full coverage with contact and local leads', () => {
  for (const manifolds of [[west], [{ ...west, x: 240, y: 120 }], [west, east]]) {
    const { proposed, added, circuits, stats } = suggestGroups({ ...sample, manifolds }, split)
    assert.ok(added.length >= 2)
    assert.ok(stats.remaining < 0.01)
    assert.ok(valid(allShapes(proposed)))
    assert.equal(new Set(circuits.groups.map((r) => r.manifold?.id)).size, manifolds.length)
    for (const route of generateRoutes(circuits, proposed.zones, 'spiral')) {
      const { group, manifold } = route.row
      assert.ok(manifold && touches(group, manifold, []))
      assert.ok(route.loops.length > 0)
      for (const loop of route.loops) {
        assert.equal(loop.leads.length, 2)
        for (const path of loop.leads) {
          for (let i = 1; i < path.length; i++) {
            const p = path[i - 1],
              q = path[i]
            for (let k = 0; k <= 10; k++) {
              assert.ok(
                containsPoint(group, {
                  x: p.x + ((q.x - p.x) * k) / 10,
                  y: p.y + ((q.y - p.y) * k) / 10,
                }),
              )
            }
          }
        }
      }
    }
  }
})
test('blocked splits can coarsen to fit ports and preserve the island', () => {
  const { proposed, circuits, stats } = suggestGroups(
    { ...sample, manifolds: [west], zones: [island] },
    split,
  )
  assert.ok(proposed.zones.includes(island))
  assert.ok(stats.remaining < 0.01)
  assert.ok(
    circuits.groups.every((r) => r.manifold === west && !r.warning && touches(r.group, west, [island])),
  )
  assert.ok(circuits.groups.reduce((n, r) => n + r.count, 0) <= west.ports)
})
test('a distant pinned group cannot take a port or route, and moving back restores its pin', () => {
  const pinned = { ...shape, assignment: { target: west.id, pins: [3] } }
  const plan = {
    ...sample,
    zones: [pinned],
    manifolds: [
      { ...west, x: 300 },
      { ...east, x: 0, y: 0 },
    ],
  }
  const s = check(plan)
  assert.equal(s.groups[0].manifold, undefined)
  assert.match(s.groups[0].warning, /must touch/)
  assert.ok(s.banks.get(west.id).every((p) => !p))
  assert.equal(generateRoutes(s, plan.zones, 'spiral')[0].loops.length, 0)
  assert.equal(check({ ...plan, manifolds: [west] }).groups[0].ports[0], 3)
  assert.equal(check({ ...plan, zones: [shape] }).groups[0].manifold.id, east.id)
  assert.equal(check({ ...plan, requireContact: false }).groups[0].ports[0], 3)
})
test('no fallback through another group or across a blocked strip', () => {
  const remote = { ...east, x: 330, y: 80 }
  const s = check({ ...sample, zones: [shape], manifolds: [{ ...west, ports: 1 }, remote] })
  assert.equal(s.groups[0].manifold, undefined)
  assert.ok(s.banks.get(remote.id).every((v) => !v))
  const wall = { ...island, x: 96, y: 0, h: 216 }
  const blocked = check({ ...sample, zones: [shape, wall], manifolds: [west] })
  assert.ok(blocked.groups[0].contactError)
  assert.equal(generateRoutes(blocked, [shape, wall], 'spiral')[0].loops.length, 0)
})
test('external markers, disconnected rooms and existing groups leave inaccessible space unassigned', () => {
  const outside = { ...west, x: -12 }
  assert.equal(suggestGroups({ ...sample, manifolds: [outside] }, split).added.length, 0)
  const p = { ...sample, rooms: [sample.rooms[0], { ...sample.rooms[1], x: 300 }], manifolds: [west] }
  const result = suggestGroups(p, split)
  assert.equal(result.stats.remaining, 156 * 120)
  const kept = suggestGroups({ ...sample, zones: [shape], manifolds: [west] }, split)
  assert.equal(kept.added.length, 0)
  assert.equal(kept.proposed.zones[0], shape)
  const replaced = suggestGroups(
    { ...sample, zones: [shape], manifolds: [west] },
    { ...split, replace: true },
  )
  assert.equal(replaced.stats.remaining, 0)
  assert.ok(!replaced.proposed.zones.includes(shape))
})
test('the opt-out round trips and invalid rule values fail validation', () => {
  for (const requireContact of [true, false]) {
    const plan = { ...sample, requireContact }
    assert.deepEqual(readPlan(JSON.parse(JSON.stringify(plan))), plan)
  }
  assert.throws(() => readPlan({ ...sample, requireContact: 'yes' }))
})
