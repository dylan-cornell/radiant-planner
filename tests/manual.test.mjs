import { feedConflict } from '../src/crossings.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { editPath, jog, review, slide, snapshot, withLock } from '../src/manual.ts'
import { coverage } from '../src/geometry.ts'
import { suggestGroups } from '../src/grouping.ts'
import { readPlan } from '../src/model.ts'
import { defaults, schedule, withoutManifold } from '../src/piping.ts'
import { generateRoutes } from '../src/routes.ts'

const room = { x: 0, y: 0, w: 576, h: 360, id: 'floor', name: 'Shop', openings: [] }
const g = { ...room, kind: 'group', id: 'west', w: 282 }
const m = { x: 108, y: 42, ports: 6, vertical: false, id: 'M1', name: 'West' }
const plan = {
  name: 'Two manifolds',
  rooms: [room],
  zones: [g, { ...g, id: 'east', x: 282, w: 294 }],
  manifolds: [m, { ...m, id: 'M2', x: 456, y: 36 }],
  pex: { ...defaults, spacing: 6 },
  routing: 'spiral',
}
const run = (p) => generateRoutes(schedule(p, coverage(p.zones).usable), p.zones, p.routing)
const routes = run(plan)
const original = snapshot(routes[0])
const source = original.runs[0]
const moved = slide(source.points, 0, { x: 0, y: 1 })
const edited = { ...original, runs: [editPath(source, 0, moved), ...original.runs.slice(1)] }
const fixed = withLock(plan, g.id, edited)
const load = (p) => readPlan(JSON.parse(JSON.stringify(p)))

test('a moved pass updates connected endpoints and lengths without changing adjacent loops', () => {
  const { loops, error } = review(plan, routes, routes[0], edited)
  assert.equal(error, '')
  assert.notEqual(loops[0].d, routes[0].loops[0].d)
  assert.notEqual(loops[0].total, routes[0].loops[0].total)
  assert.equal(loops[0].leads[0].at(-1), loops[0].start)
  assert.deepEqual(loops[1].d, routes[0].loops[1].d)
  assert.equal(loops[0].minRadius, 3)
  assert.equal(source.points[0].y, moved[0].y - 1)
})

test('saved locks preserve paths, pattern and ports while unlocked groups regenerate', () => {
  const before = run(fixed)
  const p = load({ ...fixed, routing: 'serpentine', pex: { ...plan.pex, allowance: 12 } })
  const after = run(p)
  assert.equal(after[0].pattern, 'spiral')
  assert.deepEqual(after[0].row.ports, [1, 2, 3, 4, 5, 6])
  assert.deepEqual(
    after[0].loops.map((l) => l.d),
    before[0].loops.map((l) => l.d),
  )
  assert.equal(after[0].loops[0].total, before[0].loops[0].total + 24)
  assert.equal(after[1].pattern, 'serpentine')
  assert.notEqual(after[1].loops[0].d, before[1].loops[0].d)
  const unlocked = run(withLock(p, g.id))
  assert.equal(unlocked[0].pattern, 'serpentine')
  assert.equal(unlocked[0].loops[0].d, run({ ...plan, routing: 'serpentine' })[0].loops[0].d)
})

test('replacement grouping leaves locked groups intact', () => {
  const { proposed, added } = suggestGroups(fixed, { replace: true, split: true })
  assert.equal(proposed.zones[0], fixed.zones[0])
  assert.ok(added.length)
  assert.deepEqual(run(proposed)[0].loops[0].points, moved)
})

test('a moved or missing manifold, reduced capacity or a new keep-out suspends a saved lock', () => {
  const point = source.points[1]
  for (const next of [
    { ...fixed, manifolds: [{ ...m, x: 120 }, plan.manifolds[1]] },
    withoutManifold(fixed, m.id),
    { ...fixed, manifolds: [{ ...m, ports: 5 }, plan.manifolds[1]] },
    {
      ...fixed,
      zones: [
        ...fixed.zones,
        {
          ...room,
          id: 'hole',
          kind: 'keepout',
          x: point.x - 1,
          y: point.y - 1,
          w: 3,
          h: 3,
          clearance: 1,
        },
      ],
    },
  ]) {
    const route = run(load(next))[0]
    assert.equal(route.loops.length, 0)
    assert.match(route.issues.join(' '), /unlock/i)
    assert.deepEqual(route.row.group.lock, edited)
    assert.equal(route.row.total, null)
  }
  assert.deepEqual(run(load(fixed))[0].loops[0].points, moved)
})

