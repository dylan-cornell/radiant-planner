import test from 'node:test'
import assert from 'node:assert/strict'
import { allShapes, readPlan } from '../src/model.ts'
import { connectionRegion, coverage } from '../src/geometry.ts'
import { schedule, defaults } from '../src/piping.ts'
import { generateRoutes } from '../src/routes.ts'
import {
  emptyLog,
  extraCoil,
  installation,
  passes,
  recordRun,
  stockLength,
  fieldCSV,
} from '../src/installation.ts'

const room = { name: 'Shop', id: 'shop', x: 0, y: 0, w: 576, h: 360, openings: [] }
const west = { id: 'a', name: 'West', x: 108, y: 42, ports: 6, vertical: false }
const shop = readPlan({
  name: 'Shop',
  rooms: [room],
  manifolds: [west, { ...west, id: 'b', name: 'East', x: 456, y: 36 }],
  zones: [
    { ...room, id: 'left', kind: 'group', w: 270 },
    { ...room, id: 'right', kind: 'group', x: 270, w: 306 },
  ],
  pex: { ...defaults, spacing: 6 },
  routing: 'spiral',
  optimization: { goal: 'balance', tolerance: 10 },
})
const circuits = schedule(shop, coverage(allShapes(shop)).usable)
const routes = generateRoutes(circuits, shop.zones, shop.routing)
const restore = (log) => readPlan(JSON.parse(JSON.stringify({ ...shop, installation: log })))
const build = (log, layout = routes, u = 'ft') => installation(restore(log), circuits, layout, u)
const job = build(),
  first = job.runs[0],
  day = '2026-04-11'
const done = recordRun(job, first, first.coil, 217 * 12, day)
const target = job.scopes.find((s) => s.id === 'a')
const tested = {
  ...done,
  tests: [
    {
      scope: 'a',
      label: target.label,
      key: target.key,
      date: day,
      unit: 'psi',
      start: 30,
      end: 29,
      minutes: 30,
      result: 'Recorded',
      operator: '=field',
      notes: 'a, "note"',
    },
  ],
}

test('two-manifold shop guide follows the supply and rounded path, excluding bends', () => {
  assert.equal(job.runs.length, 12)
  assert.equal(target.count, 6)
  for (const r of job.runs) {
    assert.deepEqual(r.loop.leads[0].at(-1), r.loop.start)
    assert.deepEqual(r.loop.leads[1][0], r.loop.end)
    assert.ok(!r.blocked)
  }
  const lines = passes(first.loop, job.walls)
  assert.equal(lines.length, 27)
  assert.deepEqual(
    lines.slice(0, 2).map((p) => [p.number, p.length, p.left, p.top]),
    [
      [1, 75, 47.25, 3],
      [2, 168, 6.75, 90],
    ],
  )
})

test('offset rays ignore internal walls, stop at a recess and skip zero-length tangents', () => {
  const a = { ...room, w: 90, h: 100 },
    b = { ...room, x: 90, w: 90, h: 50 }
  const walls = connectionRegion([a, b], [], 0).floor
  const p = { x: 120, y: 30 }
  const lines = passes(
    {
      start: { x: 100, y: 20 },
      end: { x: 100, y: 40 },
      bends: [
        [{ x: 120, y: 20 }, p],
        [p, { x: 120, y: 40 }],
      ],
    },
    walls,
  )
  assert.deepEqual(
    lines.map((l) => [l.left, l.top]),
    [
      [110, 20],
      [110, 40],
    ],
  )
  const recess = connectionRegion([a, { ...b, y: 50 }], [], 0).floor
  assert.equal(
    passes({ start: { x: 100, y: 60 }, end: { x: 140, y: 60 }, bends: [] }, recess)[0].top,
    10,
  )
})

test('saved footage survives unit changes and offsets planned allocations only once', () => {
  const j = build(done, routes, 'm')
  const reel = (x) => x.coils.find((c) => c.ref === first.coil)
  assert.equal(j.completed, 1)
  assert.equal(reel(j).remaining, 783 * 12)
  assert.ok(Math.abs(reel(job).pending - reel(j).pending - first.allocation) < 1e-5)
  assert.equal(stockLength(j.log.stock, 'm'), 304.8)
  assert.equal(build({ ...emptyLog('ft'), stock: { ...done.stock, reserve: 5 } }).coils.length, 4)
  assert.equal(job.coils.length, 3)
  assert.equal(job.completed, 0)
})

