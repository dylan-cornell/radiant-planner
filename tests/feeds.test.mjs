import test from 'node:test'
import assert from 'node:assert/strict'
import { schedule, defaults } from '../src/piping.ts'
import { coverage, containsPoint } from '../src/geometry.ts'
import { generateRoutes } from '../src/routes.ts'
import { crossesFloor } from '../src/crossings.ts'
import { pathLength } from '../src/connections.ts'
import { suggestGroups } from '../src/grouping.ts'

const room = { name: 'Shop', id: 'shop', x: 0, y: 0, w: 576, h: 360, openings: [] }
const m = { id: 'a', name: 'West', x: 108, y: 42, ports: 6, vertical: false }
const left = { ...room, id: 'left', kind: 'group', w: 282 }
const shop = {
  rooms: [room],
  manifolds: [m, { ...m, id: 'b', name: 'East', x: 456, y: 36 }],
  zones: [left, { ...left, id: 'right', x: 282, w: 294 }],
  pex: { ...defaults, spacing: 6 },
}
function run(plan) {
  return generateRoutes(schedule(plan, coverage(plan.zones).usable), plan.zones, plan.routing)
}

// Independently check the straight runs, including overlapping collinear
// segments. Shorten the feed by a tiny amount at both permitted junctions.
function clear(path, other) {
  const cross = (a, b, p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
  const between = (a, b, c, d) =>
    Math.max(Math.min(a, b), Math.min(c, d)) <= Math.min(Math.max(a, b), Math.max(c, d))
  const nudge = (a, b) => ({ x: a.x + (b.x - a.x) * 1e-5, y: a.y + (b.y - a.y) * 1e-5 })
  for (let i = 1; i < path.length; i++) {
    const a = i === 1 ? nudge(path[i - 1], path[i]) : path[i - 1]
    const b = i === path.length - 1 ? nudge(path[i], path[i - 1]) : path[i]
    for (let j = 1; j < other.length; j++) {
      const c = other[j - 1],
        d = other[j]
      if (
        between(a.x, b.x, c.x, d.x) &&
        between(a.y, b.y, c.y, d.y) &&
        cross(a, b, c) * cross(a, b, d) <= 0 &&
        cross(c, d, a) * cross(c, d, b) <= 0
      )
        assert.fail('Unexpected intersection ' + JSON.stringify({ a, b, c, d }))
    }
  }
}

function check(routes) {
  const runs = routes.flatMap((r) => r.loops)
  const feeds = []
  for (const { row, loops, issues } of routes) {
    assert.deepEqual(issues, [])
    assert.ok(loops.length)
    for (const l of loops) {
      assert.ok(!l.shared && !l.blocked && !l.over && l.port)
      assert.equal(l.leads.length, 2)
      const [supply, back] = l.leads
      const { x, y } = row.manifold
      assert.deepEqual(supply[0], { x, y })
      assert.deepEqual(supply.at(-1), l.start)
      assert.deepEqual(back[0], l.end)
      assert.deepEqual(back.at(-1), { x, y })
      assert.ok(
        Math.abs(l.total - l.floor - pathLength(supply) - pathLength(back) - 2 * row.pex.allowance) <
          1e-6,
      )
      for (const path of l.leads) {
        assert.ok(path.every((p) => containsPoint(row.group, p)))
        for (const run of runs) clear(path, run.points)
        for (const previous of feeds) clear(path, previous)
        feeds.push(path)
      }
    }
  }
}

for (const routing of ['spiral', 'serpentine']) {
  test(
    routing + ' feeds clear every run and each other in a 48 × 30 ft shop with two interior manifolds',
    () => {
      const plan = { ...shop, routing }
      const routes = run(plan)
      assert.deepEqual(
        routes.map((r) => [r.row.manifold.id, r.loops.length]),
        [
          ['a', 6],
          ['b', 6],
        ],
      )
      check(routes)
      const { proposed, circuits } = suggestGroups(plan, { replace: true, split: true })
      const generated = generateRoutes(circuits, proposed.zones, routing)
      assert.equal(new Set(generated.map((r) => r.row.manifold?.id)).size, 2)
      check(generated)
    },
  )
  test(routing + ' handles a single interior loop, rotated banks, offsets and edge placements', () => {
    for (const [w, h, x, y] of [
      [150, 120, 66, 66],
      [360, 282, 42, 108],
      [282, 360, 0, 180],
      [282, 360, 282, 360],
    ]) {
      const g = { ...left, w, h, x: -300, y: -100 }
      check(
        run({
          ...shop,
          routing,
          zones: [g],
          rooms: [{ ...g, id: 'room', kind: undefined }],
          manifolds: [{ ...m, x: g.x + x, y: g.y + y, vertical: true }],
        }),
      )
    }
  })
}

test('a crossing in a different group suppresses the pair and its travel even with contact disabled', () => {
  const routes = run({
    ...shop,
    routing: 'spiral',
    requireContact: false,
    manifolds: [{ ...m, ports: 24 }],
  })
  const remote = routes[1]
  assert.match(remote.issues.join(' '), /cross a floor run/)
  assert.ok(remote.loops.some((l) => l.blocked))
  for (const l of remote.loops.filter((l) => l.blocked)) {
    assert.deepEqual(l.leads, [])
    assert.equal(l.total, l.floor)
    assert.equal(l.travel, 0)
  }
})
test('rounded bend interiors, tangency and retracing a terminal pass all block a feed', () => {
  const end = { x: 0, y: 0 }
  const floor = [
    {
      points: [end, { x: 10, y: 0 }, { x: 10, y: 10 }],
      bends: [
        [
          { x: 6, y: 0 },
          { x: 10, y: 4 },
        ],
      ],
    },
  ]
  assert.equal(crossesFloor([{ x: -1, y: 0 }, end], end, floor), false)
  assert.equal(crossesFloor([{ x: 1, y: 0 }, end], end, floor), true)
  assert.equal(
    crossesFloor(
      [
        { x: 4, y: 1 },
        { x: 9.9, y: 1 },
      ],
      end,
      floor,
    ),
    true,
  )
  assert.equal(
    crossesFloor(
      [
        { x: 11, y: 9 },
        { x: 9, y: 11 },
      ],
      end,
      floor,
    ),
    true,
  )
})

test('a keep-out detour reaches the isolated passes without cutting over the surrounding snake', () => {
  const group = { ...left, w: 240, h: 216 }
  const island = { ...group, kind: 'keepout', id: 'island', x: 96, y: 80, w: 48, h: 56, clearance: 6 }
  const [route] = run({
    rooms: [room],
    zones: [group, island],
    manifolds: [{ ...m, x: 0, y: 0 }],
    routing: 'spiral',
  })
  assert.equal(route.loops.length, 3)
  assert.ok(route.loops.some((l) => l.leads.some((p) => p.length > 5)))
  for (const loop of route.loops) {
    assert.equal(loop.leads.length, 2)
    for (const path of loop.leads) for (const floor of route.loops) clear(path, floor.points)
  }
})
