import test from 'node:test'
import assert from 'node:assert/strict'
import { pathLength } from '../src/connections.ts'
import { coverage } from '../src/geometry.ts'
import { editPath, slide, snapshot, withLock } from '../src/manual.ts'
import { allShapes } from '../src/model.ts'
import { schedule, defaults } from '../src/piping.ts'
import { generateRoutes } from '../src/routes.ts'
import { takeoff, pack, materialCSV, scheduleCSV, unitLength } from '../src/report.ts'

const room = { x: 0, y: 0, w: 576, h: 360, id: 'shop', name: 'Shop', openings: [] }
const west = { ...room, id: 'west', kind: 'group', w: 282, name: 'Shop group 1' }
const east = { ...west, id: 'east', x: 282, w: 294, name: 'Shop group 2' }
const manifold = { id: 'a', name: 'West', x: 108, y: 42, ports: 6, vertical: false }
const shop = {
  name: 'Accessory Building',
  rooms: [room],
  zones: [west, east],
  manifolds: [manifold, { ...manifold, id: 'b', name: 'East', x: 456, y: 36 }],
  pex: { ...defaults, spacing: 6 },
  routing: 'spiral',
}
function layout(plan) {
  const circuits = schedule(plan, coverage(allShapes(plan)).usable)
  const routes = plan.routing ? generateRoutes(circuits, plan.zones, plan.routing) : undefined
  return [plan, circuits, routes]
}
const example = layout(shop)
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b)

for (const routing of ['spiral', 'serpentine']) {
  test(routing + ' report measures floor, both feeds and two end allowances in drawing order', () => {
    const plan = { ...shop, pex: { ...shop.pex, allowance: 12 }, routing }
    const model = layout(plan)
    const report = takeoff(...model, 'ft', 1000, 5)
    assert.equal(report.connected, 12)
    assert.deepEqual(report.warnings, [])
    assert.deepEqual(
      report.manifolds.map((m) => [m.ref, m.used, m.connected, m.area / 144]),
      [
        ['M1', 6, 6, 705],
        ['M2', 6, 6, 735],
      ],
    )
    const loops = model[2].flatMap((route) => route.loops)
    for (const [i, r] of report.runs.entries()) {
      const l = loops[i]
      assert.equal(r.number, i + 1)
      assert.equal(r.port, l.port)
      assert.equal(r.pattern, routing)
      assert.equal(r.extra, 24)
      close(r.supply, pathLength(l.leads[0]))
      close(r.back, pathLength(l.leads[1]))
      close(r.total, l.floor + r.supply + r.back + 24)
    }
    close(
      report.total,
      loops.reduce((sum, l) => sum + l.total, 0),
    )
    assert.ok(report.required >= report.total * 1.05)
    const [m] = report.materials
    close(m.floor + m.travel + m.extra, report.total)
    close(
      m.reels.reduce((n, r) => n + r.used, 0),
      report.required,
    )
    const seen = new Set()
    for (const reel of m.reels) {
      assert.ok(reel.used <= 12000 + 1e-6)
      close(reel.remaining + reel.used, 12000)
      for (const cut of reel.cuts) {
        assert.equal(report.assignments.get(cut.number), reel.ref)
        assert.ok(!seen.has(cut.number))
        seen.add(cut.number)
        const spare = cut.length - report.runs[cut.number - 1].total * 1.05
        assert.ok(spare >= -1e-6 && spare < 0.120001)
      }
    }
    assert.equal(seen.size, 12)
  })
}

test('coil packing rounds up each allocation, never splices a loop, and flags oversize stock including reserve', () => {
  const cuts = [5.001, 4.999, 4.99, 11].map((length, i) => ({ number: i + 1, length }))
  const { coils, oversize } = pack(cuts, 10, 0, 0.01)
  assert.deepEqual(
    coils.map((c) => c.used),
    [10, 5],
  )
  assert.deepEqual(
    coils[0].cuts.map((c) => c.number),
    [1, 3],
  )
  assert.deepEqual(oversize, [cuts[3]])
  const short = takeoff(...example, 'ft', 300, 50)
  const base = takeoff(...example, 'ft', 1000, 0)
  assert.equal(base.coilCount, 3)
  assert.equal(takeoff(...example, 'ft', 1000, 5).coilCount, 3)
  assert.equal(takeoff(...example, 'ft', 1000, 10).coilCount, 4)
  assert.equal(short.total, base.total)
  assert.equal(short.coilCount, 0)
  assert.equal(short.assignments.size, 0)
  assert.equal(short.materials[0].oversize.length, 12)
  assert.ok(short.materials[0].oversize.every((c) => c.length > 3600))
  assert.match(materialCSV(short), /Longer coil required/)
  assert.match(scheduleCSV(short), /Too long/)
})

