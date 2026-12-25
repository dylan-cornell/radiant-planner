import test from 'node:test'
import assert from 'node:assert/strict'
import { feedConflict } from '../src/crossings.ts'
import { checkFeeds, connectionConflict, outgoing } from '../src/feeds.ts'
import { review, snapshot, validLock } from '../src/manual.ts'
import { generateRoutes } from '../src/routes.ts'
import { coverage } from '../src/geometry.ts'
import { schedule } from '../src/piping.ts'
import { readPlan } from '../src/model.ts'
import { drawingSet } from '../src/drawingSet.ts'
import { reviewDraft, saveDraft, setPath, startDraft } from '../src/portDraft.ts'

const p = (x, y) => ({ x, y })
const m = {
  ...p(60, 20),
  ports: 4,
  vertical: false,
  id: 'm',
  name: 'Manifold 1',
  feeds: { spacing: 2.5, radius: 16 },
}
const room = { ...p(0, 0), w: 120, h: 120, id: 'r', name: 'Room', openings: [] }
const points = [p(20, 100), p(100, 100)]
const run = {
  points,
  leads: [
    [p(60, 20), p(61, 28), points[0]],
    [points[1], p(62, 28), p(60, 20)],
  ],
}
const lock = { manifold: 'm', ports: [1], spacing: 8, pattern: 'serpentine', runs: [run] }
const group = { ...room, kind: 'group', id: 'g', name: 'Shop', lock }
const plan = {
  name: 'Connection circle',
  rooms: [room],
  zones: [group],
  manifolds: [m],
  routing: 'serpentine',
  pex: { size: '1/2″', spacing: 8, limit: 3600, allowance: 0 },
}
function layout(plan) {
  const sc = schedule(plan, coverage(plan.zones).usable)
  const routes = generateRoutes(sc, plan.zones, plan.routing)
  return { sc, routes, route: routes[0] }
}
const crossing = { ...run, leads: [[p(60, 20), p(63, 28), points[0]], run.leads[1]] }
const approved = { ...crossing, connectionOverride: 16 }

test('a manual override permits a crossing inside the circle and keeps the full leads and review warning through reload', () => {
  const { routes, route } = layout(plan)
  const base = startDraft(routes, route)
  const draft = setPath(base, route, 0, crossing)
  assert.match(reviewDraft(plan, routes, base, draft, route).error, /cross or overlap/)
  const allowed = setPath(draft, route, 0, approved)
  const result = reviewDraft(plan, routes, base, allowed, route)
  assert.equal(result.error, '')
  assert.ok(result.loops[0].travel > 170)
  assert.deepEqual(base.get(route).runs[0], run)
  const saved = readPlan(JSON.parse(JSON.stringify(saveDraft(plan, base, allowed, route, 0, false))))
  const next = layout(saved)
  assert.equal(next.route.feedConflict, undefined)
  assert.equal(next.route.loops[0].total, result.loops[0].total)
  assert.deepEqual(snapshot(next.route).runs[0], approved)
  assert.match(next.route.issues.join(' '), /Connection override on port 1/)
  const set = drawingSet(saved, next.sc, next.routes, 'ft')
  assert.ok(set.warnings.some((s) => s.includes('Connection override')))
  assert.equal(set.job.runs[0].status, 'Connection override')
  const restored = startDraft(next.routes, next.route)
  const strict = setPath(restored, next.route, 0, crossing)
  assert.match(reviewDraft(saved, next.routes, restored, strict, next.route).error, /cross or overlap/)
})

test('exterior vertices, the boundary, overlap and a second exterior crossing are checked geometrically', () => {
  const circle = { center: p(0, 0), radius: 10 }
  const line = [p(-30, 0), p(30, 0)]
  const cross = (x) => [p(x, -20), p(x, 20)]
  assert.ok(feedConflict(line, cross(1)))
  assert.ok(!feedConflict(line, cross(1), circle))
  assert.ok(!feedConflict(line, [p(-8, 0), p(9, 0)], circle))
  for (const path of [
    cross(10),
    cross(-12),
    [p(-12, 0), p(9, 0)],
    [...cross(0), ...cross(15).reverse()],
  ]) {
    assert.ok(feedConflict(line, path, circle))
    assert.ok(feedConflict(path, line, circle))
  }
})

