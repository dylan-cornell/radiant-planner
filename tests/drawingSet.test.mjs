import test from 'node:test'
import assert from 'node:assert/strict'
import { drawingSet, selectedSheets } from '../src/drawingSet.ts'
import { schedule, defaults } from '../src/piping.ts'
import { generateRoutes } from '../src/routes.ts'
import { coverage, loopInk } from '../src/geometry.ts'
import { allShapes, readPlan } from '../src/model.ts'
import { passes } from '../src/installation.ts'
import { initialHeat } from '../src/heatSettings.ts'
import { heating } from '../src/hydronics.ts'
import { heatUnits } from '../src/heatDisplay.ts'
const room = { id: 'room', name: 'Shop', x: -12, y: 18, w: 480, h: 240, openings: [] }
const marker = { id: 'a', name: 'West', ports: 12, vertical: false, x: 108, y: 18 }
const group = { ...room, kind: 'group', id: 'left', w: 240, assignment: { target: 'a', pins: [7, 2] } }
const plan = readPlan({
  name: 'Fixture',
  rooms: [room],
  manifolds: [marker, { ...marker, id: 'b', name: 'East', x: 348, ports: 8 }],
  zones: [group, { ...group, id: 'right', x: 228, name: 'East', assignment: { target: 'b' } }],
  routing: 'serpentine',
  pex: { ...defaults, allowance: 12 },
  heat: { ...initialHeat(), extra: 1 },
})
const circuits = schedule(plan, coverage(allShapes(plan)).usable)
const routes = generateRoutes(circuits, plan.zones, plan.routing)
const build = (rs = routes, p = plan, u = 'ft') => drawingSet(p, circuits, rs, u)
const set = build()
const by = (data, kind) => data.sheets.filter((s) => s.kind === kind)

