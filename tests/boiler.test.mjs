import test from 'node:test'
import assert from 'node:assert/strict'
import { allShapes, readPlan } from '../src/model.ts'
import { defaults, schedule } from '../src/piping.ts'
import { boilerLines, overlaps } from '../src/boiler.ts'
import { generateRoutes } from '../src/routes.ts'
import { evaluate } from '../src/optimize.ts'
import { coverage, connectionRegion } from '../src/geometry.ts'
import { pathInside, pathLength } from '../src/connections.ts'
import { feedConflict, crossesFloor } from '../src/crossings.ts'
import { review, snapshot, withLock } from '../src/manual.ts'
import { takeoff, materialCSV } from '../src/report.ts'

const room = { id: 'room', name: 'Shop', x: 0, y: 0, w: 576, h: 360, openings: [] }
const group = { ...room, id: 'group', name: 'Shop group', kind: 'group' }
const corner = { ...room, kind: 'keepout', name: 'Keep-out', id: 'ko', x: 6, y: 6, w: 60, h: 84 }
const m = { id: 'west', name: 'West', x: 84, y: 6, vertical: false, ports: 12 }
const boiler = { x: 288, y: 6, spacing: 4, clearance: 4 }
const shop = {
  rooms: [room],
  zones: [group, corner],
  name: '48 x 30',
  manifolds: [m],
  routing: 'spiral',
  pex: { ...defaults, spacing: 6 },
}
const restore = (p) => readPlan(JSON.parse(JSON.stringify(p)))
function run(plan) {
  const sc = schedule(plan, coverage(allShapes(plan)).usable)
  const routes = generateRoutes(sc, plan.zones, plan.routing)
  return { sc, routes }
}
function verify(plan, routes) {
  const mask = boilerLines(plan)?.masks ?? []
  const free = pathInside(connectionRegion(plan.rooms, [...plan.zones, ...mask], 0).free)
  const feeds = []
  const floors = routes.flatMap((r) => r.loops)
  for (const r of routes) {
    assert.deepEqual(r.issues, [])
    assert.equal(review(plan, routes, r, snapshot(r)).error, '')
    assert.ok(r.loops.length)
    for (const l of r.loops) {
      assert.ok(l.port && !l.blocked && !l.over)
      assert.ok(l.total <= plan.pex.limit)
      assert.ok(free(l.points) && l.bends.every(free))
      assert.equal(l.leads.length, 2)
      for (const [i, path] of l.leads.entries()) {
        assert.ok(free(path))
        assert.ok(!crossesFloor(path, i ? l.end : l.start, floors))
        const outward = i ? path.toReversed() : path
        assert.ok(!feeds.some((p) => feedConflict(p, outward)))
        feeds.push(outward)
      }
    }
  }
}

for (const [spacing, count] of [
  [6, 12],
  [9, 8],
  [12, 6],
])
  test(
    '48 x 30 shop with a 5 x 7 corner keep-out and adjacent M1 at ' + spacing + ' inch spacing',
    () => {
      const p = { ...shop, pex: { ...defaults, spacing } }
      const result = evaluate(p)
      assert.equal(result.count, count)
      assert.equal(result.routes[0].pattern, 'spiral')
      assert.ok(result.gaps.area < 0.05 * result.gaps.usable)
      verify(p, result.routes)
    },
  )

test('corner lanes respect clearance after mirroring the room and switching pattern', () => {
  const p = {
    ...shop,
    routing: 'serpentine',
    zones: [group, { ...corner, clearance: 6, x: 510, y: 270 }],
    manifolds: [{ ...m, x: 492, y: 354 }],
  }
  const { routes } = run(p)
  assert.equal(routes[0].pattern, 'serpentine')
  verify(p, routes)
})
test('port shortfall is distinct from an inaccessible manifold', () => {
  const { routes } = run({ ...shop, manifolds: [{ ...m, ports: 6 }] })
  assert.match(routes[0].row.warning, /needs 12 free ports and has 6/)
  const blocked = run({ ...shop, manifolds: [{ ...m, x: 30, y: 24 }] })
  assert.ok(!blocked.routes[0].loops.length)
})

