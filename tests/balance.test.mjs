import test from 'node:test'
import assert from 'node:assert/strict'
import { balanceRows } from '../src/balance.ts'
import { defaults } from '../src/piping.ts'
import { lockedLoops } from '../src/routes.ts'
import { snake } from '../src/corridor.ts'

const pex = { ...defaults, spacing: 6 }
function pair(width, reverse) {
  const runs = [0, 1].map((i) => ({
    points: snake(width, 2, pex.spacing).map(({ x, y }) => ({ x, y: y + i * 12 })),
    leads: [
      [
        { x: 0, y: 0 },
        { x: i === Number(reverse) ? width : 0, y: 0 },
      ],
    ],
  }))
  const loops = lockedLoops({ pex }, { runs, ports: [1, 2], spacing: pex.spacing })
  return { runs, loops }
}
for (const reverse of [false, true]) {
  test(
    'a shorter neighbor covers the vacated end of the pair in ' +
      (reverse ? 'reverse' : 'forward') +
      ' order',
    () => {
      const { loops, runs } = pair(120, reverse)
      const original = JSON.stringify(loops)
      const paths = balanceRows(loops, pex)
      assert.equal(JSON.stringify(loops), original)
      const donor = Number(reverse),
        other = 1 - donor
      const a = paths[donor],
        b = paths[other]
      assert.equal(a[1].x, a[2].x)
      assert.ok(a[1].x < 120)
      for (const endpoint of loops[donor].points.slice(1, -1))
        assert.ok(b.some((p) => p.x === endpoint.x && p.y === endpoint.y))
      const rebuilt = lockedLoops(
        { pex },
        { runs: runs.map((r, i) => ({ ...r, points: paths[i] })), ports: [1, 2], spacing: pex.spacing },
      )
      assert.ok(Math.abs(rebuilt[0].total - rebuilt[1].total) < 2 * pex.spacing)
      for (const [i, l] of rebuilt.entries()) {
        assert.deepEqual(l.start, loops[i].start)
        assert.deepEqual(l.end, loops[i].end)
        assert.equal(l.minRadius, pex.spacing / 2)
      }
    },
  )
}
test('a narrow pair or already equal loops require no extra turns', () => {
  assert.equal(balanceRows(pair(18, false).loops, pex), undefined)
  const { loops } = pair(120, false)
  loops[0].total = loops[1].total
  assert.equal(balanceRows(loops, pex), undefined)
})
