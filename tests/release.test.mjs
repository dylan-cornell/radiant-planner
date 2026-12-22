import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compare, evaluate, positions } from '../src/optimize.ts'
import { validFeeds, crowded, inCorridor } from '../src/feeds.ts'
import { readPlan } from '../src/model.ts'
import { withLock, snapshot, validLock } from '../src/manual.ts'
import { drawing } from '../src/dxf.ts'
import { newProject, revised, recover } from '../src/projects.ts'
const room = { id: 'room', x: 0, y: 0, w: 300, h: 240, name: 'Shop', openings: [] },
  g = { ...room, id: 'g', kind: 'group' },
  m = { id: 'm', x: 150, y: 0, name: 'M1', ports: 12, vertical: false }
function shop(feeds) {
  return {
    name: 'Feed test',
    routing: 'serpentine',
    rooms: [room],
    zones: [g],
    manifolds: [{ ...m, feeds }],
    pex: { size: '1/2″', spacing: 9, limit: 3600, allowance: 0 },
  }
}
const corridor = { axis: 'y', width: 24, offset: 12, spacing: 1, radius: 24 }
test('check centerline distance on the part of each segment outside the connection circle', () => {
  const origin = { x: 0, y: 0 },
    marker = { ...origin, feeds: { spacing: 2, radius: 10 } }
  const leg = (x, y) => [origin, { x, y }]
  assert.equal(crowded(marker, [leg(40, 0), leg(0, 40)]), false)
  assert.equal(crowded(marker, [leg(40, 0), leg(40, 2)]), true)
  assert.equal(
    crowded(marker, [
      [
        { x: -30, y: 0 },
        { x: 30, y: 0 },
      ],
      leg(0, 30),
    ]),
    false,
  )
  assert.equal(
    crowded(marker, [
      [
        { x: -30, y: 0 },
        { x: 30, y: 0 },
      ],
      [
        { x: 20, y: -4 },
        { x: 20, y: 4 },
      ],
    ]),
    true,
  )
  assert.equal(
    crowded(marker, [
      leg(40, 0),
      [
        { x: 10, y: 2 },
        { x: 50, y: 2 },
      ],
    ]),
    false,
  )
  assert.equal(crowded({ ...origin, feeds: { radius: 0, spacing: 1 } }, [leg(40, 0), leg(0, 40)]), true)
})
test('offset corridors and spacing apply to complete connected runs', () => {
  for (const feeds of [corridor, { axis: 'x', width: 24 }]) {
    const plan = readPlan(shop(feeds))
    const {
      count,
      issues,
      routes: [route],
    } = evaluate(plan)
    assert.ok(count >= 3)
    assert.deepEqual(issues, [])
    assert.ok(
      route.loops.every(
        (l) => l.port && l.leads.length === 2 && !inCorridor(route.row.manifold, l.points),
      ),
    )
    assert.equal(
      crowded(
        route.row.manifold,
        route.loops.flatMap((l) => l.leads),
      ),
      false,
    )
  }
  const result = evaluate(shop({ ...corridor, width: 1000 }))
  assert.equal(result.count, 0)
  assert.match(result.issues.join(), /corridor/)
})
test('individual locks hold the original port and geometry across pattern changes and reloads', () => {
  const plan = shop(corridor)
  const lock = { ...snapshot(evaluate(plan).routes[0]), fixed: [0] }
  const saved = withLock({ ...plan, routing: 'spiral' }, 'g', lock)
  const layout = evaluate(readPlan(JSON.parse(JSON.stringify(saved))))
  const route = layout.routes[0]
  assert.deepEqual(layout.issues, [])
  assert.ok(route.row.refreshed)
  assert.equal(route.loops[0].port, lock.ports[0])
  assert.deepEqual(route.loops[0].points, lock.runs[0].points)
  assert.deepEqual(route.loops[0].leads, lock.runs[0].leads)
  assert.equal(route.loops[0].pattern, 'serpentine')
  assert.equal(route.loops[1].pattern, 'spiral')
  assert.notDeepEqual(route.loops[1].points, lock.runs[1].points)
  assert.equal([...positions(saved, layout)].length, 0)
  const impossible = evaluate({ ...saved, manifolds: [{ ...m, feeds: { ...corridor, width: 800 } }] })
  assert.equal(impossible.count, 0)
  assert.match(impossible.issues.join(), /corridor/)
  for (const fixed of [[], [-1], [0, 0], [1.5], [3], [0, 1, 2]])
    assert.equal(validLock({ ...lock, fixed }), false)
})
test('invalid manifold rules and malformed color preferences cannot be imported', () => {
  for (const feeds of [
    null,
    [],
    { spacing: Infinity },
    { axis: 'z' },
    { radius: -1 },
    { width: 1201 },
    { offset: '2' },
  ]) {
    assert.equal(validFeeds(feeds), false)
    assert.throws(() => readPlan(shop(feeds)))
  }
  assert.throws(() => readPlan({ ...shop(), colorLoops: 2 }))
})
test('optional manifold suggestions restore a disconnected group and respect keep-outs', () => {
  const base = {
    ...shop(),
    manifolds: [{ ...m, y: -6 }],
    zones: [g, { ...g, id: 'ko', x: 140, w: 18, h: 14, kind: 'keepout' }],
  }
  const trial = { plan: base, tolerance: 10, reshape: false, fill: false }
  assert.equal(compare(trial).alternatives.length, 0)
  const { alternatives } = compare({ ...trial, relocate: true })
  assert.ok(alternatives.length > 0)
  for (const { plan, issues } of alternatives) {
    const next = plan.manifolds[0]
    assert.ok(next.y >= 0)
    assert.ok(next.y > 14 || next.x < 140 || next.x > 158)
    assert.deepEqual(issues, [])
  }
  assert.equal(base.manifolds[0].y, -6)
})
test('named revisions survive rotating automatic backups and recovery creates a separate project', () => {
  const p = shop()
  let item = newProject(p)
  item = revised(item, p, 1, 'Baseline')
  for (let i = 1; i <= 8; i++) item = revised(item, { ...p, name: 'v' + i }, i * 300000 + 1)
  assert.equal(item.revisions.length, 6)
  assert.equal(item.revisions.at(-1).label, 'Baseline')
  assert.equal(item.revisions[0].plan.name, 'v7')
  assert.equal(recover(item).id, item.id)
  const restored = recover({ ...item, plan: { bad: 1 } })
  assert.notEqual(restored.id, item.id)
  assert.equal(restored.plan.name, 'v7 (recovered)')
  assert.throws(() => recover({ ...item, plan: null, revisions: [] }))
})
test('DXF emits millimeters or inches with loop arcs and separate supply and return layers', () => {
  const plan = shop()
  const { routes } = evaluate(plan)
  for (const [units, code, width] of [
    ['ft', 1, 300],
    ['m', 4, 7620],
  ]) {
    const file = drawing(plan, routes, units).replaceAll('\r', '')
    assert.ok(file.includes('$INSUNITS\n70\n' + code + '\n'))
    assert.ok(file.includes('10\n' + width + '\n'))
    for (const layer of ['LOOP_1', 'LOOP_3', 'WALLS', 'SUPPLY', 'RETURN'])
      assert.ok(file.includes('8\n' + layer + '\n'))
    assert.ok(file.includes('42\n0.4142') || file.includes('42\n-0.4142'))
    assert.ok(file.endsWith('0\nEOF\n'))
  }
})