test('locked edits retain their measured paths, original spacing and pattern', () => {
  const lock = snapshot(example[2][0])
  const source = lock.runs[0]
  const moved = editPath(source, 0, slide(source.points, 0, { x: 0, y: 1 }))
  const plan = withLock({ ...shop, routing: 'serpentine', pex: { ...shop.pex, spacing: 9 } }, west.id, {
    ...lock,
    runs: [moved, ...lock.runs.slice(1)],
  })
  const report = takeoff(...layout(plan), 'ft', 1000, 0)
  const run = report.runs[0]
  assert.notEqual(run.total, example[2][0].loops[0].total)
  assert.equal(run.pattern, 'spiral')
  assert.equal(run.spacing, 6)
  assert.equal(run.port, 1)
  assert.match(scheduleCSV(report), /"spiral","Yes"/)
  assert.match(report.warnings.join(' '), /Spacing changed/)
})

test('separate coil inventory per tubing size and CSVs in metric units with safe names', () => {
  const assignment = { pex: { ...shop.pex, size: '16 mm' } }
  const plan = { ...shop, zones: [west, { ...east, name: '=SUM(1,2)"', assignment }] }
  const report = takeoff(...layout(plan), 'm', 300, 0)
  assert.equal(report.materials.length, 2)
  for (const m of report.materials) {
    assert.equal(m.cuts.length, 6)
    for (const reel of m.reels)
      for (const c of reel.cuts) {
        assert.equal(report.runs[c.number - 1].pex.size, m.size)
        const meters = unitLength(c.length, 'm')
        close(meters * 100, Math.round(meters * 100))
      }
  }
  const csv = scheduleCSV(report)
  assert.equal(csv.split('\r\n').filter(Boolean).length, 13)
  assert.ok(csv.includes('"\'=SUM(1,2)"""'))
  assert.match(csv, /Spacing \(mm\)/)
  assert.match(csv, /Total \(m\)/)
  assert.match(csv, /"16 mm","152.4"/)
  assert.match(materialCSV(report), /"Manifold connections","16 mm","12","ends"/)
})

test('unconnected runs stay visible with no coil, no fabricated total and a partial estimate', () => {
  const plan = { ...shop, zones: [west, { ...east, assignment: { target: null } }] }
  const report = takeoff(...layout(plan), 'ft', 1000, 0)
  assert.equal(report.connected, 6)
  assert.ok(report.incomplete)
  assert.ok(report.runs.length > 6)
  for (const r of report.runs.slice(6)) {
    assert.equal(r.status, 'Unassigned')
    assert.equal(r.total, null)
    assert.equal(r.supply, null)
    assert.equal(report.assignments.has(r.number), false)
  }
  assert.equal(report.materials[0].cuts.length, 6)
  assert.match(materialCSV(report), /No manifold assigned/)
})

test('a group with no valid route appears in warnings and is excluded from the estimate', () => {
  const plan = { ...shop, zones: [west, { ...east, assignment: { target: 'a' } }] }
  const report = takeoff(...layout(plan), 'ft', 1000, 0)
  assert.ok(report.incomplete)
  assert.equal(report.connected, 6)
  assert.equal(report.runs.length, 6)
  assert.match(report.warnings.join(' '), /Shop group 2/)
})

test('preliminary totals use group estimates without allocating coils', () => {
  const model = layout({ ...shop, routing: undefined })
  const report = takeoff(...model, 'ft', 1000, 0)
  close(
    report.total,
    model[1].groups.reduce((n, g) => n + g.total, 0),
  )
  assert.equal(report.coilCount, 0)
  assert.equal(report.runs.length, 0)
  assert.match(materialCSV(report), /Preliminary estimate/)
  for (const [length, reserve] of [
    [0, 0],
    [Infinity, 0],
    [300, -1],
    [300, 101],
    [300, NaN],
  ]) {
    assert.throws(() => takeoff(...model, 'ft', length, reserve), /coil length/)
  }
})
