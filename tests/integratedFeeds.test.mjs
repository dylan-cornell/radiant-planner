import { findTransition, searchLimit, sizeTransitions, sizedPlan } from '../src/transition.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  automaticTransition,
  checkFeeds,
  gridEntry,
  transitionLength,
  innerPitch,
  connectionRadius,
} from '../src/feeds.ts'
import { readPlan } from '../src/model.ts'
import { defaults, schedule } from '../src/piping.ts'
import { coverage } from '../src/geometry.ts'
import { generateRoutes } from '../src/routes.ts'
import { review, snapshot, withLock } from '../src/manual.ts'
import { installation } from '../src/installation.ts'
import { pathLength } from '../src/connections.ts'
import { assignPort, startDraft, setPath, reviewDraft, saveDraft } from '../src/portDraft.ts'
import { fitFeeds, prioritizeFeeds } from '../src/feedFit.ts'

const room = { name: 'Shop', id: 'r', openings: [], x: 0, y: 0, w: 564, h: 348 }
const group = { ...room, kind: 'group', id: 'g' }
const block = { ...room, kind: 'keepout', id: 'k', w: 60, h: 60 }
const m = { x: 66, y: 18, id: 'm', name: 'M1', ports: 12, vertical: true, feeds: { integrated: true } }
const shop = {
  name: 'Shop',
  rooms: [room],
  zones: [
    group,
    block,
    { ...block, id: 'a', x: 376, y: 150, w: 157, h: 48 },
    { ...block, id: 'b', x: 532, y: 150, w: 32, h: 48 },
  ],
  manifolds: [m],
  routing: 'serpentine',
  pex: { ...defaults, spacing: 8 },
}
function layout(plan) {
  const sc = schedule(plan, coverage(plan.zones).usable)
  const routes = generateRoutes(sc, plan.zones, plan.routing)
  return { sc, routes, r: routes[0] }
}

test('a transition follows each pipe, including return direction and a cutoff within a segment', () => {
  assert.equal(transitionLength(m), 48)
  assert.equal(innerPitch(m), 2.5)
  assert.equal(connectionRadius(m), 24)
  const path = [
    { x: 0, y: 0 },
    { x: 30, y: 0 },
    { x: 30, y: 90 },
  ]
  assert.deepEqual(gridEntry(path, false, m), { x: 30, y: 18 })
  assert.deepEqual(gridEntry(path.toReversed(), true, m), { x: 30, y: 18 })
  assert.equal(gridEntry(path.slice(0, 2), false, m), undefined)
  const diagonal = [
    { x: 0, y: 0 },
    { x: 30, y: 40 },
  ]
  const loop = { spacing: 9, leads: [diagonal] }
  assert.match(checkFeeds(m, [loop]).problem, /diagonal/)
  assert.equal(checkFeeds({ ...m, feeds: { integrated: true, transition: 50 } }, [loop]).problem, '')
})

test('separation applies across loops and checks the tighter design for a shared bank', () => {
  const a = [
    { x: 66, y: 18 },
    { x: 66, y: 150 },
  ]
  const b = [
    { x: 72, y: 150 },
    { x: 72, y: 18 },
  ]
  const loops = [
    { spacing: 6, leads: [a] },
    { spacing: 9, leads: [[], b] },
  ]
  const issue = checkFeeds(m, loops)
  assert.equal(issue.conflicts.size, 2)
  assert.match(issue.problem, /beyond the transition/)
  assert.equal(checkFeeds({ ...m, feeds: { ...m.feeds, outerSpacing: 6 } }, loops).problem, '')
  assert.equal(checkFeeds({ ...m, feeds: undefined }, loops).problem, '')
  assert.equal(
    checkFeeds({ ...m, feeds: { ...m.feeds, highlight: false } }, loops).problem,
    issue.problem,
  )
})

