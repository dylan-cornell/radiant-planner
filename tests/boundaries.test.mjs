import test from 'node:test'
import assert from 'node:assert/strict'
import { readPlan } from '../src/model.ts'
import { evaluate } from '../src/optimize.ts'
import { divisionsOf, draftDivision, moveSeam, seams } from '../src/divisions.ts'
import { transferLimits } from '../src/balance.ts'
import { review, snapshot, withLock, validLock } from '../src/manual.ts'
import { crowded } from '../src/feeds.ts'
import { wallProblem, wallRules } from '../src/setbacks.ts'

const box = { id: 'room', name: 'Workshop', x: 0, y: 0, w: 300, h: 240, openings: [] }
const m = { id: 'm', name: 'M1', x: 150, y: 0, ports: 12, vertical: false }
const pex = { size: '1/2″', spacing: 9, limit: 3600, allowance: 0 }
const group = { ...box, id: 'g', kind: 'group' }
const shop = { name: 'Test', rooms: [box], zones: [group], manifolds: [m], routing: 'serpentine', pex }
const kitchen = {
  ...shop,
  name: 'Kitchen',
  rooms: [{ ...box, w: 360 }],
  manifolds: [{ ...m, x: 66 }],
  zones: [
    { ...group, w: 360 },
    { ...group, id: 'k', kind: 'keepout', x: 174, y: 80, w: 48, h: 64, clearance: 6 },
  ],
}
const optimization = { goal: 'balance', partialRows: true, tolerance: 10 }
const reload = (p) => readPlan(JSON.parse(JSON.stringify(p)))

function checked(plan) {
  const { routes, issues, count } = evaluate(plan)
  assert.deepEqual(issues, [])
  assert.ok(count > 1)
  const r = routes[0]
  assert.ok(r.loops.every((l) => !l.blocked && l.port && !l.over && !l.tight && l.leads.length === 2))
  assert.equal(wallProblem(wallRules(plan), r.loops), '')
  assert.equal(
    crowded(
      r.row.manifold,
      r.loops.flatMap((l) => l.leads),
    ),
    false,
  )
  assert.equal(review(plan, routes, r, snapshot(r)).error, '')
  const bands = divisionsOf(r)
  assert.ok(bands)
  const draft = draftDivision(plan, routes, r, bands)
  assert.equal(draft.error, '')
  assert.deepEqual(draft.lock.runs, snapshot(r).runs)
  return { routes, r, bands, draft }
}
for (const routing of ['serpentine', 'spiral'])
  for (const axis of ['x', 'y']) {
    test(
      routing + ' shared divider transfers a pass pair, preserves ports and survives reload, ' + axis,
      () => {
        const p = { ...shop, routing, manifolds: [{ ...m, feeds: { axis } }] }
        const original = JSON.stringify(p)
        const { r, routes, bands } = checked(p)
        const i = seams(bands, false)[0]
        const next = moveSeam(bands, i, bands[i].pairs + 1, pex.spacing)
        assert.equal(next[i + 1].low, bands[i + 1].low + 18)
        assert.equal(next[i + 1].pairs, bands[i + 1].pairs - 1)
        const draft = draftDivision(p, routes, r, next)
        assert.equal(draft.error, '')
        assert.notDeepEqual(draft.loops[i].points, r.loops[i].points)
        assert.deepEqual(draft.lock.ports, snapshot(r).ports)
        const saved = reload(withLock(p, 'g', draft.lock))
        const edited = checked(saved)
        assert.deepEqual(edited.bands, next)
        assert.deepEqual(snapshot(edited.r).runs, draft.lock.runs)
        assert.deepEqual(evaluate(withLock(saved, 'g')).routes[0].loops, r.loops)
        assert.equal(JSON.stringify(p), original)
      },
    )
  }
