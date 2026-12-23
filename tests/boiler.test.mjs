import test from 'node:test'
import assert from 'node:assert/strict'
import { allShapes, readPlan } from '../src/model.ts'
import { defaults, schedule } from '../src/piping.ts'
import { boilerLines, overlaps } from '../src/boiler.ts'
import { generateRoutes } from '../src/routes.ts'
import { wallCuts } from '../src/corridor.ts'
import { compare, evaluate } from '../src/optimize.ts'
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

// 48 × 30 shop, a 3 × 7 obstruction next to M1 and a 13 × 4.5
// obstruction six inches from the opposite wall. Usable area is 1360.5 ft².
const wallShop = {
  ...shop,
  routing: 'serpentine',
  manifolds: [{ ...m, x: 60 }],
  zones: [group, { ...corner, w: 36 }, { ...corner, id: 'right', x: 414, y: 156, w: 156, h: 54 }],
}

for (const [spacing, count] of [
  [6, 12],
  [9, 8],
  [12, 6],
]) {
  test('two keep-outs preserve connected serpentine turns at ' + spacing + ' inch spacing', () => {
    const plan = restore({
      ...wallShop,
      pex: { ...defaults, spacing },
      manifolds: [{ ...wallShop.manifolds[0], ports: count }],
    })
    const result = evaluate(plan)
    assert.equal(result.gaps.usable, 1360.5 * 144)
    assert.equal(result.count, count)
    assert.equal(result.routes[0].pattern, 'serpentine')
    assert.equal(new Set(result.routes[0].loops.map((l) => l.port)).size, count)
    assert.ok(result.gaps.area < result.gaps.usable * 0.05)
    verify(plan, result.routes)
    const turns = result.routes[0].loops.flatMap((l) => l.points.filter((_, i) => i % 4 === 1))
    assert.ok(turns.some((p) => p.x === 576 - spacing / 2 && p.y < 156))
    assert.ok(turns.some((p) => p.x === 576 - spacing / 2 && p.y > 210))
    assert.ok(turns.some((p) => p.x === 414 - spacing / 2 && p.y > 156 && p.y < 210))
    if (spacing === 6) {
      assert.ok(
        result.routes[0].loops.some(
          (l) => l.points.some((p) => p.x === 573) && l.points.some((p) => p.x === 411),
        ),
      )
    }
  })
}
test('rotated wall cuts preserve setbacks and the original manifold position', () => {
  const transpose = ({ x, y, w, h, ...rest }) => ({ ...rest, x: y, y: x, w: h, h: w })
  const plan = restore({
    ...wallShop,
    rooms: [transpose(room)],
    manifolds: [{ ...m, x: 6, y: 60, vertical: true }],
    zones: wallShop.zones.map((q) => transpose(q.kind === 'keepout' ? { ...q, clearance: 6 } : q)),
  })
  const result = evaluate(plan)
  assert.ok(result.gaps.area < 0.05 * result.gaps.usable)
  verify(plan, result.routes)
})
test('spiral runs turn before a side obstruction without losing the floor beyond it', () => {
  const plan = { ...wallShop, routing: 'spiral' }
  const result = evaluate(plan)
  assert.equal(result.routes[0].pattern, 'spiral')
  assert.ok(result.gaps.area < 0.05 * result.gaps.usable)
  verify(plan, result.routes)
})
test('a second wall keep-out coexists with a reserved boiler pair and saved loop geometry', () => {
  const plan = restore({ ...wallShop, boiler })
  const { sc, routes } = run(plan)
  assert.equal(sc.mains.warnings.length, 0)
  verify(plan, routes)
  const lock = snapshot(routes[0])
  const saved = restore(withLock(plan, group.id, lock))
  const after = run(saved).routes
  assert.deepEqual(snapshot(after[0]), lock)
  verify(saved, after)
})
test('a port shortfall does not masquerade as a blocked path around the side keep-out', () => {
  const p = { ...wallShop, manifolds: [{ ...wallShop.manifolds[0], ports: 6 }] }
  const { routes } = run(p)
  assert.match(routes[0].row.warning, /needs 12 free ports and has 6/)
  assert.ok(routes[0].loops.every((l) => !l.port && !l.leads.length))
})