test('a congested grid is a flagged preview and cannot be locked or installed', () => {
  const { sc, routes, r } = layout(shop)
  assert.ok(r.loops.length && r.crowded && r.congested.size)
  assert.ok(!r.feedConflict)
  assert.match(review(shop, routes, r, snapshot(r)).error, /too close/)
  assert.ok(installation(shop, sc, routes, 'ft').runs.every((run) => run.blocked))
})

for (const routing of ['spiral', 'serpentine']) {
  test(routing + ' uses the 47 × 29 floor grid and charges both leads exactly once', () => {
    for (const feeds of [
      { integrated: true, outerSpacing: 5 },
      { integrated: true, transition: 72 },
    ]) {
      const plan = readPlan({ ...shop, routing, manifolds: [{ ...m, feeds }] })
      const { r, routes } = layout(plan)
      assert.ok(r.loops.length >= 7)
      assert.deepEqual(r.issues, [])
      assert.equal(review(plan, routes, r, snapshot(r)).error, '')
      const grid = []
      for (const l of r.loops) {
        assert.equal(l.leads.length, 2)
        assert.ok(l.port && l.total <= defaults.limit && !l.tight)
        assert.ok(Math.abs(l.total - l.floor - l.leads.reduce((n, p) => n + pathLength(p), 0)) < 1e-6)
        for (const [j, path] of l.leads.entries()) {
          const ps = j ? path.toReversed() : path
          assert.deepEqual(ps[0], { x: m.x, y: m.y })
          const entry = gridEntry(path, !!j, m)
          if (!entry) continue
          assert.ok(
            pathLength(ps.slice(0, 2)) <= transitionLength({ feeds }) + 1e-6 ||
              ps[1].x === m.x ||
              ps[1].y === m.y,
          )
          for (let k = 2; k < ps.length; k++) {
            const a = ps[k - 1],
              b = ps[k]
            assert.ok(a.x === b.x || a.y === b.y)
            if (a.x === b.x && a.y < 165 && b.y > 165) grid.push(a.x)
          }
        }
      }
      const positions = [...new Set(grid)].sort((a, b) => a - b)
      assert.ok(positions.length >= 4)
      assert.ok(
        positions.slice(1).every((x, i) => x - positions[i] >= (feeds.outerSpacing ?? 8) - 1e-6),
      )
      assert.ok(Math.abs(r.row.total - r.loops.reduce((n, l) => n + l.total, 0)) < 1e-6)
      const locked = readPlan(JSON.parse(JSON.stringify(withLock(plan, 'g', snapshot(r)))))
      assert.deepEqual(snapshot(layout(locked).r), snapshot(r))
    }
  })
}

test('automatic lead bends honor the PEX radius and survive a saved project', () => {
  const plan = {
    ...shop,
    zones: [group],
    pex: { ...defaults, radius: 3 },
    manifolds: [{ ...m, x: 282, y: 0 }],
  }
  const { r, routes } = layout(plan)
  assert.deepEqual(r.issues, [])
  const arcs = r.loops.flatMap((l) => l.curves.flatMap((c) => c.arcs))
  assert.ok(arcs.length && arcs.every((a) => a.radius === 3))
  const lock = snapshot(r)
  assert.equal(review(plan, routes, r, lock).error, '')
  const sharp = structuredClone(lock)
  delete sharp.runs.flatMap((run) => run.leads.flat()).find((p) => p.bendRadius).bendRadius
  assert.match(review(plan, routes, r, sharp).error, /minimum bend radius/)
  assert.deepEqual(
    layout(readPlan(JSON.parse(JSON.stringify(withLock(plan, 'g', lock))))).r.loops.map((l) => l.total),
    r.loops.map((l) => l.total),
  )
})