test('partial turns balance one pair with both leads, other loops and boundaries fixed', () => {
  const { routes, r, bands } = checked(shop)
  const range = transferLimits(r.loops, 0, pex, [0, 0, 0])
  assert.ok(range.suggested > 0)
  const next = bands.map((b, i) => (i ? b : { ...b, share: range.suggested }))
  const draft = draftDivision(shop, routes, r, next)
  assert.equal(draft.error, '')
  const spread = (loops) => Math.abs(loops[0].total - loops[1].total)
  assert.ok(spread(draft.loops) < spread(r.loops))
  assert.deepEqual(
    draft.loops.map((l) => l.leads),
    r.loops.map((l) => l.leads),
  )
  assert.deepEqual(draft.loops[2].points, r.loops[2].points)
  assert.deepEqual(checked(reload(withLock(shop, 'g', draft.lock))).bands, next)
  const over = draftDivision(shop, routes, r, moveSeam(bands, 0, 9, 9))
  assert.match(over.error, /limit/)
  assert.equal(moveSeam(bands, 0, 0, 9), bands)
})
test('reject malformed saved boundaries, impossible transfers and locked lane movement', () => {
  const p = { ...shop, manifolds: [{ ...m, feeds: { axis: 'y' } }] }
  const { draft, r, routes, bands } = checked(p)
  const bad = (overrides) => ({
    ...draft.lock,
    divisions: bands.map((b, i) => (i ? b : { ...b, ...overrides })),
  })
  for (const v of [
    { axis: 'q' },
    { pairs: 0 },
    { pairs: 4.1 },
    { share: 50 },
    { side: 0 },
    { low: 99 },
    { center: null },
  ]) {
    assert.equal(validLock(bad(v)), false)
    assert.throws(() => reload(withLock(p, 'g', bad(v))))
  }
  assert.equal(validLock({ ...draft.lock, fixed: [0] }), false)
  assert.match(
    draftDivision(
      p,
      routes,
      r,
      bands.map((b) => ({ ...b, center: b.center + 5 })),
    ).error,
    /boundaries/,
  )
  assert.match(draftDivision(p, routes, r, bad({ share: 49 }).divisions).error, /partial turn/)
  assert.ok(!seams(bands, false).includes(-1))
  assert.ok(seams(bands, true).includes(-1))
})
test('serpentine passes reach the far side of a mid-room island without crossed feeds', () => {
  const { r } = checked(kitchen)
  assert.equal(r.loops.length, 3)
  const strip = r.loops.flatMap((l) => l.trace).filter((p) => p.x > 168 && p.x < 228)
  assert.ok(strip.some((p) => p.y < 74))
  assert.ok(strip.some((p) => p.y > 150))
  for (const y of [0, 240]) {
    const p = { ...kitchen, optimization, manifolds: [{ ...m, x: 66, y }] }
    checked(p)
    const result = evaluate(p)
    assert.ok(result.spread < 10)
    assert.ok(result.gaps.area < result.gaps.usable * 0.05)
  }
})
test('detours with reserved lanes, wall setbacks and two separate obstacles stay clear', () => {
  const feeds = { axis: 'y', spacing: 1, width: 10, radius: 12 }
  for (const [x, y] of [
    [66, 6],
    [300, 234],
  ]) {
    checked({
      ...kitchen,
      optimization,
      manifolds: [{ ...m, x, y, feeds }],
      wallSetbacks: { exterior: 6, feeds: 6 },
    })
  }
  const zones = [...kitchen.zones, { ...kitchen.zones[1], id: 'second', x: 48, y: 60, w: 36, h: 48 }]
  checked({ ...kitchen, zones, optimization, manifolds: [{ ...m, x: 180 }] })
})
test('a partial pickup that would touch another floor run falls back to clear passes', () => {
  const p = {
    ...kitchen,
    optimization,
    manifolds: [{ ...m, x: 300, y: 240, feeds: { axis: 'y', width: 10, spacing: 1, radius: 12 } }],
  }
  checked(p)
})
test('a forced corridor through an island cannot silently change direction', () => {
  const p = { ...kitchen, manifolds: [{ ...m, x: 198, feeds: { axis: 'y', width: 18 } }] }
  const { count, issues } = evaluate(p)
  assert.equal(count, 0)
  assert.match(issues.join(' '), /corridor/)
})
test('corner feeds and alternating full or partial passes work from each edge', () => {
  for (const x of [0, 360])
    for (const y of [0, 240]) {
      const p = { ...kitchen, optimization, manifolds: [{ ...m, x, y }] }
      checked(p)
    }
})
