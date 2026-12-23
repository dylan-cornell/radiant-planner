import test from 'node:test'
import assert from 'node:assert/strict'
import { leadGeometry, leadPath, roundLeads } from '../src/leadBends.ts'
import { editPath, review, snapshot, validLock, withLock } from '../src/manual.ts'
import { readPlan } from '../src/model.ts'
import { coverage } from '../src/geometry.ts'
import { schedule, defaults } from '../src/piping.ts'
import { generateRoutes } from '../src/routes.ts'
import { drawingSet } from '../src/drawingSet.ts'
import { drawing } from '../src/dxf.ts'
import { connectPort } from '../src/ports.ts'

const point = (x, y) => ({ x, y })
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + ' != ' + b)
const bank = { id: 'm', name: 'West', ports: 10, x: 40, y: 12, vertical: false }
const port = point(31, 12)
const points = [point(10, 40), point(10, 100), point(100, 100), point(100, 40)]
const run = {
  points,
  toPort: true,
  leads: [
    [port, point(31, 40), points[0]],
    [points[3], point(65, 40), point(65, 12), port],
  ],
}
const room = { id: 'r', name: 'Shop', x: 0, y: 0, w: 120, h: 120, openings: [] }
const lock = { manifold: 'm', ports: [1], spacing: 10, pattern: 'serpentine', runs: [run] }
const plan = {
  name: 'Rounded leads',
  manifolds: [bank],
  rooms: [room],
  zones: [{ ...room, kind: 'group', id: 'g', lock }],
  routing: 'serpentine',
  pex: { ...defaults, spacing: 10, radius: 4 },
}
const rounded = roundLeads(run, 6, 4)
const curved = { ...lock, runs: [rounded.run] }
const allocation = (p) => schedule(p, coverage(p.zones).usable)
const routes = (p) => generateRoutes(allocation(p), p.zones, p.routing)
const base = routes(plan)
const verify = (next, p = plan) => review(p, base, base[0], next)

test('quarter circles use tangent points, true length, and both arc directions', () => {
  const result = verify(curved)
  assert.equal(result.error, '')
  const [l] = result.loops
  const [s, r] = l.curves
  assert.deepEqual(s.vertices, [port, point(31, 34), point(25, 40), points[0]])
  near(s.length, 49 - 12 + 3 * Math.PI)
  near(r.length, 97 - 24 + 6 * Math.PI)
  near(l.total, base[0].loops[0].total - 36 + 9 * Math.PI)
  assert.equal(s.trace.at(-1), l.start)
  assert.equal(r.trace[0], l.end)
  for (const p of s.trace.slice(1, -1)) near(Math.hypot(p.x - 25, p.y - 34), 6)
  assert.match(leadPath(s), /A6 6 0 0 1 25,40/)
  assert.match(leadPath(r), /A6 6 0 0 0/)
  assert.equal(rounded.changed, 3)
  assert.equal(run.leads[0][1].bendRadius, undefined)
})

test('angled and adjoining turns keep tangency and cannot overbook a shared leg', () => {
  const diag = leadGeometry([point(0, 0), { ...point(20, 0), bendRadius: 5 }, point(30, 10)], 3)
  near(diag.arcs[0].trim, 5 * Math.tan(Math.PI / 8))
  near(diag.length, 20 + Math.sqrt(200) - 10 * Math.tan(Math.PI / 8) + (5 * Math.PI) / 4)
  const u = { points, leads: [[point(0, 0), point(10, 0), point(10, 10), point(0, 10)]] }
  const exact = leadGeometry(roundLeads(u, 5, 4).run.leads[0], 4)
  assert.equal(exact.arcs[0].to, exact.arcs[1].from)
  near(exact.length, 10 + 5 * Math.PI)
  const partial = roundLeads(u, 6, 4)
  assert.equal(partial.changed, 1)
  assert.equal(partial.skipped, 1)
  assert.match(partial.error, /straight pipe/)
  const bad = roundLeads(run, 3, 4)
  assert.equal(bad.run, run)
  assert.match(bad.error, /minimum/)
  const line = { points, leads: [[point(0, 0), point(2, 0), point(10, 0)]] }
  assert.equal(roundLeads(line, 4, 0).changed, 0)
})