test('legacy settings stay opt-in and malformed integration settings fail import', () => {
  const legacy = { ...shop, manifolds: [{ ...m, feeds: undefined }] }
  const off = {
    ...shop,
    manifolds: [{ ...m, feeds: { integrated: false, transition: 60, outerSpacing: 6 } }],
  }
  assert.deepEqual(snapshot(layout(legacy).r), snapshot(layout(off).r))
  for (const patch of [
    { integrated: 1 },
    { transition: 0 },
    { transition: Infinity },
    { outerSpacing: 0 },
    { outerSpacing: 60 },
    { highlight: 1 },
  ])
    assert.throws(() => readPlan({ ...shop, manifolds: [{ ...m, feeds: patch }] }))
})

test('the shop needs 64 inches with 8-inch centers and a 300 ft limit, without editing the plan', () => {
  const before = structuredClone(shop)
  const steps = []
  const best = findTransition({ plan: shop, id: 'm' }, (n) => steps.push(n))
  assert.equal(best.transition, 64)
  assert.deepEqual(
    steps,
    Array.from({ length: 64 }, (_, i) => i + 1),
  )
  assert.ok(best.transition > transitionLength(m))
  assert.equal(best.count, 7)
  assert.ok(best.longest <= best.limit && best.limit === 3600)
  assert.deepEqual(best.warnings, [])
  assert.deepEqual(shop, before)
  const next = { ...shop, manifolds: [{ ...m, feeds: { ...m.feeds, transition: best.transition } }] }
  const { r, routes } = layout(next)
  assert.deepEqual(snapshot(r), snapshot(best.routes[0]))
  assert.equal(review(next, routes, r, snapshot(r)).error, '')
  assert.equal(r.row.pex.spacing, 8)
  assert.ok(!r.crowded && !r.feedConflict)
  assert.ok(layout({ ...shop, manifolds: [{ ...m, feeds: { ...m.feeds, transition: 63 } }] }).r.crowded)
})

const small = { ...room, w: 120, h: 120 }
const first = { ...small, kind: 'group', id: 'first', assignment: { target: 'm', pins: [2] } }
const connected = {
  ...m,
  x: 60,
  y: 0,
  ports: 2,
  vertical: false,
  feeds: { integrated: true, transition: 2.25, outerSpacing: 7, spacing: 2.75, radius: 12 },
}
const pair = {
  name: 'Two',
  rooms: [small, { ...small, x: 200, id: 'r2' }],
  zones: [first, { ...first, x: 200, id: 'second', assignment: { target: 'n' } }],
  manifolds: [connected, { ...connected, id: 'n', x: 260, feeds: { integrated: true, transition: 1 } }],
  pex: defaults,
  routing: 'serpentine',
}

test('preserve custom centers, fractional settings, pinned ports and an independent crowded manifold', () => {
  const before = structuredClone(pair)
  const steps = []
  const result = findTransition({ plan: pair, id: 'm' }, (n) => steps.push(n))
  assert.deepEqual(steps, [1, 2, 2.25, 3, 4])
  assert.equal(result.count, 1)
  const [a, b] = result.routes
  assert.deepEqual(a.row.ports, [2])
  assert.deepEqual(a.row.manifold.feeds, { ...connected.feeds, transition: 4 })
  assert.deepEqual(b.row.manifold, pair.manifolds[1])
  assert.ok(b.crowded && !a.crowded)
  assert.deepEqual(pair, before)
  const locked = withLock(pair, 'first', snapshot(a))
  const resultLocked = findTransition({ plan: locked, id: 'm' })
  assert.deepEqual(snapshot(resultLocked.routes[0]), snapshot(a))
})

test('a shorter layout cannot silently drop a pin on a missing second loop', () => {
  const plan = { ...pair, zones: [{ ...first, assignment: { target: 'm', pins: [0, 2] } }] }
  assert.equal(findTransition({ plan, id: 'm' }), null)
})

