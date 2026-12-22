import test from 'node:test'
import assert from 'node:assert/strict'
import { readPlan } from '../src/model.ts'
import { foot, inch, initialHeat, catalogue } from '../src/heatSettings.ts'
import { heatUnits, heatingCSV } from '../src/heatDisplay.ts'
import { lengthInRoom, measureFloor } from '../src/heatFloor.ts'
import { friction, heating, slabOutput, water } from '../src/hydronics.ts'
import { defaults, sizes } from '../src/piping.ts'
import { evaluate } from '../src/optimize.ts'
import { boilerLines } from '../src/boiler.ts'

const near = (a, b, t = 1e-7) => assert.ok(Math.abs(a - b) < t, a + ' should be close to ' + b)
const room = { id: 'a', name: 'Shop', x: 0, y: 0, w: 240, h: 240, openings: [] }
const group = { ...room, id: 'g', kind: 'group' }
const marker = { id: 'm', name: 'West', x: 120, y: 0, ports: 12, vertical: false }
const shop = {
  name: 'Shop',
  rooms: [room],
  zones: [group],
  manifolds: [marker],
  routing: 'serpentine',
  pex: { ...defaults, allowance: 12 },
}
const settings = initialHeat()
const routes = evaluate(shop).routes

test('heat loss uses only exposed lengths and exterior parts of openings across a partially shared wall', () => {
  const p = {
    name: 'Duplex',
    rooms: [
      {
        ...room,
        openings: [
          { kind: 'window', side: 'e', fraction: 0.5, width: 48 },
          { kind: 'door', side: 's', fraction: 0.5, width: 36 },
        ],
      },
      { ...room, id: 'b', x: 240, h: 120 },
    ],
  }
  const h = {
    ...settings,
    indoor: 20,
    outdoor: -10,
    height: 3,
    glassHeight: 1,
    doorHeight: 2,
    wall: 0.4,
    ceiling: 0.25,
    door: 1.3,
    window: 2,
    edge: 0.5,
    ach: 0.5,
  }
  const d = heating(p, undefined, h, 'm')
  const a = d.rooms[0]
  near(a.outside, 70 * foot)
  near(d.rooms[1].outside, 50 * foot)
  near(a.glazing, 2 * foot)
  near(a.doorArea, 6 * foot)
  const area = 400 * foot ** 2
  near(a.envelope, (70 * foot * 3 - 8 * foot) * 0.4 * 30)
  near(a.openings, (2 * foot * 2 + 6 * foot * 1.3) * 30)
  near(a.roof, area * 0.25 * 30)
  near(a.airLoss, (1.2 * 1005 * 0.5 * area * 3 * 30) / 3600)
  near(a.edge, 70 * foot * 0.5 * 30)
  near(a.load, a.envelope + a.openings + a.roof + a.edge + a.airLoss)
  assert.ok(a.suggested)
  assert.equal(d.ready, false)
})
test('nonrectangular floor geometry, overlapping keepouts and clearances are accounted for once', () => {
  const triangle = {
    ...room,
    points: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
    ],
  }
  const block = { ...room, id: 'block', kind: 'keepout', x: 24, y: 24, w: 48, h: 48 }
  const p = {
    ...shop,
    rooms: [triangle],
    zones: [{ ...triangle, kind: 'group', id: 'g' }, block, { ...block, id: 'second', x: 48 }],
  }
  const [a] = measureFloor(p)
  near(a.net, (200 - 24) * foot ** 2)
  near(a.active, a.net)
  near(a.outside, (40 + Math.SQRT2 * 20) * foot)
  block.clearance = 6
  assert.ok(measureFloor(p)[0].active < a.active)
})
test('trace portions are clipped to the room even for passes crossing a concave outline or running on the shared wall', () => {
  const notch = {
    ...room,
    points: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0.75, 1],
      [0.75, 0.3],
      [0.25, 0.3],
      [0.25, 1],
      [0, 1],
    ].map(([x, y]) => ({ x, y })),
  }
  near(
    lengthInRoom(notch, [
      { x: -10, y: 150 },
      { x: 320, y: 150 },
    ]),
    120,
  )
  near(
    lengthInRoom(room, [
      { x: 40, y: 0 },
      { x: 300, y: 0 },
    ]),
    100,
  )
  near(
    lengthInRoom(room, [
      { x: -50, y: -50 },
      { x: 300, y: 300 },
    ]),
    Math.SQRT2 * 240,
  )
})
test('split group shares two different room loads in proportion to the actual floor traces, ignoring lead lengths', () => {
  const p = {
    ...shop,
    rooms: [
      { ...room, w: 120 },
      { ...room, id: 'b', x: 120, w: 120 },
    ],
  }
  const h = {
    ...settings,
    rooms: [
      { id: 'a', load: 900 },
      { id: 'b', load: 700 },
    ],
  }
  const row = { ...routes[0].row, count: 2 }
  const loops = [
    {
      ...routes[0].loops[0],
      trace: [
        { x: 0, y: 6 },
        { x: 150, y: 6 },
      ],
    },
    {
      ...routes[0].loops[0],
      trace: [
        { x: 60, y: 24 },
        { x: 240, y: 24 },
      ],
      port: 2,
    },
  ]
  const d = heating(p, [{ ...routes[0], row, loops }], h, 'ft')
  near(d.total, 1600)
  near(d.loops[0].load, (900 * 2) / 3 + 700 / 5)
  near(d.loops[1].load, 900 / 3 + (700 * 4) / 5)
  near(d.loops[0].flow + d.loops[1].flow, d.flow)
})
test('laminar drop matches Hagen–Poiseuille, turbulent example matches Darcy factor, allowances scale head', () => {
  const q = 1e-6
  const a = friction(q, 30, 12, 20)
  assert.ok(a.re < 2300)
  near(a.pressure, (128 * water(20).mu * 30 * q) / (Math.PI * 0.012 ** 4))
  near(water(20).rho, 998.2, 0.1)
  near(water(20).mu, 0.001002, 1e-6)
  const b = friction(1e-4, 50, 12, 40)
  assert.ok(b.re > 4000)
  near(b.velocity, 0.8842, 0.001)
  near(b.head, 4.6, 0.15)
  near(friction(1e-4, 50, 12, 40, 20).head, 1.2 * b.head)
  assert.equal(friction(0, 50, 12, 40).head, 0)
})
test('connected routes use total lengths including allowance, summed flow and worst parallel path, with pump and port targets', () => {
  const h = {
    ...settings,
    supply: 40,
    back: 30,
    extra: 2,
    common: 15,
    rooms: [{ id: 'a', load: 1800 }],
  }
  const d = heating(shop, routes, h, 'ft')
  assert.ok(d.ready, d.issues.join())
  near(d.flow, 1800 / (water(35).rho * 4180 * 10))
  assert.ok(d.loops.length > 1)
  const shared = friction(d.flow, 15, h.mainID, 35, h.fittings)
  near(d.duty, Math.max(...d.loops.map((l) => l.head)) + shared.head + 2)
  near(d.pressure, d.duty * water(35).rho * 9.80665)
  for (const l of d.loops) {
    const run = routes[0].loops[l.number - 1]
    near(l.metres, (run.floor + run.travel + 24) * inch)
    near(l.head + l.trim, d.worst)
  }
  const smaller = heating(shop, routes, { ...h, bores: [{ size: '1/2″', id: 10 }] }, 'ft')
  assert.ok(smaller.duty > d.duty)
})
test('each boiler pair carries only that manifold flow and each port balances against the most demanding complete path', () => {
  const p = {
    ...shop,
    rooms: [{ ...room, w: 480 }],
    zones: [
      { ...group, assignment: { target: 'm' } },
      { ...group, id: 'east', x: 240, assignment: { target: 'e' } },
    ],
    boiler: { x: 240, y: 6, spacing: 4, clearance: 4 },
    manifolds: [
      { ...marker, x: 72, y: 6 },
      { ...marker, id: 'e', name: 'East', x: 360, y: 6 },
    ],
  }
  const d = heating(p, evaluate(p).routes, settings, 'ft')
  assert.ok(d.ready, d.issues.join())
  assert.equal(d.banks.length, 2)
  near(d.banks[0].flow + d.banks[1].flow, d.flow)
  for (const bank of d.banks) {
    const pair = boilerLines(p).branches.find((b) => b.id === bank.id).pair
    near(bank.metres, (pair.supplyLength + pair.returnLength) * inch)
    near(
      bank.branch,
      friction(
        bank.flow,
        bank.metres,
        settings.mainID,
        (settings.supply + settings.back) / 2,
        settings.fittings,
      ).head,
    )
    assert.ok(bank.branch > 0)
    for (const l of d.loops.filter((l) => l.bank === bank.id))
      near(l.head + bank.branch + l.trim, d.duty)
  }
})
test('spacing screen accounts for the assembly, temperature, limited area and surface cap', () => {
  const h = { ...settings, rooms: [{ id: 'a', load: 1750 }] }
  const d = heating(shop, routes, h, 'ft')
  const a = d.rooms[0]
  near(a.suggested, 9 * inch)
  const output = (s) => slabOutput(h, a.air, a.cover, s, '1/2″')
  assert.ok(output(a.suggested) >= a.flux)
  assert.ok(output(6 * inch) > output(12 * inch))
  assert.ok(output(12 * inch) < a.flux)
  for (const change of [{ cover: 2 }, { maxSurface: 23 }, { rooms: [{ id: 'a', load: 9000 }] }]) {
    const r = heating(shop, routes, { ...h, ...change }, 'ft').rooms[0]
    assert.equal(r.suggested, undefined)
    assert.ok(r.warnings.length)
  }
})
test('incomplete paths, impossible temperatures, zero demand and missing coverage withhold pump targets', () => {
  for (const [p, rs, h] of [
    [shop, undefined, settings],
    [shop, [{ ...routes[0], feedConflict: true }], settings],
    [shop, routes, { ...settings, back: settings.supply }],
    [shop, routes, { ...settings, back: settings.indoor }],
    [shop, routes, { ...settings, rooms: [{ id: 'a', load: 0 }] }],
    [shop, routes, { ...settings, rooms: [{ id: 'a', glassArea: 500 }] }],
    [{ ...shop, rooms: [room, { ...room, x: 240, id: 'b' }] }, routes, settings],
  ]) {
    const d = heating(p, rs, h, 'ft')
    assert.equal(d.ready, false)
    assert.ok(d.issues.length)
    assert.match(heatingCSV(p, h, d, 'ft'), /"Pump head","","ft"/)
  }
})
test('heat inputs round trip, old projects still load and invalid project data is rejected', () => {
  const h = {
    ...settings,
    rooms: [{ id: 'a', load: 1100, height: 3, glassArea: 2 }],
    bores: [{ size: '1/2″', id: 12 }],
  }
  assert.deepEqual(
    catalogue.map((t) => t.size),
    sizes,
  )
  assert.equal(readPlan(shop).heat, undefined)
  assert.deepEqual(readPlan(JSON.parse(JSON.stringify({ ...shop, heat: h }))).heat, h)
  for (const heat of [
    null,
    {},
    { ...h, wall: NaN },
    { ...h, rooms: [...h.rooms, ...h.rooms] },
    { ...h, rooms: [{ id: 'a', load: -1 }] },
    { ...h, bores: [{ size: '1/2″', id: 16 }] },
    { ...h, mainID: 0 },
  ]) {
    assert.throws(() => readPlan({ ...shop, heat }))
  }
})
test('imperial and metric units convert heat, design flow and head and export safe CSV', () => {
  const us = heatUnits('ft'),
    metric = heatUnits('m')
  near(us.temp.read(32), 0)
  near(us.temp.convert(100), 212)
  near(us.flow.convert(0.003785411784 / 60), 1)
  near(metric.flow.convert(0.001 / 60), 1)
  near(us.load.convert(1000), 3412.14, 0.01)
  near(us.length.convert(foot), 1)
  near(us.r.convert(1), 5.678, 0.001)
  const csv = heatingCSV(
    { ...shop, name: '=unsafe' },
    settings,
    heating(shop, routes, settings, 'ft'),
    'ft',
  )
  assert.ok(csv.includes("'=unsafe"))
  assert.match(csv, /Balance head ft/)
  assert.match(csv, /Suggested in/)
  assert.match(csv, /Main inside diameter/)
})

