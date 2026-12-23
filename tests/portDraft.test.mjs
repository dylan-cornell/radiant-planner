import test from 'node:test'
import assert from 'node:assert/strict'
import {
  assignPort,
  changes,
  reviewDraft,
  saveDraft,
  setPath,
  slots,
  startDraft,
} from '../src/portDraft.ts'
import { numberedPort, portPoint } from '../src/ports.ts'
import { coverage } from '../src/geometry.ts'
import { readPlan } from '../src/model.ts'
import { schedule, defaults } from '../src/piping.ts'
import { generateRoutes } from '../src/routes.ts'
import { editPath, slide } from '../src/manual.ts'
import { drawingSet } from '../src/drawingSet.ts'
import { drawing } from '../src/dxf.ts'
import { scheduleCSV, materialCSV } from '../src/report.ts'

const room = { x: 0, y: 0, w: 576, h: 360, id: 'floor', name: 'Shop', openings: [] }
const group = { ...room, kind: 'group', id: 'west', w: 282 }
const m = { x: 108, y: 42, ports: 8, vertical: false, id: 'west-bank', name: 'West' }
const plan = {
  name: 'Shop',
  rooms: [room],
  zones: [group, { ...group, id: 'east', x: 282, w: 294 }],
  manifolds: [m, { ...m, id: 'east-bank', x: 456, y: 36 }],
  pex: { ...defaults, spacing: 6 },
  routing: 'spiral',
}
const allocate = (p) => schedule(p, coverage(p.zones).usable)
const generate = (p) => generateRoutes(allocate(p), p.zones, p.routing)
const reload = (p) => readPlan(JSON.parse(JSON.stringify(p)))
const routes = generate(plan)
const [first, second] = routes
const initial = startDraft(routes, first)
const source = initial.get(first)
const change = (i, port, draft = initial) => assignPort(routes, draft, first, i, port)
const check = (draft) => reviewDraft(plan, routes, initial, draft, first)

test('an occupied pair swaps both paths atomically and the original draft remains available for undo', () => {
  const run = source.runs[0]
  const edited = editPath(run, 0, slide(run.points, 0, { x: 0, y: 1 }))
  const before = setPath(initial, first, 0, edited)
  const swapped = change(0, 2, before)
  assert.deepEqual(changes(initial, swapped, first), [0, 1])
  assert.deepEqual(before.get(first).ports, [1, 2, 3, 4, 5, 6])
  assert.equal(before.get(first).runs[0], edited)
  assert.equal(check(swapped).error, '')
  const lock = swapped.get(first)
  assert.equal(lock.runs[0].points, edited.points)
  assert.equal(lock.runs[1].points, source.runs[1].points)
  assert.equal(lock.runs[2], source.runs[2])
  for (const [i, n] of [
    [0, 2],
    [1, 1],
  ]) {
    assert.equal(lock.ports[i], n)
    assert.deepEqual(lock.runs[i].leads[0][0], portPoint(m, n))
    assert.deepEqual(lock.runs[i].leads[1].at(-1), portPoint(m, n))
    for (const j of [0, 1])
      assert.deepEqual(
        lock.runs[i].leads[j].slice(1, -1),
        before.get(first).runs[i].leads[j].slice(1, -1),
      )
  }
  const saved = reload(saveDraft(plan, initial, swapped, first, 0, true))
  assert.deepEqual(saved.zones[0].lock.fixed, [0, 1])
  assert.equal(saved.zones[1].lock, undefined)
  const after = generate(saved)
  assert.deepEqual(after[0].row.ports, [2, 1, 3, 4, 5, 6])
  assert.deepEqual(after[1].row.ports, second.row.ports)
  assert.deepEqual(after[0].loops[0].points, edited.points)
  const reopened = startDraft(after, after[0])
  assert.equal(assignPort(after, reopened, after[0], 0, 1).get(after[0]).ports[1], 2)
})