test('an unconnectable group on the same bank cannot disappear to produce a fit', () => {
  const plan = { ...pair, zones: [first, { ...first, x: 200, id: 'unreachable' }] }
  const steps = []
  assert.equal(
    findTransition({ plan, id: 'm' }, (n) => steps.push(n)),
    null,
  )
  assert.equal(steps.at(-1), 96)
  assert.equal(searchLimit({ ...connected, feeds: { integrated: true, transition: 123.25 } }), 123.25)
  assert.throws(() => findTransition({ plan: { ...pair, zones: [] }, id: 'm' }), /Assign/)
  assert.throws(
    () =>
      findTransition({ plan: { ...pair, manifolds: [{ ...connected, feeds: undefined }] }, id: 'm' }),
    /Enable/,
  )
})

test('automatic sizing checks through the preferred 4 ft before extending without changing spacing', () => {
  const initial = structuredClone(shop)
  const lengths = []
  const sizes = sizeTransitions(shop, (bank, n) => lengths.push([bank, n]))
  assert.deepEqual(sizes, [{ id: 'm', length: 64 }])
  assert.deepEqual(
    lengths,
    Array.from({ length: 64 }, (_, i) => [1, i + 1]),
  )
  assert.deepEqual(shop, initial)
  const saved = readPlan(JSON.parse(JSON.stringify(sizedPlan(shop, sizes))))
  assert.deepEqual(saved.manifolds[0].feeds, { integrated: true, automatic: true, transition: 64 })
  assert.equal(saved.pex.spacing, 8)
  assert.equal(layout(saved).r.loops.length, 7)
  assert.deepEqual(layout(saved).r.issues, [])
  saved.manifolds[0].feeds.outerSpacing = 5
  const next = sizeTransitions(saved)
  assert.deepEqual(next, [{ id: 'm', length: 48 }])
  assert.equal(layout(sizedPlan(saved, next)).r.loops.length, 8)
})

test('independent automatic manifolds keep pins, unused ports and locked paths', () => {
  const plan = {
    ...pair,
    manifolds: [
      ...pair.manifolds.map((m) => ({ ...m, feeds: { ...m.feeds, automatic: true } })),
      { ...m, id: 'unused', x: 640 },
    ],
  }
  const sizes = sizeTransitions(plan)
  assert.deepEqual(sizes, [
    { id: 'm', length: 4 },
    { id: 'n', length: 5 },
  ])
  const solved = sizedPlan(plan, sizes)
  const { routes } = layout(solved)
  assert.deepEqual(routes[0].row.ports, [2])
  const locked = withLock(solved, 'first', snapshot(routes[0]))
  const next = sizedPlan(locked, sizeTransitions(locked))
  assert.deepEqual(snapshot(layout(next).routes[0]), snapshot(routes[0]))
  assert.equal(next.manifolds[0].feeds.outerSpacing, 7)
  assert.equal(next.manifolds[0].feeds.radius, 12)
  assert.equal(next.manifolds[0].feeds.spacing, 2.75)
})

test('a failed bank stops at 8 ft and does not relax the radius or change its manual neighbor', () => {
  const plan = structuredClone(pair)
  plan.manifolds[1].feeds = { integrated: true, automatic: true, radius: 0, transition: 80 }
  const steps = []
  const sizes = sizeTransitions(plan, (bank, n) => steps.push([bank, n]))
  assert.deepEqual(
    steps,
    Array.from({ length: 96 }, (_, i) => [2, i + 1]),
  )
  assert.deepEqual(sizes, [{ id: 'n', length: null }])
  const result = sizedPlan(plan, sizes)
  assert.equal(result.manifolds[0], plan.manifolds[0])
  assert.equal(result.manifolds[1].feeds.radius, 0)
  assert.equal(result.manifolds[1].feeds.transition, undefined)
  assert.ok(layout(result).routes[1].crowded)
})

