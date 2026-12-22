import test from 'node:test'
import assert from 'node:assert/strict'
import { compare, evaluate } from '../src/optimize.ts'
import { spacingGaps, coverage, reshape } from '../src/geometry.ts'
import { allShapes, readPlan } from '../src/model.ts'
import { snapshot, withLock, review } from '../src/manual.ts'
import { crossesFloor, feedConflict } from '../src/crossings.ts'
import { schedule, defaults } from '../src/piping.ts'
import { generateRoutes } from '../src/routes.ts'
import { takeoff } from '../src/report.ts'

const room = { id: 'shop', name: 'Shop', x: 0, y: 0, w: 576, h: 360, openings: [] }
const a = { id: 'a', name: 'West', x: 108, y: 42, ports: 6, vertical: false }
const left = { ...room, w: 282, kind: 'group', id: 'left', name: 'Shop 1' }
const right = { ...left, id: 'right', name: 'Shop 2', x: 282, w: 294 }
const shop = {
  name: 'Accessory Building',
  routing: 'spiral',
  rooms: [room],
  zones: [left, right],
  manifolds: [a, { ...a, id: 'b', x: 456, y: 36 }],
  pex: { ...defaults, spacing: 6 },
}
const options = { tolerance: 10, reshape: true, fill: false }
const optimization = { goal: 'balance', tolerance: 10 }
const restore = (p) => readPlan(JSON.parse(JSON.stringify(p)))
const group = { ...left, w: 240, h: 216 }
const island = { ...group, id: 'island', kind: 'keepout', x: 96, y: 80, w: 48, h: 56, clearance: 6 }
const kitchen = {
  ...shop,
  rooms: [{ ...room, w: 240, h: 216 }],
  zones: [group, island],
  pex: defaults,
  manifolds: [{ ...a, x: 0, y: 0 }],
}

function check(layout) {
  assert.deepEqual(layout.issues, [])
  const floors = layout.routes.flatMap((r) => r.loops)
  const feeds = []
  for (const r of layout.routes) {
    assert.equal(review(layout.plan, layout.routes, r, snapshot(r)).error, '')
    for (const l of r.loops) {
      assert.ok(l.port && !l.over && !l.tight && !l.blocked)
      assert.equal(l.leads.length, 2)
      for (const [j, lead] of l.leads.entries()) {
        assert.equal(crossesFloor(lead, j ? l.end : l.start, floors), false)
        const path = j ? lead.slice().reverse() : lead
        assert.equal(
          feeds.some((p) => feedConflict(p, path)),
          false,
        )
        feeds.push(path)
      }
    }
  }
}

test('shop alternatives trade coverage and feeds against per-manifold balance without mutating the project', () => {
  const original = JSON.stringify(shop)
  const { current, alternatives, select } = compare({ ...options, plan: shop })
  assert.equal(JSON.stringify(shop), original)
  assert.equal(select, 1)
  assert.equal(alternatives.length, 3)
  const best = alternatives[0]
  assert.ok(best.adjusted)
  assert.ok(best.spread < 10 && current.spread > 26)
  assert.ok(best.gaps.area < 0.65 * current.gaps.area)
  assert.ok(alternatives.some((l) => l.travel < current.travel))
  assert.ok(alternatives.some((l) => l.gaps.area < best.gaps.area))
  for (const layout of alternatives) {
    check(layout)
    assert.equal(layout.count, 12)
    assert.equal(coverage(allShapes(layout.plan)).remaining, 0)
    assert.deepEqual(
      layout.banks.map((b) => b.count),
      [6, 6],
    )
  }
  const saved = restore(best.plan)
  const rows = schedule(saved, coverage(saved.zones).usable)
  const routes = generateRoutes(rows, saved.zones, saved.routing)
  assert.deepEqual(
    routes.map((r) => r.loops),
    best.routes.map((r) => r.loops),
  )
  const report = takeoff(saved, rows, routes, 'ft', 1000, 0)
  assert.equal(report.connected, 12)
  assert.deepEqual(report.warnings, [])
  assert.ok(
    Math.abs(report.total - routes.flatMap((r) => r.loops).reduce((n, l) => n + l.total, 0)) < 1e-6,
  )
})

test('disabled boundary moves preserve dimensions, pinned ports and unattainable targets', () => {
  const manual = { ...shop, zones: [{ ...left, assignment: { target: 'a', pins: [5, 2] } }, right] }
  const { alternatives } = compare({ ...options, plan: manual, reshape: false, tolerance: 5 })
  assert.ok(alternatives.length)
  for (const l of alternatives) {
    assert.deepEqual(l.plan.zones, manual.zones)
    assert.equal(l.plan.optimization.tolerance, 5)
    assert.ok(l.spread > 5)
    assert.deepEqual(
      l.routes[0].loops.slice(0, 2).map((a) => a.port),
      [5, 2],
    )
  }
})

