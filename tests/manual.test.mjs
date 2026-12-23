import { connectPort, portHit, portPoint } from '../src/ports.ts'
import { drawingSet } from '../src/drawingSet.ts'
import { feedConflict } from '../src/crossings.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  editPath,
  jog,
  resizePass,
  review,
  slide,
  snapshot,
  trimPass,
  withLock,
} from '../src/manual.ts'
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

test('trimming either floor end reconnects the lead and persists the reviewed length', () => {
  for (const start of [true, false]) {
    const points = trimPass(source.points, start ? 0 : source.points.length - 2)
    assert.deepEqual(points, start ? source.points.slice(1) : source.points.slice(0, -1))
    const next = editPath(source, 0, points)
    assert.equal(next.leads[0].at(-1), points[0])
    assert.equal(next.leads[1][0], points.at(-1))
    assert.deepEqual(next.leads[0].slice(0, -1), source.leads[0].slice(0, -1))
    assert.deepEqual(next.leads[1].slice(1), source.leads[1].slice(1))
    const lock = { ...original, runs: [next, ...original.runs.slice(1)] }
    const { loops, error } = review(plan, routes, routes[0], lock)
    assert.equal(error, '')
    assert.ok(loops[0].floor < routes[0].loops[0].floor)
    assert.notEqual(loops[0].total, routes[0].loops[0].total)
    const saved = run(load(withLock(plan, g.id, lock)))[0]
    assert.deepEqual(saved.loops[0].points, points)
    assert.equal(saved.loops[0].total, loops[0].total)
    assert.equal(saved.loops[0].port, original.ports[0])
    assert.deepEqual(saved.loops[1].points, original.runs[1].points)
  }
})

test('a second trim that pulls a lead across floor tubing is flagged', () => {
  const once = editPath(source, 0, trimPass(source.points, 0))
  const twice = editPath(once, 0, trimPass(once.points, 0))
  const lock = { ...original, runs: [twice, ...original.runs.slice(1)] }
  assert.match(review(plan, routes, routes[0], lock).error, /feed crosses a floor run/)
})

test('trim protects interior passes and the last pass, including on floor-only runs', () => {
  assert.equal(trimPass(source.points, 1), source.points)
  const points = source.points.slice(0, 3)
  const shortened = editPath({ points, leads: [] }, 0, trimPass(points, 0))
  assert.equal(shortened.points.length, 2)
  assert.deepEqual(shortened.leads, [])
  assert.equal(trimPass(shortened.points, 0), shortened.points)
})

test('endpoint drags project onto rotated pipe, snap to the edit step and cannot reverse a pass', () => {
  const points = [
    { x: 0, y: 0 },
    { x: 6, y: 8 },
    { x: 16, y: 8 },
  ]
  assert.equal(resizePass(points, 'start', { x: -8, y: 6 }, 1), points)
  const next = resizePass(points, 'start', { x: 3.1, y: 4 }, 1)
  assert.deepEqual(next, [{ x: 3, y: 4 }, ...points.slice(1)])
  assert.equal(resizePass(points, 'end', { x: -40, y: 7 }, 1)[2].x, 7)
  assert.deepEqual(resizePass(points, 'end', { x: 3.9, y: 2 }, 1)[2], { x: 20, y: 8 })
  const step = 10 / 25.4
  assert.equal(resizePass(points, 'end', { x: -0.75, y: 0 }, step)[2].x, 16 - 2 * step)
  assert.deepEqual(points[0], { x: 0, y: 0 })
})

test('trimming onto an existing lead bend keeps the port and avoids zero-length segments', () => {
  const points = source.points.slice(0, 4)
  const port = portPoint(m, 1)
  const leads = [
    [port, points[1], points[0]],
    [points[3], points[2], port],
  ]
  const trimmed = editPath({ points, leads, toPort: true }, 0, trimPass(points, 0))
  const both = editPath(trimmed, 0, trimPass(trimmed.points, 1))
  assert.deepEqual(both.leads, [
    [port, points[1]],
    [points[2], port],
  ])
  assert.equal(both.toPort, true)
  assert.equal(leads[0].length, 3)
})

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

test('numbered takeoffs use the manifold orientation, count and specified port spacing', () => {
  assert.deepEqual(portPoint(m, 1), { x: 103, y: 42 })
  assert.deepEqual(portPoint(m, 6), { x: 113, y: 42 })
  assert.deepEqual(portPoint({ ...m, vertical: true, portPitch: 1.5 }, 2), { x: 108, y: 39.75 })
  assert.deepEqual(portPoint({ ...m, ports: 5 }, 3), { x: 108, y: 42 })
  for (const portPitch of [0, -1, Infinity, '2', null]) {
    assert.throws(() => readPlan({ ...plan, manifolds: [{ ...m, portPitch }] }))
  }
})