test('legacy settings, manual lengths and invalid automatic lengths', () => {
  assert.ok(automaticTransition(m))
  for (const feeds of [
    undefined,
    { integrated: false },
    { integrated: true, transition: 48 },
    { integrated: true, automatic: false },
    { integrated: true, automatic: false, transition: 130 },
  ]) {
    const manual = readPlan({ ...shop, manifolds: [{ ...m, feeds }] })
    assert.ok(!automaticTransition(manual.manifolds[0]))
    assert.deepEqual(sizeTransitions(manual), [])
    assert.equal(sizedPlan(manual, []), manual)
  }
  for (const patch of [{ automatic: 1 }, { automatic: true, transition: 97 }]) {
    assert.throws(() =>
      readPlan({ ...shop, manifolds: [{ ...m, feeds: { integrated: true, ...patch } }] }),
    )
  }
})

test('manual feed diagnostics measure clipped legs and interior intersections', () => {
  const manifold = { ...m, x: 0, y: 0, feeds: { spacing: 3, radius: 10 } }
  const supply = {
    port: 1,
    spacing: 8,
    leads: [
      [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
      ],
    ],
  }
  const paired = {
    port: 2,
    spacing: 8,
    leads: [
      [],
      [
        { x: 20, y: 4 },
        { x: 0, y: 0 },
      ],
    ],
  }
  const gaps = []
  const result = checkFeeds(manifold, [supply, paired], gaps)
  assert.equal(result.conflicts.size, 2)
  assert.equal(gaps.length, 1)
  assert.equal(gaps[0].required, 3)
  assert.ok(Math.abs(gaps[0].actual - 20 * Math.sin(Math.atan(0.2) / 2)) < 1e-6)
  assert.ok(gaps[0].points.every((p) => Math.hypot(p.x, p.y) >= 10 - 1e-6))
  const crossing = {
    ...paired,
    leads: [
      [],
      [
        { x: 15, y: 6 },
        { x: 15, y: -6 },
      ],
    ],
  }
  const details = []
  checkFeeds(manifold, [supply, crossing], details)
  assert.equal(details[0].actual, 0)
  assert.deepEqual(details[0].points, [
    { x: 15, y: 0 },
    { x: 15, y: 0 },
  ])
})

test('refit a crowded port 2 return without changing floor runs, bends, ports or spacing rules', () => {
  const plan = {
    ...shop,
    manifolds: [{ ...m, feeds: { integrated: true, transition: 64, automatic: false } }],
  }
  const { r, routes } = layout(plan)
  const base = startDraft(routes, r)
  const connected = assignPort(routes, base, r, 1, 2)
  const source = connected.get(r).runs[1]
  const back = source.leads[1].map((p, k) =>
    k === 3 ? { x: 105, y: 26 } : k === 1 || k === 2 ? { ...p, bendRadius: 6 } : p,
  )
  const draft = setPath(connected, r, 1, { ...source, leads: [source.leads[0], back] })
  const issues = []
  const reviewed = reviewDraft(plan, routes, base, draft, r, issues)
  assert.match(reviewed.error, /outside the connection circle/)
  const sorted = prioritizeFeeds(issues, 2, 2)
  assert.deepEqual(
    sorted.map((d) => d.kind),
    ['circle', 'grid', 'diagonal'],
  )
  const [circle, grid] = sorted
  assert.deepEqual(circle.first, { port: 3, part: 1 })
  assert.deepEqual(circle.second, { port: 2, part: 2 })
  assert.equal(circle.required, 2.5)
  assert.ok(Math.abs(circle.actual - 0.473) < 0.001)
  assert.equal(grid.required, 8)
  assert.ok(grid.actual < grid.required)
  const fit = fitFeeds(plan, routes, base, draft, r, 1)
  assert.ok(fit)
  assert.deepEqual(fit, {
    ...source,
    leads: [source.leads[0], back.map((p, k) => (k === 3 ? { x: 105, y: 22 } : p))],
  })
  assert.equal(draft.get(r).runs[1].leads[1][3].y, 26)
  const next = setPath(draft, r, 1, fit)
  assert.ok(!reviewDraft(plan, routes, base, next, r).error)
  const saved = readPlan(JSON.parse(JSON.stringify(saveDraft(plan, base, next, r, 1, false))))
  assert.deepEqual(saved.manifolds[0].feeds, plan.manifolds[0].feeds)
  const restored = snapshot(layout(saved).r)
  assert.deepEqual(restored.ports, connected.get(r).ports)
  assert.deepEqual(restored.runs[1], fit)
  const badFloor = structuredClone(draft.get(r).runs[1])
  badFloor.points[1] = { x: -5, y: -5 }
  const invalid = setPath(draft, r, 1, badFloor)
  assert.equal(fitFeeds(plan, routes, base, invalid, r, 1), undefined)
})