test('a lock takes priority over new manual port pins', () => {
  const p = {
    ...fixed,
    requireContact: false,
    zones: [fixed.zones[0], { ...fixed.zones[1], assignment: { target: m.id, pins: [2] } }],
  }
  const s = schedule(p, coverage(p.zones).usable)
  assert.equal(s.banks.get(m.id)[1].group.id, g.id)
  assert.match(s.groups[1].warning, /unavailable/)
})

test('floor-only drafts support jogs, crossings and keep-out checks along whole segments', () => {
  const p = { name: 'Draft', rooms: [room], zones: [{ ...g, w: 120, h: 60 }], routing: 'serpentine' }
  const list = run(p)
  const check = (points) =>
    review(p, list, list[0], { ...snapshot(list[0]), runs: [{ points, leads: [] }] })
  const pts = [
    { x: 4, y: 10 },
    { x: 116, y: 10 },
    { x: 116, y: 34 },
    { x: 4, y: 34 },
  ]
  const offset = jog(pts, 0, 8)
  assert.equal(check(offset).error, '')
  assert.equal(check(offset).loops[0].minRadius, 4)
  assert.match(check(jog(pts, 0, 30)).error, /crosses itself/)
  assert.match(check(slide(pts, 0, { x: 0, y: -20 })).error, /leaves/)
  const withHole = {
    ...p,
    zones: [
      ...p.zones,
      { ...room, kind: 'keepout', id: 'hole', x: 59, y: 12, w: 2, h: 8, clearance: 4 },
    ],
  }
  assert.match(
    review(withHole, list, list[0], { ...snapshot(list[0]), runs: [{ points: pts, leads: [] }] }).error,
    /keep-out/,
  )
})

test('a feed can be adjusted but cannot cross another feed, overlap it or cross a pass', () => {
  const [origin, corner, turn, end] = source.leads[0]
  function check(path) {
    const lock = { ...original, runs: [editPath(source, 1, path), ...original.runs.slice(1)] }
    return review(plan, routes, routes[0], lock)
  }
  const changed = check([origin, corner, { x: corner.x + 0.5, y: (corner.y + turn.y) / 2 }, turn, end])
  assert.equal(changed.error, '')
  assert.ok(changed.loops[0].travel > routes[0].loops[0].travel)
  assert.match(check([origin, { x: 40, y: 60 }, end]).error, /cross/)
  const line = [
    { x: 0, y: 0 },
    { x: 0, y: 10 },
  ]
  assert.equal(
    feedConflict(line, [
      { x: 0, y: 0 },
      { x: 1, y: 10 },
    ]),
    false,
  )
  assert.equal(
    feedConflict(line, [
      { x: 0, y: 0 },
      { x: 0, y: 5 },
    ]),
    true,
  )
  assert.equal(
    feedConflict(line, [
      { x: -1, y: 5 },
      { x: 1, y: 5 },
    ]),
    true,
  )
})

test('floor bend and length checks follow the current PEX settings on locked plans', () => {
  const tight = run({ ...fixed, pex: { ...plan.pex, radius: 4 } })
  assert.match(tight[0].issues.join(' '), /minimum radius/)
  assert.match(review(fixed, tight, tight[0], edited).error, /minimum radius/)
  const short = run({ ...fixed, pex: { ...plan.pex, limit: 600 } })
  assert.ok(short[0].loops.every((l) => l.over))
  assert.match(review(fixed, short, short[0], edited).error, /length limit/)
  assert.throws(() => load({ ...plan, pex: { ...plan.pex, radius: -1 } }))
})

test('project reader rejects malformed route coordinates and duplicate locked ports', () => {
  for (const patch of [
    { runs: [] },
    { spacing: -1 },
    { pattern: 'other' },
    { ports: [1, 1, 3, 4, 5, 6] },
    {
      runs: [
        { ...source, points: [{ x: 1, y: NaN }, ...source.points.slice(1)] },
        ...edited.runs.slice(1),
      ],
    },
    { runs: [{ ...source, leads: [] }, ...edited.runs.slice(1)] },
  ]) {
    assert.throws(() => load(withLock(plan, g.id, { ...edited, ...patch })))
  }
  assert.throws(() => load({ ...plan, rooms: [{ ...room, lock: edited }] }))
})

test('automatic feed conflicts are flagged before editing or locking an island layout', () => {
  const group = { ...g, w: 240, h: 216 }
  const island = { ...group, id: 'island', kind: 'keepout', x: 96, y: 80, w: 48, h: 56, clearance: 6 }
  const next = { ...plan, zones: [group, island], manifolds: [{ ...m, x: 0, y: 0 }], pex: defaults }
  const draft = run(next)
  assert.equal(draft[0].feedConflict, true)
  assert.match(review(next, draft, draft[0], snapshot(draft[0])).error, /feeds cross or overlap/)
})