test('round all preserves single edits and port moves preserve editable control points', () => {
  const one = roundLeads(run, 7, 4, { lead: 1, index: 1 })
  assert.equal(one.changed, 1)
  assert.equal(one.run.leads[0], run.leads[0])
  const both = roundLeads(one.run, 6, 4)
  assert.equal(both.changed, 2)
  assert.equal(both.run.leads[1][1].bendRadius, 7)
  const moved = connectPort(both.run, bank, 2, true)
  assert.equal(moved.leads[1][1].bendRadius, 7)
  const path = moved.leads[0].slice()
  path[1] = { ...path[1], x: 12 }
  const problem = verify({ ...lock, runs: [editPath(moved, 1, path)], ports: [2] })
  assert.match(problem.error, /straight pipe/)
})

test('only the rounded path is checked for exclusions and feed crossings', () => {
  const check = (x, y) => ({
    ...plan,
    zones: [
      ...plan.zones,
      { ...room, id: 'block', kind: 'keepout', x, y, w: 0.5, h: 0.5, clearance: 0 },
    ],
  })
  const obstacle = check(29, 38)
  assert.equal(verify(lock, obstacle).error, '')
  assert.match(verify(curved, obstacle).error, /keep-out/)
  const clear = check(30.8, 39.8)
  assert.match(verify(lock, clear).error, /keep-out/)
  assert.equal(verify(curved, clear).error, '')
  const other = { loops: [{ points: [point(28, 39), point(30, 39)], bends: [], leads: [] }], row: {} }
  assert.equal(review(plan, [...base, other], base[0], lock).error, '')
  assert.match(review(plan, [...base, other], base[0], curved).error, /crosses/)
})

test('reopened projects, schedules, feed sheets and DXF retain radii without exporting sampled waypoints', () => {
  const p = readPlan(JSON.parse(JSON.stringify(withLock(plan, 'g', curved))))
  const rs = routes(p)
  assert.deepEqual(snapshot(rs[0]), curved)
  const data = drawingSet(p, allocation(p), rs, 'ft')
  const [r] = data.job.report.runs
  near(r.supply, 49 - 12 + 3 * Math.PI)
  near(r.back, 97 - 24 + 6 * Math.PI)
  const list = data.sheets.filter((s) => s.kind === 'Feeds').flatMap((s) => s.points)
  assert.equal(list.length, 10)
  assert.deepEqual(
    list.filter((p) => p.radius).map((p) => p.radius),
    [6, 6, 6],
  )
  assert.deepEqual(
    list.filter((p) => p.radius).map((p) => p.point),
    [point(31, 34), point(59, 12), point(65, 34)],
  )
  const cad = drawing(p, rs, 'ft').split('LWPOLYLINE')
  const lead = (layer) => cad.find((row) => row.includes('\r\n8\r\n' + layer + '\r\n'))
  assert.match(lead('SUPPLY'), /\r\n42\r\n-0\.41421/)
  assert.match(lead('RETURN'), /\r\n42\r\n0\.41421/)
  assert.equal(lead('RETURN').split('\r\n42\r\n').length, 3)
})

test('malformed or newly undersized radii cannot bypass the saved plan checks', () => {
  for (const r of [-3, 0, NaN, Infinity, '3', 49]) {
    const copy = structuredClone(curved)
    copy.runs[0].leads[1][1].bendRadius = r
    assert.equal(validLock(copy), false)
  }
  const detached = structuredClone(curved)
  detached.runs[0].leads[0][0].bendRadius = 5
  assert.equal(validLock(detached), false)
  const p = withLock({ ...plan, pex: { ...plan.pex, radius: 7 } }, 'g', curved)
  assert.match(routes(p)[0].issues.join(' '), /PEX minimum/)
})