test('P1 can be locked separately while untouched feeds remain flagged and editable', () => {
  const plan = {
    ...shop,
    manifolds: [{ ...m, x: 63, feeds: { integrated: true, transition: 64, automatic: false } }],
  }
  const { r, routes } = layout(plan)
  const base = startDraft(routes, r)
  const source = base.get(r).runs[0]
  const move = (dx, dy) => {
    const [supply, back] = source.leads
    return setPath(base, r, 0, {
      ...source,
      leads: [supply.map((p, k) => (k === 1 ? { x: p.x + dx, y: p.y + dy } : p)), back],
    })
  }
  const draft = move(0, 1)
  const reviewPort = (d, i) => reviewDraft(plan, routes, base, d, r, [], i).error
  const details = []
  assert.match(reviewDraft(plan, routes, base, draft, r, details).error, /too close/)
  assert.ok(details.some((d) => d.second?.port === 2))
  assert.equal(reviewPort(draft, 0), '')
  assert.match(reviewPort(draft, 1), /too close/)
  assert.match(reviewPort(move(1, 0), 0), /too close/)
  assert.match(reviewPort(move(-1, 0), 0), /keep-out/)
  const editedNeighbor = setPath(draft, r, 1, { ...base.get(r).runs[1], connectionOverride: 24 })
  assert.match(reviewPort(editedNeighbor, 0), /too close/)
  assert.match(reviewPort(assignPort(routes, draft, r, 0, 2), 0), /too close/)
  const saved = readPlan(JSON.parse(JSON.stringify(saveDraft(plan, base, draft, r, 0, true))))
  assert.deepEqual(saved.zones[0].lock.fixed, [0])
  const reopened = layout(saved).r
  assert.equal(reopened.loops.length, r.loops.length)
  assert.deepEqual(reopened.loops[0].leads, draft.get(r).runs[0].leads)
  assert.ok(reopened.crowded)
  assert.ok(reopened.congested.has(reopened.loops[1].leads[1]))
  assert.ok(!reopened.congested.has(reopened.loops[0].leads[0]))
})

test('scoped checks compare selected feeds in both orders and keep neighbor-only errors out', () => {
  const manifold = { ...m, x: 0, y: 0, feeds: { radius: 10, spacing: 2.5 } }
  const leg = (y) => [
    { x: 0, y },
    { x: 40, y },
  ]
  const p1 = { port: 1, spacing: 8, leads: [leg(9)] }
  const p2 = { port: 2, spacing: 8, leads: [leg(0), leg(0).reverse()] }
  for (const loops of [
    [p1, p2],
    [p2, p1],
  ]) {
    const details = []
    assert.equal(checkFeeds(manifold, loops, details, new Set([p1])).problem, '')
    assert.equal(details.length, 0)
    assert.ok(checkFeeds(manifold, loops, details, new Set([p2])).problem)
    assert.equal(details.length, 1)
    assert.equal(details[0].actual, 0)
    assert.equal(details[0].first.port, 2)
    assert.equal(details[0].second.port, 2)
    const moved = { ...p1, leads: [leg(1)] }
    const crossing = checkFeeds(
      manifold,
      loops.map((l) => (l === p1 ? moved : l)),
      [],
      new Set([moved]),
    )
    assert.equal(crossing.conflicts.size, 3)
  }
})
