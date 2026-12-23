import test from 'node:test'
import assert from 'node:assert/strict'
import { checkFeeds, gridEntry, transitionLength, innerPitch, connectionRadius } from '../src/feeds.ts'
import { readPlan } from '../src/model.ts'
import { defaults, schedule } from '../src/piping.ts'
import { coverage } from '../src/geometry.ts'
import { generateRoutes } from '../src/routes.ts'
import { review, snapshot, withLock } from '../src/manual.ts'
import { installation } from '../src/installation.ts'
import { pathLength } from '../src/connections.ts'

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