test('only a marked loop on the same manifold can waive a crossing and neither radius can be exceeded', () => {
  const a = { leads: [[p(40, 28), p(80, 28)]], connectionOverride: 16 }
  const b = { leads: [[], [p(60, 40), p(60, 20)]] }
  const second = outgoing(m, b, 1)
  assert.equal(connectionConflict(outgoing(m, a, 0), second), false)
  assert.equal(connectionConflict(second, outgoing(m, a, 0)), false)
  for (const other of [
    outgoing({ ...m, id: 'other' }, a, 0),
    outgoing(m, { ...a, connectionOverride: 6 }, 0),
    outgoing({ ...m, feeds: { radius: 5 } }, a, 0),
    outgoing(m, { ...a, connectionOverride: undefined }, 0),
  ])
    assert.equal(connectionConflict(other, second), true)
})

test('grid direction and separation remain enforced outside the circle', () => {
  const bank = { ...m, feeds: { ...m.feeds, integrated: true, transition: 3 } }
  const feed = { spacing: 8, leads: [[p(60, 20), p(65, 25), p(65, 80)]] }
  assert.match(checkFeeds(bank, [feed]).problem, /diagonal/)
  const marked = { ...feed, connectionOverride: 16 }
  assert.equal(checkFeeds(bank, [marked]).problem, '')
  assert.match(checkFeeds(bank, [{ ...marked, leads: [[p(60, 20), p(65, 60)]] }]).problem, /diagonal/)
  assert.match(
    checkFeeds(bank, [marked, { ...marked, leads: [[p(69, 20), p(69, 90)]] }]).problem,
    /too close/,
  )
})

test('overrides cannot waive floor crossings, detached leads, length, keep-outs or invalid metadata', () => {
  const { route } = layout(plan)
  const error = (run, planToUse = plan, r = route) =>
    review(planToUse, [r], r, { ...lock, runs: [run] }).error
  assert.match(
    error({ ...approved, leads: [[p(60, 20), p(60, 110), points[0]], run.leads[1]] }),
    /crosses a floor/,
  )
  assert.match(error({ ...approved, leads: [[p(62, 20), points[0]], run.leads[1]] }), /moved/)
  assert.match(
    error(approved, {
      ...plan,
      zones: [group, { ...room, id: 'k', kind: 'keepout', x: 62, y: 27, w: 2, h: 2 }],
    }),
    /keep-out/,
  )
  assert.match(
    error(approved, plan, { ...route, row: { ...route.row, pex: { ...plan.pex, limit: 150 } } }),
    /length limit/,
  )
  for (const value of [true, -1, 0, 121, NaN, '10'])
    assert.ok(!validLock({ ...lock, runs: [{ ...approved, connectionOverride: value }] }))
  assert.ok(
    !validLock({ ...lock, manifold: undefined, ports: [0], runs: [{ ...approved, leads: [] }] }),
  )
})

test('a shared manifold honors the override between groups in the draft and the final layout', () => {
  const center = p(60, 20)
  const zones = [0, 1].map((i) => {
    const points = [p(10 + 60 * i, 90), p(50 + 60 * i, 90)]
    const leads = i
      ? [
          [center, p(58, 26), points[0]],
          [points[1], center],
        ]
      : [
          [center, points[0]],
          [points[1], p(62, 26), center],
        ]
    return {
      ...group,
      x: 60 * i,
      w: 60,
      id: 'g' + i,
      lock: { ...lock, ports: [i + 1], runs: [{ points, leads }] },
    }
  })
  const project = {
    ...plan,
    zones,
    manifolds: [{ ...m, feeds: { radius: 24 } }],
    requireContact: false,
  }
  const { routes, route } = layout(project)
  assert.ok(routes.every((r) => r.feedConflict))
  const base = startDraft(routes, route)
  const draft = setPath(base, route, 0, { ...base.get(route).runs[0], connectionOverride: 24 })
  assert.equal(reviewDraft(project, routes, base, draft, route).error, '')
  const saved = saveDraft(project, base, draft, route, 0, false)
  const after = layout(readPlan(JSON.parse(JSON.stringify(saved))))
  assert.ok(after.routes.every((r) => r.loops.length === 1 && !r.feedConflict))
  for (const r of after.routes) assert.equal(review(saved, after.routes, r, snapshot(r)).error, '')
  const changed = layout({ ...saved, manifolds: [{ ...m, feeds: { radius: 10 } }] })
  assert.ok(changed.routes.every((r) => r.feedConflict))
})