test('boiler corridor is excluded from the shop layout, floor area, and coil stock', () => {
  const p = restore({ ...shop, boiler })
  const { sc, routes } = run(p)
  const pair = sc.mains.branches[0].pair
  assert.equal(pair.supplyLength, 204)
  assert.equal(pair.returnLength, 204)
  assert.equal(pair.masks[0].h, 12)
  verify(p, routes)
  const report = takeoff(p, sc, routes, 'ft', 1000, 0)
  assert.equal(report.stats.available, 576 * 360 - 60 * 84 - 204 * 12)
  assert.equal(
    report.total,
    routes[0].loops.reduce((n, l) => n + l.total, 0),
  )
  assert.match(materialCSV(report), /"Boiler supply","M1","17","ft"/)
  const changed = boilerLines({ ...p, boiler: { ...boiler, clearance: 2 } })
  assert.equal(changed.masks[0].h, 8)
  assert.equal(boilerLines({ ...p, boiler: undefined }), undefined)
})

test('two wall-mounted branches get separate paths without overlaps or charging loop ports', () => {
  const p = {
    ...shop,
    boiler: { ...boiler, y: 0 },
    zones: [
      { ...group, w: 270 },
      { ...group, id: 'right', x: 270, w: 306 },
    ],
    manifolds: [
      { ...m, ports: 6, x: 108, y: 42 },
      { ...m, id: 'east', ports: 6, x: 456, y: 36 },
    ],
  }
  const { sc, routes } = run(p)
  const [a, b] = sc.mains.branches.map((t) => t.pair)
  assert.ok(a && b)
  assert.ok(!a.masks.some((u) => b.masks.some((v) => overlaps(u, v))))
  for (const pair of [a, b]) {
    assert.ok(!feedConflict(pair.supply, pair.back))
    assert.equal(pair.supplyLength, pathLength(pair.supply))
    assert.equal(pair.returnLength, pathLength(pair.back))
  }
  verify(p, routes)
  assert.deepEqual(
    routes.map((r) => r.loops.length),
    [6, 6],
  )
})

test('a boiler path detours around a keep-out and reports a sealed wall without drawing a line', () => {
  const island = { ...corner, x: 200, y: 80, w: 50, h: 120, clearance: 6 }
  const p = {
    ...shop,
    boiler: { ...boiler, x: 450, y: 140 },
    manifolds: [{ ...m, x: 100, y: 140 }],
    zones: [group, island],
  }
  const { branches } = boilerLines(p)
  const pair = branches[0].pair
  assert.ok(pair.supplyLength > 350 && pair.returnLength > 350)
  assert.ok(pathInside(connectionRegion(p.rooms, p.zones, 0).free)(pair.supply))
  const sealed = boilerLines({ ...p, zones: [group, { ...island, y: 0, h: 360 }] })
  assert.equal(sealed.masks.length, 0)
  assert.ok(!sealed.branches[0].pair)
  assert.match(sealed.warnings[0], /No clear boiler path/)
})

test('a new main suspends an incompatible lock and removing it restores the runs', () => {
  const locked = withLock(shop, group.id, snapshot(run(shop).routes[0]))
  const p = restore({ ...locked, boiler })
  const r = run(p).routes[0]
  assert.equal(r.loops.length, 0)
  assert.match(r.issues.join(' '), /boiler/)
  assert.equal(run({ ...p, boiler: undefined }).routes[0].loops.length, 12)
})

test('invalid boiler settings are rejected without changing legacy projects', () => {
  assert.equal(restore(shop).boiler, undefined)
  for (const patch of [{ clearance: -1 }, { spacing: 0 }, { y: null }, { x: Infinity }]) {
    assert.throws(() => restore({ ...shop, boiler: { ...boiler, ...patch } }))
  }
})
