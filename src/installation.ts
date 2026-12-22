import { connectionRegion } from './geometry.ts'
import type { Point, Plan, Units } from './model.ts'
import { takeoff, unitLength, csv } from './report.ts'
import type { Loop, Route } from './routes.ts'
import { sizes } from './piping.ts'
import type { Schedule } from './piping.ts'

export type Stock = { units: Units; length: number; reserve: number }
export type Completion = {
  key: string
  number: number
  bank: string
  port: number
  group: string
  date: string
  size: string
  coil: string
  used: number
}
export type PressureTest = {
  scope: string
  label: string
  key: string
  date: string
  unit: 'psi' | 'bar' | 'kPa'
  start: number
  end: number
  minutes: number
  result: 'Recorded' | 'Pass' | 'Fail'
  operator: string
  notes: string
}
export type Installation = { stock: Stock; done: Completion[]; tests: PressureTest[] }

export function emptyLog(units: Units): Installation {
  return { stock: { units, length: units === 'ft' ? 1000 : 300, reserve: 0 }, done: [], tests: [] }
}
const amount = (n: number) => Number.isFinite(n) && n >= 0
const text = (s: string) => typeof s === 'string'
const date = (s: string) =>
  text(s) &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s
const key = (s: string) => text(s) && /^[a-f0-9]{16}$/.test(s)
export function validLog(log: Installation) {
  const s = log?.stock
  return (
    !!s &&
    ['ft', 'm'].includes(s.units) &&
    amount(s.length) &&
    s.length > 0 &&
    s.length <= 100000 &&
    amount(s.reserve) &&
    s.reserve <= 100 &&
    Array.isArray(log.done) &&
    log.done.every(
      (d) =>
        d &&
        key(d.key) &&
        Number.isInteger(d.number) &&
        d.number > 0 &&
        text(d.bank) &&
        Number.isInteger(d.port) &&
        d.port > 0 &&
        text(d.group) &&
        date(d.date) &&
        sizes.includes(d.size) &&
        text(d.coil) &&
        /^[CX][1-9]\d*$/.test(d.coil) &&
        amount(d.used) &&
        d.used > 0,
    ) &&
    new Set(log.done.map((d) => d.key)).size === log.done.length &&
    Array.isArray(log.tests) &&
    log.tests.every(
      (t) =>
        t &&
        text(t.scope) &&
        text(t.label) &&
        key(t.key) &&
        date(t.date) &&
        ['psi', 'bar', 'kPa'].includes(t.unit) &&
        amount(t.start) &&
        amount(t.end) &&
        amount(t.minutes) &&
        t.minutes > 0 &&
        ['Recorded', 'Pass', 'Fail'].includes(t.result) &&
        text(t.operator) &&
        text(t.notes),
    )
  )
}

// Stable identifier for matching records to geometry, independent of loop
// numbering, display units, selection, group names or route locking.
function fingerprint(input: unknown) {
  let a = 0x811c9dc5,
    b = 0x9e3779b9
  const s = JSON.stringify(input)
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 16777619)
    b = Math.imul(b ^ s.charCodeAt(i), 0x5bd1e995)
  }
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('')
}

export function stockLength(stock: Stock, units: Units) {
  return stock.units === units
    ? stock.length
    : unitLength(stock.length / unitLength(1, stock.units), units)
}