test('manual diagonal approval applies only to the chosen feed and survives save, reload and removal', () => {
  const bank = { ...m, feeds: { ...m.feeds, integrated: true, automatic: false, transition: 48 } }
  const aligned = {
    points,
    leads: [
      [p(60, 20), p(20, 20), points[0]],
      [points[1], p(100, 20), p(60, 20)],
    ],
  }
  const project = {
    ...plan,
    manifolds: [bank],
    zones: [{ ...group, lock: { ...lock, runs: [aligned] } }],
  }
  const { routes, route } = layout(project)
  const base = startDraft(routes, route)
  const diagonal = {
    ...aligned,
    leads: [
      [p(60, 20), p(21, 20), points[0]],
      [points[1], p(99, 20), p(60, 20)],
    ],
  }
  for (const [approval, expected] of [
    [undefined, [1, 2]],
    ['supply', [2]],
    ['return', [1]],
    ['both', []],
  ]) {
    const draft = setPath(base, route, 0, { ...diagonal, diagonalOverride: approval })
    const issues = []
    const result = reviewDraft(project, routes, base, draft, route, issues)
    assert.deepEqual(
      issues.map((i) => i.first.part),
      expected,
    )
    assert.equal(!!result.error, !!expected.length)
  }
  const allowed = {
    ...diagonal,
    leads: [aligned.leads[0], diagonal.leads[1]],
    diagonalOverride: 'return',
  }
  const draft = setPath(base, route, 0, allowed)
  const result = reviewDraft(project, routes, base, draft, route)
  assert.equal(result.error, '')
  const saved = readPlan(JSON.parse(JSON.stringify(saveDraft(project, base, draft, route, 0, false))))
  const after = layout(saved)
  assert.deepEqual(snapshot(after.route).runs[0], allowed)
  assert.equal(after.route.loops[0].total, result.loops[0].total)
  assert.ok(!after.route.crowded)
  const set = drawingSet(saved, after.sc, after.routes, 'ft')
  assert.ok(set.warnings.some((s) => s.includes('Diagonal override on P1 return')))
  assert.equal(set.job.runs[0].status, 'Diagonal override (return)')
  const restored = startDraft(after.routes, after.route)
  const strict = setPath(restored, after.route, 0, { ...allowed, diagonalOverride: undefined })
  assert.match(reviewDraft(saved, after.routes, restored, strict, after.route).error, /diagonal/)
})

test('manual diagonal approval leaves spacing, crossing, and lock validation intact', () => {
  const bank = { ...m, feeds: { ...m.feeds, integrated: true, transition: 30 } }
  const feed = { spacing: 8, leads: [[p(60, 20), p(65, 100)]], diagonalOverride: 'supply' }
  assert.equal(checkFeeds(bank, [feed]).problem, '')
  for (const dx of [1, 5]) {
    const neighbor = { ...feed, leads: [feed.leads[0].map((q) => p(q.x + dx, q.y))] }
    const details = []
    assert.match(checkFeeds(bank, [feed, neighbor], details).problem, /too close/)
    assert.ok(details.some((d) => d.kind === (dx === 1 ? 'circle' : 'grid')))
    assert.ok(!details.some((d) => d.kind === 'diagonal'))
  }
  const { route } = layout(plan)
  const marked = { ...crossing, diagonalOverride: 'both' }
  assert.match(review(plan, [route], route, { ...lock, runs: [marked] }).error, /cross or overlap/)
  for (const diagonalOverride of [true, 0, 1, null, {}, ['return'], 'all', '']) {
    assert.ok(!validLock({ ...lock, runs: [{ ...run, diagonalOverride }] }))
  }
  assert.ok(!validLock({ ...lock, manifold: undefined, ports: [0], runs: [{ ...marked, leads: [] }] }))
})