test('a manual port connection updates both lead lengths, survives reload and reaches the feed sheet', () => {
  const connected = connectPort(source, m, 1, true)
  const lock = { ...original, runs: [connected, ...original.runs.slice(1)] }
  const { error, loops } = review(plan, routes, routes[0], lock)
  assert.equal(error, '')
  assert.notEqual(loops[0].total, routes[0].loops[0].total)
  assert.deepEqual(loops[0].leads[0][0], portPoint(m, 1))
  assert.deepEqual(loops[0].leads[1].at(-1), portPoint(m, 1))
  assert.deepEqual(loops[0].points, source.points)
  const saved = load(withLock(plan, g.id, lock))
  const after = run(saved)
  assert.deepEqual(snapshot(after[0]), lock)
  assert.equal(after[0].loops[0].total, loops[0].total)
  const set = drawingSet(saved, schedule(saved, coverage(saved.zones).usable), after, 'ft')
  const starts = set.sheets
    .filter((s) => s.kind === 'Feeds')
    .flatMap((s) => s.points)
    .filter((p) => p.step === 0)
  assert.deepEqual(
    starts.map((p) => p.path),
    ['Supply', 'Return'],
  )
  for (const p of starts) assert.deepEqual(p.point, portPoint(m, 1))
  assert.deepEqual(
    connectPort(connected, m, 1, false).leads,
    source.leads.map((ps) => ps.map(({ x, y }) => ({ x, y }))),
  )
  const partial = load(withLock(plan, g.id, { ...lock, fixed: [0] }))
  assert.deepEqual(run(partial)[0].loops[0].leads, connected.leads)
})

test('an assigned port must remain attached and respect the floor and crossing checks', () => {
  const first = connectPort(source, m, 1, true)
  const lock = { ...original, runs: [first, ...original.runs.slice(1)] }
  for (const change of [{ vertical: true }, { portPitch: 1.5 }, { ports: 7 }]) {
    const edited = {
      ...withLock(plan, g.id, lock),
      manifolds: [{ ...m, ...change }, plan.manifolds[1]],
    }
    assert.match(run(load(edited))[0].issues.join(' '), /port moved/)
  }
  const bad = { ...first, leads: [first.leads[0], source.leads[1]] }
  assert.match(
    review(plan, routes, routes[0], { ...lock, runs: [bad, ...lock.runs.slice(1)] }).error,
    /port moved/,
  )
  const stretched = { ...m, portPitch: 48 }
  const outside = connectPort(source, stretched, 1, true)
  assert.ok(
    review({ ...plan, manifolds: [stretched] }, routes, routes[0], {
      ...lock,
      runs: [outside, ...lock.runs.slice(1)],
    }).error,
  )
  const crossed = editPath(first, 1, [first.leads[0][0], { x: 26, y: 120 }, ...first.leads[0].slice(1)])
  assert.match(
    review(plan, routes, routes[0], { ...lock, runs: [crossed, ...lock.runs.slice(1)] }).error,
    /cross/,
  )
  assert.throws(() =>
    load(withLock(plan, g.id, { ...lock, runs: [{ ...first, toPort: 'yes' }, ...lock.runs.slice(1)] })),
  )
})

test('a ten-port header distinguishes port 1, its neighbor and the center at touch and mouse zoom', () => {
  for (const vertical of [false, true]) {
    const bank = { ...m, vertical, ports: 10 }
    const first = portPoint(bank, 1)
    assert.deepEqual(first, vertical ? { x: 108, y: 33 } : { x: 99, y: 42 })
    for (const touch of [false, true]) {
      for (const scale of [12, 22, 50]) {
        assert.equal(portHit(bank, 1, first, scale, touch), 'port')
        assert.equal(portHit(bank, 1, bank, scale, touch), 'center')
        assert.equal(portHit(bank, 1, portPoint(bank, 2), scale, touch), undefined)
        assert.equal(portHit(bank, 5, bank, scale, touch), 'center')
        assert.equal(portHit(bank, 5, portPoint(bank, 5), scale, touch), 'port')
      }
    }
  }
  assert.equal(portHit({ ...m, ports: 9 }, 5, m, 22, true), 'port')
})

test('snapping a bend to a port trims only the selected bend and preserves both floor ends', () => {
  const bank = { ...m, ports: 10 }
  const p = portPoint(bank, 1)
  const [supply, back] = source.leads
  const direct = connectPort(source, bank, 1, true)
  assert.deepEqual(direct.leads, [
    [p, ...supply.slice(1)],
    [...back.slice(0, -1), p],
  ])
  const moved = connectPort(source, bank, 1, true, 1)
  assert.deepEqual(moved.leads, [[p, ...supply.slice(2)], direct.leads[1]])
  const returning = connectPort(source, bank, 1, true, 2)
  assert.deepEqual(returning.leads, [direct.leads[0], [...back.slice(0, -2), p]])
  const exact = editPath(source, 1, [supply[0], p, ...supply.slice(2)])
  assert.deepEqual(connectPort(exact, bank, 1, true), moved)
  const short = {
    ...source,
    leads: [
      [supply[0], supply.at(-1)],
      [back[0], back.at(-1)],
    ],
  }
  for (const part of [1, 2]) {
    const trimmed = connectPort(short, bank, 1, true, part)
    assert.deepEqual(trimmed.leads, [
      [p, supply.at(-1)],
      [back[0], p],
    ])
  }
})