test('an excessive water temperature suppresses even a pitch that can meet a small load', () => {
  const h = { ...settings, supply: 65, back: 50, cover: 0, rooms: [{ id: 'a', load: 500 }] }
  const a = heating(shop, routes, h, 'ft').rooms[0]
  assert.ok(a.surface < h.maxSurface)
  assert.equal(a.suggested, undefined)
  assert.ok(a.warnings.some((s) => s.includes('surface limit')))
})

test('no layout edits are needed for a known load and a missing run in just one room blocks pump sizing', () => {
  const p = {
    ...shop,
    rooms: [
      { ...room, w: 120 },
      { ...room, id: 'b', x: 120, w: 120 },
    ],
  }
  const h = {
    ...settings,
    rooms: [
      { id: 'a', load: 900 },
      { id: 'b', load: 700 },
    ],
  }
  const generated = routes.map((r) => ({
    ...r,
    loops: r.loops.map((l) => ({
      ...l,
      trace: [
        { x: 5, y: 2 },
        { x: 90, y: 2 },
      ],
    })),
  }))
  const before = JSON.stringify(p)
  const d = heating(p, generated, h, 'ft')
  assert.equal(d.ready, false)
  assert.ok(d.issues.some((s) => s.includes('Missing floor runs')))
  assert.equal(JSON.stringify(p), before)
  const invalid = heating(shop, routes, { ...settings, back: 10 }, 'ft')
  assert.equal(invalid.flow, 0)
  assert.equal(invalid.rooms[0].suggested, undefined)
})