test('free port moves release the old number, and drawings and coil allocations use the new identity', () => {
  const draft = change(2, 8)
  assert.equal(check(draft).error, '')
  assert.equal(slots(routes, draft, first).has(3), false)
  assert.equal(slots(routes, draft, first).get(8).index, 2)
  const saved = reload(saveDraft(plan, initial, draft, first, 2, false))
  const after = generate(saved)
  const set = drawingSet(saved, allocate(saved), after, 'ft')
  const { runs, report } = set.job
  assert.equal(runs[2].label, 'M1-8')
  assert.equal(runs[6].label, 'M2-1')
  assert.equal(new Set(runs.map((r) => r.label)).size, runs.length)
  assert.equal(set.sheets.find((s) => s.kind === 'Loops' && s.run === runs[2]).id, 'LM1-8')
  assert.match(drawing(saved, after, 'ft'), /LOOP_M1-8/)
  assert.match(scheduleCSV(report), /"8","Shop","M1","West","8"/)
  assert.match(materialCSV(report), /Loop M1-8 /)
  assert.equal(report.assignments.get(runs[2].number), runs[2].coil)
})

test('conflicts are reported, and unavailable or invalid destinations leave the draft alone', () => {
  assert.match(check(change(0, 3)).error, /cross/)
  for (const port of [0, 9, 1.5, NaN]) assert.equal(change(0, port), initial)
  const blocked = { ...first, row: { ...first.row, ports: [8] }, loops: [] }
  assert.equal(assignPort([...routes, blocked], initial, first, 0, 8), initial)
  assert.equal(initial.has(second), false)
})

test('length warnings follow the new port after a swap', () => {
  const row = { ...first.row, pex: { ...first.row.pex, limit: 120 } }
  const active = { ...first, row }
  const rs = [active, second]
  const base = startDraft(rs, active)
  const draft = assignPort(rs, base, active, 0, 2)
  assert.match(reviewDraft(plan, rs, base, draft, active).error, /Loop M1-2 exceeds/)
})

test('two groups on one manifold swap without losing either locked path', () => {
  const floor = { ...room, w: 120, h: 120 }
  const bank = { ...m, x: 60, y: 60, ports: 2 }
  const zones = [0, 1].map((i) => {
    const points = [
      { x: 20, y: i ? 100 : 20 },
      { x: 100, y: i ? 100 : 20 },
    ]
    const p = { x: 60, y: 60 }
    return {
      ...group,
      id: 'g' + i,
      w: 120,
      h: 60,
      y: 60 * i,
      lock: {
        manifold: m.id,
        pattern: 'serpentine',
        spacing: 6,
        ports: [i + 1],
        runs: [
          {
            points,
            leads: [
              [p, points[0]],
              [points[1], p],
            ],
          },
        ],
      },
    }
  })
  const p = reload({ ...plan, rooms: [floor], manifolds: [bank], zones })
  const rs = generate(p)
  const base = startDraft(rs, rs[0])
  const swapped = assignPort(rs, base, rs[0], 0, 2)
  const result = reviewDraft(p, rs, base, swapped, rs[0])
  assert.equal(result.error, '')
  assert.equal(result.touched.length, 2)
  const saved = reload(saveDraft(p, base, swapped, rs[0], 0, false))
  const after = generate(saved)
  assert.deepEqual(
    after.map((r) => r.loops[0].port),
    [2, 1],
  )
  assert.deepEqual(
    after.map((r) => r.loops[0].points),
    zones.map((z) => z.lock.runs[0].points),
  )
  assert.deepEqual(
    drawingSet(saved, allocate(saved), after, 'ft').job.runs.map((r) => r.label),
    ['2', '1'],
  )
})

test('numbered port targets support both orientations, skip compact headers and reject misses', () => {
  for (const vertical of [true, false]) {
    const bank = { ...m, vertical, portPitch: 1.75 }
    for (let port = 1; port <= 8; port++) {
      const p = portPoint(bank, port)
      assert.equal(numberedPort(bank, p, 22, true), port)
      assert.equal(numberedPort(bank, p, 4, false), undefined)
    }
    assert.equal(numberedPort(bank, portPoint(bank, 9), 22, true), undefined)
  }
})
