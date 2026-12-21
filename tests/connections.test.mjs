import test from 'node:test'
import assert from 'node:assert/strict'
import { coverage } from '../src/geometry.ts'
import { defaults, schedule } from '../src/piping.ts'
import { generateRoutes } from '../src/routes.ts'
import { suggestGroups } from '../src/grouping.ts'

const hall = { x: 0, y: 0, w: 240, h: 240, openings: [], name: 'Hall', id: 'a' }
const room = { ...hall, id: 'b', name: 'Office', x: 240, w: 90, h: 90 }
const office = { ...room, kind: 'group', id: 'g' }
const obstacle = { ...hall, kind: 'keepout', id: 'cut', x: 105, w: 30, h: 180, clearance: 6 }
const west = { x: 0, y: 0, ports: 8, vertical: false, id: 'm1', name: 'West' }
// These tests cover remote connections with the contact rule disabled.
const plan = {
  requireContact: false,
  name: 'Test',
  rooms: [hall, room],
  manifolds: [west],
  zones: [office],
  pex: { ...defaults, limit: 1520 },
}
function route(p) {
  const s = schedule(p, coverage(p.zones).usable)
  return generateRoutes(s, p.zones, p.routing ?? 'spiral')[0]
}
test('both paths respect a keep-out outside the heated group and change port demand', () => {
  const direct = route(plan)
  const around = route({ ...plan, zones: [office, obstacle] })
  assert.equal(direct.row.count, 1)
  assert.equal(around.row.count, 2)
  assert.deepEqual(around.row.ports, [1, 2])
  for (const l of around.loops) {
    assert.ok(l.travel > direct.loops[0].travel + 200)
    assert.ok(l.total < plan.pex.limit)
    for (const path of l.leads) {
      assert.ok(path.some((p) => p.y >= 186))
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          b = path[i]
        for (let t = 0; t <= 1; t += 0.01) {
          const x = a.x + t * (b.x - a.x),
            y = a.y + t * (b.y - a.y)
          assert.ok(x <= 99 || x >= 141 || y >= 186)
          assert.ok(x <= 240 || y <= 90)
        }
      }
    }
  }
})
test('group split and dimensions respond to connection budget without editing existing groups', () => {
  const existing = { ...hall, id: 'old', kind: 'group', assignment: { target: null } }
  const make = (cuts) =>
    suggestGroups(
      { ...plan, pex: { ...defaults, limit: 2100 }, zones: [existing, ...cuts] },
      { split: true, replace: false },
    )
  assert.equal(make([]).added.length, 1)
  const detour = make([obstacle])
  assert.equal(detour.added.length, 2)
  assert.equal(detour.proposed.zones[0], existing)
  assert.equal(detour.stats.remaining, 0)
  const [near, far] = detour.circuits.groups.slice(1)
  assert.ok(near.group.w > far.group.w)
  assert.ok(near.leads < far.leads)
  assert.ok([near, far].every((r) => r.count === 1 && !r.warning && r.total <= r.pex.limit))
})
test('disconnected floors and blocked manifolds cannot create phantom connections', () => {
  for (const p of [
    { ...plan, rooms: [{ ...hall, w: 239 }, room] },
    { ...plan, zones: [office, { ...obstacle, h: 240 }] },
    { ...plan, zones: [office, obstacle], manifolds: [{ ...west, x: 110, y: 30 }] },
  ]) {
    const auto = route(p)
    assert.equal(auto.row.manifold, undefined)
    assert.match(auto.row.warning, /No clear path/)
    assert.equal(auto.loops[0].leads.length, 0)
    const manual = route({
      ...p,
      zones: [{ ...office, assignment: { target: west.id, pins: [4] } }, ...p.zones.slice(1)],
    })
    assert.equal(manual.row.ports[0], 4)
    assert.ok(manual.loops[0].blocked)
    assert.equal(manual.row.total, null)
    assert.equal(manual.loops[0].leads.length, 0)
  }
})
test('automatic selection skips an unreachable manifold and relocation recomputes the paths', () => {
  const east = { ...west, x: 330, y: 45, id: 'm2' }
  const p = { ...plan, zones: [office, { ...obstacle, h: 240 }], manifolds: [{ ...west, x: 100 }, east] }
  const r = route(p)
  assert.equal(r.row.manifold.id, 'm2')
  const moved = route({ ...p, manifolds: [{ ...east, x: 390 }] })
  assert.ok(moved.loops[0].travel > r.loops[0].travel + 100)
  assert.deepEqual(moved.loops[0].leads[0][0], { x: 390, y: 45 })
})