test('installation set keeps global IDs, pinned ports and saved hydraulic targets across two manifolds', () => {
  const runs = set.job.runs
  assert.ok(runs.length >= 4)
  assert.equal(set.warnings.length, 0, set.warnings.join())
  assert.equal(runs[0].port, 7)
  assert.equal(runs[1].port, 2)
  assert.deepEqual(
    by(set, 'Schedule').flatMap((s) => s.runs),
    runs,
  )
  const headers = by(set, 'Manifolds')
  assert.deepEqual(
    headers.map((s) => s.id),
    ['M1.1', 'M1.2', 'M2'],
  )
  assert.equal(headers[0].pairs[6].run, runs[0])
  assert.equal(headers[0].pairs[0].run, undefined)
  const pairs = headers.flatMap((s) => s.pairs)
  assert.equal(pairs.length, 20)
  const design = heating(plan, routes, plan.heat, 'ft')
  for (const run of runs) {
    assert.equal(pairs.filter((p) => p.run === run).length, 1)
    const sheet = by(set, 'Loops').find((s) => s.run === run)
    assert.ok(sheet)
    assert.equal(loopInk(sheet.run.number), loopInk(run.number))
    assert.equal(
      set.targets.get(run.number),
      heatUnits('ft').flow.show(design.loops[run.number - 1].flow),
    )
  }
  assert.equal(by(set, 'Loops').at(-1).run.bank.ref, 'M2')
})
test('feed sheets measure from a single slab datum and list both leads from manifold to floor without mutating the paths', () => {
  const before = JSON.stringify(routes)
  const data = build()
  assert.equal(JSON.stringify(routes), before)
  assert.equal(data.datum.x, -12)
  assert.equal(data.datum.y, 18)
  const pts = by(data, 'Feeds').flatMap((s) => s.points)
  for (const r of data.job.runs) {
    const [supply, back] = r.loop.leads
    const expected = [supply.slice(1), back.slice(0, -1).reverse()]
    for (const [i, path] of ['Supply', 'Return'].entries()) {
      const list = pts.filter((p) => p.run === r && p.path === path)
      assert.deepEqual(
        list.map((p) => p.point),
        expected[i],
      )
      assert.equal(list.at(-1).end, true)
      assert.equal(list.filter((p) => p.end).length, 1)
      assert.equal(list[0].step, 1)
    }
  }
})
test('subset prints retain stable sheet IDs, loop and pass numbers', () => {
  const chosen = by(set, 'Loops').at(-1)
  const keep = ['M2', chosen.id]
  const excluded = new Set(set.sheets.filter((s) => !keep.includes(s.id)).map((s) => s.id))
  const printed = selectedSheets(set.sheets, excluded)
  assert.deepEqual(
    printed.map((s) => s.id),
    keep,
  )
  assert.equal(printed[1].run.number, set.job.runs.length)
  assert.deepEqual(printed[1].lines, passes(chosen.run.loop, set.job.walls))
})
test('multi-page leads and floor passes keep each numbered item exactly once', () => {
  const long = structuredClone(routes)
  const first = long[0].loops[0]
  first.bends = Array.from({ length: 65 }, (_, i) => [
    { x: 12, y: i + 42 },
    { x: 15, y: i + 42 },
  ])
  const points = Array.from({ length: 48 }, (_, i) => ({ x: 108, y: 19 + i }))
  first.leads[0].splice(1, 0, ...points)
  const d = build(long)
  const pages = by(d, 'Loops').filter((s) => s.run.number === 1)
  assert.deepEqual(
    pages.map((s) => s.id),
    ['LM1-7.1', 'LM1-7.2', 'LM1-7.3'],
  )
  assert.deepEqual(
    pages.flatMap((s) => s.lines),
    passes(first, d.job.walls),
  )
  const feeds = by(d, 'Feeds')
  assert.ok(feeds.every((s) => s.points.length <= 30))
  assert.deepEqual(
    feeds.flatMap((s) =>
      s.points.filter((p) => p.run.number === 1 && p.path === 'Supply').map((p) => p.point),
    ),
    first.leads[0].slice(1),
  )
})
test('an incomplete route cannot supply flow or lead dimensions and review notes survive partial printing', () => {
  const missing = structuredClone(routes)
  missing[0].loops[0].leads = []
  const d = build(missing)
  assert.equal(d.targets.size, 0)
  assert.ok(d.warnings.length)
  assert.ok(
    !by(d, 'Feeds')
      .flatMap((s) => s.points)
      .some((p) => p.run.number === 1),
  )
  const skip = new Set(d.sheets.map((s) => s.id))
  assert.deepEqual(selectedSheets(d.sheets, skip), [])
  skip.delete('P1')
  const result = selectedSheets(d.sheets, skip)
  assert.equal(result[1].id, 'R1')
  assert.equal(result.length, 1 + by(d, 'Review').length)
  assert.match(result.flatMap((s) => s.messages ?? []).join(' '), /Missing feed/)
})
test('draft drawings distinguish reserved ports from spare ones and do not invent connections', () => {
  const d = drawingSet(plan, circuits, undefined, 'ft')
  assert.equal(by(d, 'Loops').length, 0)
  assert.equal(by(d, 'Feeds').length, 0)
  assert.equal(by(d, 'Schedule').length, 0)
  const slots = by(d, 'Manifolds').flatMap((s) => s.pairs)
  assert.equal(slots[6].reserved, 'Shop')
  assert.equal(slots[0].reserved, undefined)
  assert.equal(slots[6].run, undefined)
  assert.ok(d.warnings.some((w) => w.includes('Show on plan')))
})
test('metric plans use L/min and geometry is identical without heat inputs', () => {
  const metric = build(routes, plan, 'm')
  assert.match(metric.targets.get(1), /L\/min$/)
  const legacy = build(routes, { ...plan, heat: undefined }, 'm')
  assert.equal(legacy.targets.size, 0)
  assert.deepEqual(
    legacy.sheets.map((s) => s.id),
    metric.sheets.map((s) => s.id),
  )
  assert.deepEqual(
    by(legacy, 'Loops').map((s) => s.lines),
    by(metric, 'Loops').map((s) => s.lines),
  )
})
