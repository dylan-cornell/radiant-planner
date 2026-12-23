import test from 'node:test'
import assert from 'node:assert/strict'
import { manifoldSize, manifoldBounds, portPoint, numberedPort, portHit } from '../src/ports.ts'
import { readPlan, sample } from '../src/model.ts'
import { drawing } from '../src/dxf.ts'

const bank = { id: 'm', name: 'West', x: 120, y: 60, ports: 6, vertical: false }
const custom = { ...bank, bodyLength: 24, bodyDepth: 4 }
const plan = (m) => ({ ...sample, manifolds: [m] })

test('default manifold lengths follow Watts IS-SS-Manifolds, page 2, for 2–12 circuits', () => {
  const lengths = [7.28, 9.25, 11.22, 13.19, 15.16, 17.13, 19.09, 21.06, 23.03, 25, 26.97]
  for (const [i, length] of lengths.entries()) {
    const size = manifoldSize({ ...bank, ports: i + 2 })
    assert.equal(size.length, length)
    assert.equal(size.depth, 3.375)
    assert.equal(size.listed, true)
  }
})

test('rotating and resizing the body preserves the center and projected port spacing', () => {
  assert.deepEqual(manifoldBounds(custom), { x: 108, y: 58, w: 24, h: 4 })
  assert.deepEqual(portPoint(custom, 1), portPoint(bank, 1))
  assert.deepEqual(portPoint(custom, 1), { x: 115, y: 60 })
  const vertical = { ...custom, vertical: true, portPitch: 1.75 }
  assert.deepEqual(manifoldBounds(vertical), { x: 118, y: 48, w: 4, h: 24 })
  assert.deepEqual(portPoint(vertical, 6), { x: 120, y: 64.375 })
})

test('unlisted and wide banks expand to contain all port targets', () => {
  for (const m of [
    { ...bank, ports: 1 },
    { ...bank, ports: 16 },
    { ...bank, portPitch: 4 },
  ]) {
    const size = manifoldSize(m)
    const box = manifoldBounds(m)
    assert.equal(size.listed, false)
    assert.ok(portPoint(m, 1).x - size.radius > box.x)
    assert.ok(portPoint(m, m.ports).x + size.radius < box.x + box.w)
  }
})

test('projects retain optional body dimensions and reject sizes that cannot contain the ports', () => {
  for (const m of [bank, custom])
    assert.deepEqual(readPlan(JSON.parse(JSON.stringify(plan(m)))), plan(m))
  for (const change of [
    { bodyLength: 10 },
    { bodyDepth: 0 },
    { bodyDepth: NaN },
    { bodyLength: '24' },
    { portPitch: 5 },
  ])
    assert.throws(() => readPlan(plan({ ...custom, ...change })))
})

test('the entire visible port stays selectable even at high zoom', () => {
  const point = { x: 115, y: 60.6 }
  for (const zoom of [15, 30, 80]) {
    assert.equal(numberedPort(bank, point, zoom, false), 1)
    assert.equal(portHit(bank, 1, point, zoom, false), 'port')
    assert.equal(portHit(bank, 2, point, zoom, false), undefined)
  }
})

test('DXF equipment outlines follow the physical body in inches and millimeters', () => {
  for (const units of ['ft', 'm']) {
    const dxf = drawing(plan({ ...custom, vertical: true }), undefined, units).replaceAll('\r', '')
    const equipment = dxf.split('8\nEQUIPMENT\n100\nAcDbPolyline\n')[1]
    const coords = [
      [118, -48],
      [122, -48],
      [122, -72],
      [118, -72],
    ].flatMap(([x, y]) =>
      [10, x, 20, y].map((n, i) => (i % 2 && units === 'm' ? +(n * 25.4).toFixed(6) : n)),
    )
    assert.ok(equipment.startsWith([90, 4, 70, 1, ...coords].join('\n')))
  }
})