test('actual coil overrides the plan and an extra coil is retained after reload', () => {
  const other = job.coils.find((c) => c.ref !== first.coil)
  const j = build(recordRun(job, first, other.ref, first.total, day))
  assert.equal(j.runs[0].coil, other.ref)
  assert.equal(j.coils.find((c) => c.ref === other.ref).used, first.total)
  const second = j.runs[1]
  const extra = extraCoil(j)
  const saved = build(recordRun(j, second, extra.ref, 2600, day))
  assert.equal(saved.coils.length, j.coils.length + 1)
  assert.equal(saved.coils.at(-1).remaining, 9400)
  assert.notEqual(extraCoil(saved).ref, extra.ref)
})

test('reject duplicate, invalid and oversized cuts and incomplete or conflicted routes', () => {
  const j = build(done)
  assert.throws(() => recordRun(j, j.runs[0], first.coil, 24, day))
  for (const amount of [0, -1, NaN, Infinity, 12001])
    assert.throws(() => recordRun(job, first, first.coil, amount, day))
  assert.throws(() => recordRun(job, first, 'C77', 24, day))
  const tiny = build({ ...emptyLog('ft'), stock: { ...done.stock, length: 5 } })
  assert.throws(() => recordRun(tiny, tiny.runs[0], 'X1', 10, day))
  for (const prop of ['blocked', 'tight', 'over', 'feedConflict']) {
    const changed = structuredClone(routes)
    if (prop === 'feedConflict') changed[0].feedConflict = true
    else changed[0].loops[0][prop] = true
    const revised = build(undefined, changed)
    assert.throws(() => recordRun(revised, revised.runs[0], first.coil, 24, day))
  }
})

test('records follow renumbered paths, and route changes retire only affected records', () => {
  const reordered = build(tested, routes.toReversed())
  assert.equal(reordered.completed, 1)
  assert.equal(reordered.runs.find((r) => r.installed).number, 7)
  assert.equal(reordered.tests[0].previous, false)
  for (const edit of ['feed', 'floor', 'port', 'other bank']) {
    const changed = structuredClone(routes)
    const loop = changed[edit === 'other bank' ? 1 : 0].loops[0]
    if (edit === 'port') loop.port = 42
    else if (edit === 'feed') loop.leads[0][0].x += 3
    else loop.points[1].y += 4
    const j = build(tested, changed)
    assert.equal(j.stale.length, edit === 'other bank' ? 0 : 1)
    assert.equal(j.tests[0].previous, edit !== 'other bank')
    assert.equal(j.coils.find((c) => c.ref === first.coil).remaining, 783 * 12)
  }
  const hidden = installation(restore(tested), circuits, undefined, 'ft')
  assert.equal(hidden.completed, 0)
  assert.equal(hidden.stale.length, 1)
  assert.equal(build(hidden.log).completed, 1)
})

test('exported logs escape project content and flag previous layouts', () => {
  const csv = fieldCSV(build(tested, []), 'ft')
  assert.ok(csv.includes('"217","","Previous layout"'))
  assert.ok(csv.includes(`"'=field","a, ""note""","Previous"`))
  assert.ok(fieldCSV(build(tested), 'm').includes('"66.142"'))
})

test('import accepts old plans and rejects corrupt completion and pressure records', () => {
  assert.equal(restore(undefined).installation, undefined)
  for (const log of [
    null,
    {},
    { ...done, done: [...done.done, ...done.done] },
    { ...done, stock: { ...done.stock, reserve: -1 } },
    { ...done, done: [{ ...done.done[0], used: -1 }] },
    ...[
      { date: '2026-02-31' },
      { minutes: 0 },
      { unit: 'bad' },
      { start: -1 },
      { result: 'unknown' },
    ].map((t) => ({ ...tested, tests: [{ ...tested.tests[0], ...t }] })),
  ]) {
    assert.throws(() => restore(log))
  }
})