test('locked groups stay fixed while other groups are optimized', () => {
  const lock = snapshot(evaluate(shop).routes[0])
  const fixed = withLock(shop, left.id, lock)
  const { alternatives } = compare({ ...options, plan: fixed })
  assert.ok(alternatives.length)
  for (const l of alternatives) {
    assert.deepEqual(l.plan.zones[0], fixed.zones[0])
    assert.deepEqual(snapshot(l.routes[0]), lock)
    check(l)
  }
})

test('the optional fill search adds a connected group without replacing the existing one', () => {
  const plan = { ...shop, zones: [left] }
  const { current, alternatives } = compare({ ...options, plan, fill: true, reshape: false })
  assert.ok(alternatives.length)
  const layout = alternatives[0]
  assert.equal(layout.plan.zones[0], left)
  assert.equal(coverage(allShapes(layout.plan)).remaining, 0)
  assert.ok(layout.gaps.area < current.gaps.area / 5)
  check(layout)
})

test('clipped runs on both sides of an island use separate perimeter feeds from every corner', () => {
  assert.match(evaluate(kitchen).issues.join(' '), /cross/)
  for (const x of [0, 240])
    for (const y of [0, 216]) {
      const layout = evaluate({ ...kitchen, optimization, manifolds: [{ ...a, x, y }] })
      check(layout)
      assert.equal(layout.count, 2)
      assert.ok(layout.spread < 10)
      assert.ok(layout.gaps.area < 5 * 144)
      assert.equal(layout.routes[0].pattern, 'serpentine')
      assert.ok(layout.gaps.usable < 240 * 216 - island.w * island.h)
    }
})

test('an L-shaped floor is clipped to its own outline and reports spacing gaps', () => {
  const g = reshape(group, [
    { x: 0, y: 0 },
    { x: 240, y: 0 },
    { x: 240, y: 72 },
    { x: 90, y: 72 },
    { x: 90, y: 216 },
    { x: 0, y: 216 },
  ])
  const layout = evaluate({
    ...kitchen,
    rooms: [{ ...g, kind: undefined, id: 'room' }],
    zones: [g],
    optimization,
  })
  check(layout)
  assert.equal(layout.gaps.usable, 240 * 72 + 90 * 144)
  assert.ok(layout.gaps.area > 0 && layout.gaps.area < layout.gaps.usable / 10)
})

test('no false solution when ports are exhausted, bends too tight, or no manifold exists', () => {
  for (const plan of [
    { ...kitchen, manifolds: [] },
    { ...shop, zones: [left], manifolds: [{ ...a, ports: 1 }] },
    { ...shop, zones: [left], pex: { ...shop.pex, radius: 12 } },
  ]) {
    const result = compare({ ...options, plan })
    assert.ok(result.current.issues.length)
    assert.equal(result.alternatives.length, 0)
    assert.equal(result.select, 0)
  }
})

test('spacing mask subtracts the union of exclusions and pipe coverage exactly once', () => {
  const roomA = { ...room, w: 120, h: 120 }
  const hole = { ...island, x: 0, y: 0, w: 30, h: 60, clearance: 0 }
  const shapes = [roomA, hole, { ...hole, id: 'extra', x: 10 }]
  assert.equal(spacingGaps(shapes, []).area, 120 * 120 - 40 * 60)
  const field = {
    spacing: 10,
    paths: [
      [
        { x: 0, y: 90 },
        { x: 120, y: 90 },
      ],
    ],
  }
  const gaps = spacingGaps(shapes, [field, field])
  assert.equal(gaps.area, gaps.usable - 12 * 120)
  assert.ok(gaps.rings.length)
})

test('older files still open and invalid optimization settings are rejected', () => {
  assert.deepEqual(restore(shop), shop)
  for (const bad of [
    null,
    {},
    { ...optimization, goal: 'other' },
    { ...optimization, tolerance: -1 },
    { ...optimization, tolerance: 101 },
  ]) {
    assert.throws(() => restore({ ...shop, optimization: bad }), /Invalid plan/)
  }
})

test('an automatic group spanning two six-port banks can split without losing custom PEX or area', () => {
  const g = { ...left, w: 576, assignment: { pex: shop.pex } }
  const plan = { ...shop, zones: [g] }
  const { current, alternatives } = compare({ ...options, plan })
  assert.ok(current.issues.length)
  assert.ok(alternatives.length)
  const layout = alternatives[0]
  assert.deepEqual(
    layout.banks.map((b) => b.count),
    [6, 6],
  )
  assert.equal(layout.plan.zones.length, 2)
  assert.equal(coverage(allShapes(restore(layout.plan))).remaining, 0)
  for (const piece of layout.plan.zones) assert.deepEqual(piece.assignment.pex, shop.pex)
  check(layout)
})