const balance = { goal: 'balance', tolerance: 10, partialRows: true }
test('partial rows balance the shop without moving the group or losing the ends of passes', () => {
  const { current, alternatives, select } = compare({
    plan: wallShop,
    tolerance: 10,
    reshape: false,
    fill: false,
  })
  const best = alternatives[select - 1]
  assert.ok(current.spread > 35 && best.spread < 2)
  assert.equal(best.count, 12)
  assert.deepEqual(best.plan.zones, wallShop.zones)
  assert.deepEqual(best.plan.optimization, balance)
  assert.ok(best.gaps.area < best.gaps.usable * 0.02)
  assert.ok(best.routes[0].loops.some((l) => l.pickups === 2))
  verify(best.plan, best.routes)
  const saved = restore(best.plan)
  const restored = run(saved).routes
  assert.deepEqual(snapshot(restored[0]), snapshot(best.routes[0]))
  const lock = snapshot(restored[0])
  const locked = restore(withLock(saved, group.id, lock))
  assert.deepEqual(snapshot(run(locked).routes[0]), lock)
  const old = evaluate({ ...wallShop, optimization: { goal: 'balance', tolerance: 10 } })
  assert.ok(old.spread > 35 && !old.routes[0].loops.some((l) => l.pickups))
  assert.throws(() => restore({ ...wallShop, optimization: { ...balance, partialRows: 'yes' } }))
})
for (const [spacing, count] of [
  [6, 12],
  [9, 8],
  [12, 6],
]) {
  test(
    'mirrored partial rows keep both leads, allowances and bend radii at ' + spacing + ' inch spacing',
    () => {
      const plan = restore({
        ...wallShop,
        optimization: balance,
        zones: wallShop.zones.map((q) => ({ ...q, x: 576 - q.x - q.w, y: 360 - q.y - q.h })),
        manifolds: [{ ...m, x: 516, y: 354, ports: count }],
        pex: { ...defaults, spacing, radius: spacing / 2, allowance: 12 },
      })
      const result = evaluate(plan)
      assert.equal(result.count, count)
      assert.ok(result.spread < 5)
      assert.ok(result.gaps.area < result.gaps.usable * 0.04)
      verify(plan, result.routes)
      for (const l of result.routes[0].loops) {
        assert.ok(l.minRadius >= spacing / 2 - 1e-6)
        assert.ok(Math.abs(l.total - l.floor - l.travel - 24) < 1e-6)
      }
    },
  )
}
test('partial rows respect reserved boiler lines', () => {
  const plan = restore({ ...wallShop, optimization: balance, boiler })
  const layout = evaluate(plan)
  assert.ok(layout.spread < 10)
  assert.ok(layout.routes[0].loops.some((l) => l.pickups))
  verify(plan, layout.routes)
})

// A 47 × 29 shop with M1 beside a corner keep-out. The opposite wall
// obstruction was drawn as two slightly overlapping rectangles.
const shop47Room = { ...room, w: 564, h: 348 }
const side = { ...corner, id: 'side', x: 376, y: 150, w: 157, h: 48 }
const filler = { ...side, id: 'filler', x: 532, w: 32 }
const shop47 = {
  ...shop,
  name: '47 × 29',
  rooms: [shop47Room],
  zones: [{ ...group, w: 564, h: 348 }, { ...corner, x: 0, y: 0, w: 60, h: 60 }, side, filler],
  manifolds: [{ ...m, x: 66, y: 18, vertical: true }],
  pex: defaults,
}

for (const routing of ['spiral', 'serpentine']) {
  test(routing + ' reaches M1 around a multi-piece wall keep-out at 6, 9 and 12 inch spacing', () => {
    for (const spacing of [6, 9, 12]) {
      const plan = restore({ ...shop47, routing, pex: { ...defaults, spacing } })
      const before = structuredClone(plan)
      const result = evaluate(plan)
      verify(plan, result.routes)
      const [r] = result.routes
      assert.equal(r.pattern, routing)
      assert.deepEqual(result.issues, [])
      assert.equal(result.gaps.usable, 564 * 348 - 60 * 60 - 188 * 48)
      assert.ok(result.gaps.area < result.gaps.usable * 0.04)
      assert.equal(new Set(r.loops.map((l) => l.port)).size, result.count)
      for (const l of r.loops) {
        assert.deepEqual(l.leads[0][0], { x: 66, y: 18 })
        assert.deepEqual(l.leads[1].at(-1), { x: 66, y: 18 })
      }
      assert.deepEqual(plan, before)
    }
  })
}

test('touching zones and a single wall cut produce the same routes, including after locking', () => {
  const expected = evaluate({ ...shop47, zones: [...shop47.zones.slice(0, 2), { ...side, w: 188 }] })
  const plan = restore({ ...shop47, zones: [...shop47.zones.slice(0, 2), filler, { ...side, w: 156 }] })
  const result = evaluate(plan)
  assert.equal(result.count, 8)
  const lock = snapshot(result.routes[0])
  assert.deepEqual(lock, snapshot(expected.routes[0]))
  const saved = restore(withLock(plan, group.id, lock))
  assert.deepEqual(snapshot(run(saved).routes[0]), lock)
})

test('wall cuts preserve a pass-wide gap, a deep recess and a manifold in a seam', () => {
  const row = { group: shop47.zones[0], manifold: shop47.manifolds[0], pex: defaults }
  const wide = { ...filler, x: 533 + defaults.spacing, w: 31 - defaults.spacing }
  assert.equal(wallCuts(row, [side, wide]).cuts.length, 2)
  assert.equal(wallCuts(row, [side, { ...filler, h: 96 }]).cuts.length, 2)
  const between = { ...row, manifold: { ...m, x: 535, y: 174 } }
  assert.equal(wallCuts(between, [side, { ...filler, x: 537, w: 27 }]).cuts.length, 2)
})

test('rotated adjoining cuts respect offsets, clearances, and wall setbacks', () => {
  const transpose = ({ x, y, w, h, ...rest }) => ({ ...rest, x: y, y: x, w: h, h: w })
  for (const patch of [{ clearance: 2 }, { x: 534, w: 30, y: 150.5 }]) {
    const plan = restore({
      ...shop47,
      rooms: [transpose(shop47Room)],
      zones: [...shop47.zones.slice(0, 3), { ...filler, ...patch }].map(transpose),
      manifolds: [{ ...m, x: 18, y: 66 }],
      wallSetbacks: { exterior: 6, feeds: 6 },
    })
    const result = evaluate(plan)
    assert.equal(result.routes[0].pattern, 'spiral')
    verify(plan, result.routes)
  }
})