export function installation(
  plan: Plan,
  schedule: Schedule,
  routes: Route[] | undefined,
  units: Units,
) {
  const log = plan.installation ?? emptyLog(units)
  const { stock, done } = log
  const report = takeoff(plan, schedule, routes, stock.units, stock.length, stock.reserve)
  const geometry = (routes ?? []).flatMap((route) => route.loops.map((loop) => ({ route, loop })))
  const records = new Map(done.map((d) => [d.key, d]))
  const cuts = new Map(
    report.materials.flatMap((m) =>
      m.reels.flatMap((c) => c.cuts.map((cut) => [cut.number, cut.length] as const)),
    ),
  )
  const runs = report.runs.map((r, i) => {
    const { loop, route } = geometry[i]
    const coords = (ps: Point[]) => ps.map((p) => [p.x, p.y])
    const id = fingerprint([
      r.group.id,
      r.bank?.id,
      r.port,
      r.pex.size,
      r.spacing,
      r.extra,
      coords(loop.points),
      loop.leads.map(coords),
    ])
    const installed = records.get(id)
    const coil = installed?.coil ?? report.assignments.get(r.number)
    const blocked = !r.connected || loop.over || loop.tight || !!route.feedConflict || !!route.crowded
    return {
      ...r,
      loop,
      key: id,
      installed,
      coil,
      allocation: cuts.get(r.number),
      blocked,
      issues: route.issues,
    }
  })
  const current = new Set(runs.map((r) => r.key))
  const stale = done.filter((d) => !current.has(d.key))
  const capacity = stock.length / unitLength(1, stock.units)
  const reels = report.materials.flatMap((m) => m.reels.map((c) => ({ ref: c.ref, size: m.size })))
  for (const d of done)
    if (!reels.some((c) => c.ref === d.coil && c.size === d.size))
      reels.push({ ref: d.coil, size: d.size })
  const coils = reels.map((c) => {
    const used = done
      .filter((d) => d.coil === c.ref && d.size === c.size)
      .reduce((sum, d) => sum + d.used, 0)
    const assigned = runs.filter((r) => r.coil === c.ref && r.pex.size === c.size)
    const pending = assigned
      .filter((r) => !r.installed)
      .reduce((sum, r) => sum + (r.allocation ?? 0), 0)
    return { ...c, used, remaining: capacity - used, pending, assigned }
  })
  const scopes = [
    { id: '', label: 'All manifolds' },
    ...report.manifolds.map((m) => ({ id: m.id, label: m.ref + ' · ' + m.name })),
  ].map((scope) => {
    const keys = runs
      .filter((r) => r.connected && (!scope.id || r.bank?.id === scope.id))
      .map((r) => r.key)
      .sort()
    return { ...scope, key: fingerprint(keys), count: keys.length }
  })
  const tests = log.tests.map((test) => ({
    ...test,
    previous: !scopes.some((s) => s.count && s.id === test.scope && s.key === test.key),
  }))
  return {
    runs,
    log,
    coils,
    capacity,
    scopes,
    tests,
    stale,
    report,
    completed: done.length - stale.length,
    walls: connectionRegion(plan.rooms, [], 0).floor,
  }
}
export type Job = ReturnType<typeof installation>
export type Run = Job['runs'][number]
// Keep extra coils separate from automatically numbered planned stock.
export function extraCoil(job: Job) {
  const used = new Set(job.coils.map((c) => c.ref))
  let n = 1
  while (used.has('X' + n)) n++
  return { ref: 'X' + n, remaining: job.capacity, pending: 0 }
}
export function recordRun(job: Job, r: Run, coil: string, used: number, day: string): Installation {
  const extra = extraCoil(job)
  const reel =
    extra.ref === coil ? extra : job.coils.find((c) => c.ref === coil && c.size === r.pex.size)
  if (
    !job.runs.includes(r) ||
    r.installed ||
    r.blocked ||
    !r.bank ||
    !r.port ||
    !r.allocation ||
    !reel ||
    !date(day) ||
    !amount(used) ||
    used <= 0 ||
    used > reel.remaining + 1e-6
  )
    throw Error('Check the route, coil and tubing used.')
  const record = {
    key: r.key,
    number: r.number,
    bank: r.bank.ref + ' · ' + r.bank.name,
    port: r.port,
    group: r.group.name,
    date: day,
    size: r.pex.size,
    coil,
    used,
  }
  return { ...job.log, done: [...job.log.done, record] }
}

// Ray intersections with the union of rooms ignore shared interior edges.
// Distances are to the first slab boundary left of and above the midpoint.
function offset(p: Point, walls: Point[][], axis: 'x' | 'y') {
  const across = axis === 'x' ? 'y' : 'x'
  let distance = Infinity
  for (const ring of walls)
    for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length]
      if (a[across] > p[across] === b[across] > p[across]) continue
      const wall = a[axis] + ((b[axis] - a[axis]) * (p[across] - a[across])) / (b[across] - a[across])
      if (wall <= p[axis]) distance = Math.min(distance, p[axis] - wall)
    }
  return Number.isFinite(distance) ? distance : null
}
export function passes(loop: Loop, walls: Point[][]) {
  const lines: { a: Point; b: Point }[] = []
  let a = loop.start
  for (const [from, to] of loop.bends) {
    lines.push({ a, b: from })
    a = to
  }
  lines.push({ a, b: loop.end })
  return lines
    .filter(({ a, b }) => Math.hypot(b.x - a.x, b.y - a.y) > 1e-5)
    .map(({ a, b }, i) => {
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      return {
        a,
        b,
        mid,
        number: i + 1,
        length: Math.hypot(b.x - a.x, b.y - a.y),
        left: offset(mid, walls, 'x'),
        top: offset(mid, walls, 'y'),
      }
    })
}
export type Pass = ReturnType<typeof passes>[number]

export function fieldCSV(job: Job, units: Units) {
  return csv([
    [
      'Recorded loop',
      'Group',
      'Manifold',
      'Port',
      'Date',
      'PEX',
      'Coil',
      'Used (' + units + ')',
      'Current loop',
      'Status',
    ],
    ...job.log.done.map((d) => {
      const current = job.runs.find((r) => r.key === d.key)
      return [
        d.number,
        d.group,
        d.bank,
        d.port,
        d.date,
        d.size,
        d.coil,
        +unitLength(d.used, units).toFixed(3),
        current?.number,
        current ? 'Installed' : 'Previous layout',
      ]
    }),
    [],
    ['Test date', 'Scope', 'Start', 'End', 'Unit', 'Minutes', 'Result', 'Operator', 'Notes', 'Layout'],
    ...job.tests.map((t) => [
      t.date,
      t.label,
      t.start,
      t.end,
      t.unit,
      t.minutes,
      t.result,
      t.operator,
      t.notes,
      t.previous ? 'Previous' : 'Current',
    ]),
  ])
}
