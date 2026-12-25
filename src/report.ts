import { loopLabel } from './ports.ts'
import { pathLength } from './connections.ts'
import { coverage } from './geometry.ts'
import { allShapes, area } from './model.ts'
import type { Plan, Units } from './model.ts'
import type { Schedule } from './piping.ts'
import type { Route } from './routes.ts'

export const unitLength = (inches: number, units: Units) =>
  units === 'ft' ? inches / 12 : inches * 0.0254
export const smallLength = (inches: number, units: Units) =>
  +(inches * (units === 'ft' ? 1 : 25.4)).toFixed(2)
export const smallUnit = (units: Units) => (units === 'ft' ? 'in' : 'mm')
const rounded = (inches: number, units: Units) => +unitLength(inches, units).toFixed(2)

export type Cut = {
  label?: string
  number: number
  length: number
}
type Coil = { used: number; cuts: Cut[] }

// Best fit, longest continuous runs first. The reserve is uninstalled
// stock and never changes the measured circuit or its length check.
export function pack(cuts: Cut[], capacity: number, reserve: number, increment: number) {
  const coils: Coil[] = [],
    oversize: Cut[] = [],
    allocations: Cut[] = []
  let required = 0
  for (const cut of [...cuts].sort((a, b) => b.length - a.length || a.number - b.number)) {
    // Round each stock allocation up before packing, so the printed
    // allocations add up and never require more tubing than the coil holds.
    const length = Math.ceil((cut.length * (1 + reserve / 100)) / increment - 1e-8) * increment
    required += length
    if (length > capacity + 1e-6) {
      oversize.push({ ...cut, length })
      continue
    }
    const allocation = { ...cut, length }
    allocations.push(allocation)
    let best: Coil | undefined
    for (const c of coils) {
      if (c.used + length <= capacity + 1e-6 && (!best || c.used > best.used)) best = c
    }
    if (!best) {
      best = { used: 0, cuts: [] }
      coils.push(best)
    }
    best.used += length
    best.cuts.push(allocation)
  }
  // A tight first coil can leave too little space for the last few
  // loops. Try balancing the same cuts across the lower bound of coils.
  const minimum = Math.max(
    Math.ceil((allocations.reduce((sum, c) => sum + c.length, 0) - 1e-6) / capacity),
    allocations.filter((c) => c.length * 2 > capacity + 1e-6).length,
  )
  if (minimum > 0 && minimum < coils.length) {
    const balanced: Coil[] = Array.from({ length: minimum }, () => ({ cuts: [], used: 0 }))
    for (const cut of allocations) {
      const lightest = balanced.reduce((a, b) => (a.used <= b.used ? a : b))
      if (lightest.used + cut.length > capacity + 1e-6) return { coils, oversize, required }
      lightest.cuts.push(cut)
      lightest.used += cut.length
    }
    return { coils: balanced, oversize, required }
  }
  return { coils, oversize, required }
}

export function takeoff(
  plan: Plan,
  schedule: Schedule,
  routes: Route[] | undefined,
  units: Units,
  coilLength: number,
  reserve: number,
  stockUnits: Units = units,
) {
  if (
    !Number.isFinite(coilLength) ||
    coilLength <= 0 ||
    !Number.isFinite(reserve) ||
    reserve < 0 ||
    reserve > 100
  )
    throw Error('Check coil length and reserve.')
  const mains = schedule.mains
  const stats = coverage([...allShapes(plan), ...(mains?.masks ?? [])])
  const manifolds = (plan.manifolds ?? []).map((m, i) => ({
    ...m,
    ref: 'M' + (i + 1),
    area: 0,
    used: schedule.banks.get(m.id)?.filter(Boolean).length ?? 0,
    connected: 0,
  }))
  const warnings: string[] = [...(mains?.warnings ?? [])]
  if (stats.remaining > 0.01)
    warnings.push(area(stats.remaining, units) + ' of available floor is outside heating groups.')
  const stock = new Map<
    string,
    { size: string; cuts: Cut[]; estimate: number; floor: number; travel: number; extra: number }
  >()
  let number = 0
  const runs = (routes ?? []).flatMap((route) => {
    const { row, loops } = route
    const { group, pex } = row
    const bank = manifolds.find((m) => m.id === row.manifold?.id)
    if (bank) bank.area += stats.usable.get(group.id) ?? 0
    const issues = [...route.issues]
    if (!loops.length && !issues.length) issues.push('No floor route.')
    if (loops.some((l) => !l.port || l.blocked || l.leads.length !== 2) && !issues.length)
      issues.push('Incomplete connections.')
    if (issues.length) warnings.push(group.name + ' · ' + issues.join(' '))
    return loops.map((l, index) => {
      const connected = !!bank && !!l.port && !l.blocked && l.leads.length === 2
      if (bank && connected) bank.connected++
      const status =
        [
          !connected
            ? l.blocked
              ? 'Blocked'
              : !bank
                ? 'Unassigned'
                : !l.port
                  ? 'No port'
                  : 'Missing feed'
            : '',
          l.over ? 'Over limit' : '',
          l.tight ? 'Tight bend' : '',
          route.feedConflict ? 'Feed conflict' : '',
          route.crowded ? 'Feed spacing' : '',
          l.connectionOverride ? 'Connection override' : '',
          l.diagonalOverride ? 'Diagonal override (' + l.diagonalOverride + ')' : '',
        ]
          .filter(Boolean)
          .join(' · ') || (issues.length ? 'Review' : 'Connected')
      return {
        number: ++number,
        label: loopLabel(row, l.port, number),
        group,
        bank,
        port: l.port,
        pex,
        locked: !!group.lock && (!group.lock.fixed || group.lock.fixed.includes(index)),
        pattern: l.pattern ?? route.pattern,
        connected,
        status,
        spacing: group.lock?.spacing ?? pex.spacing,
        floor: l.floor,
        supply: connected ? (l.curves?.[0].length ?? pathLength(l.leads[0])) : null,
        back: connected ? (l.curves?.[1].length ?? pathLength(l.leads[1])) : null,
        extra: 2 * pex.allowance,
        total: connected ? l.total : null,
        minRadius: l.minRadius,
      }
    })
  })
  function material(size: string) {
    if (!stock.has(size))
      stock.set(size, { size, cuts: [], estimate: 0, floor: 0, travel: 0, extra: 0 })
    return stock.get(size)!
  }
  for (const run of runs) {
    if (run.total === null) continue
    const item = material(run.pex.size)
    item.cuts.push({ number: run.number, label: run.label, length: run.total })
    item.estimate += run.total
    item.floor += run.floor
    item.travel += run.supply! + run.back!
    item.extra += run.extra
  }
  if (!routes)
    for (const row of schedule.groups) {
      if (row.warning) warnings.push(row.group.name + ' · ' + row.warning)
      if (row.total && row.count) material(row.pex.size).estimate += row.total
    }
  const inchesPerUnit = 1 / unitLength(1, units)
  const capacity = coilLength * inchesPerUnit
  const assignments = new Map<number, string>()
  let coilNumber = 0
  const materials = [...stock.values()].map((item) => {
    const { coils, oversize, required } = pack(
      item.cuts,
      capacity,
      reserve,
      0.01 / unitLength(1, stockUnits),
    )
    const reels = coils.map((c) => {
      const ref = 'C' + ++coilNumber
      for (const cut of c.cuts) assignments.set(cut.number, ref)
      return { ...c, ref, remaining: Math.max(0, capacity - c.used) }
    })
    if (oversize.length)
      warnings.push(
        item.size +
          ' PEX · Loops ' +
          oversize.map((c) => c.label).join(', ') +
          ' need longer coils. Increase the coil length or reduce the reserve.',
      )
    return { ...item, reels, oversize, required }
  })
  const connected = runs.filter((r) => r.connected).length
  const total = materials.reduce((n, m) => n + m.estimate, 0)
  const required = materials.reduce((n, m) => n + m.required, 0)
  return {
    mains,
    required,
    runs,
    stats,
    manifolds,
    materials,
    warnings,
    assignments,
    connected,
    total,
    coilLength,
    stockUnits,
    reserve,
    coilCount: coilNumber,
    incomplete: !!routes && (connected !== runs.length || routes.some((r) => !r.loops.length)),
    oversized: materials.some((m) => m.oversize.length),
    units,
  }
}
export type Takeoff = ReturnType<typeof takeoff>

type Cell = string | number | null | undefined
export function csv(rows: Cell[][]) {
  // Quote fields, escape embedded quotes, and keep project-supplied text
  // from being interpreted as formulas when opening a CSV in a spreadsheet.
  function field(value: Cell) {
    let text = String(value ?? '')
    if (typeof value === 'string' && /^\s*[=+@-]/.test(text)) text = "'" + text
    return '"' + text.replaceAll('"', '""') + '"'
  }
  return '\uFEFF' + rows.map((r) => r.map(field).join(',')).join('\r\n') + '\r\n'
}

export function scheduleCSV(report: Takeoff) {
  const { units } = report
  const size = smallUnit(units)
  const len = (n: number | null) => (n === null ? '' : rounded(n, units))
  return csv([
    [
      'Loop',
      'Group',
      'Manifold',
      'Manifold name',
      'Port',
      'Pattern',
      'Locked',
      'PEX',
      'Spacing (' + size + ')',
      ...['Floor', 'Supply', 'Return', 'Extra both ends', 'Total', 'Limit'].map(
        (v) => v + ' (' + units + ')',
      ),
      'Tightest floor bend (' + size + ')',
      'Minimum radius (' + size + ')',
      'Status',
      'Coil',
    ],
    ...report.runs.map((r) => [
      r.port || r.label,
      r.group.name,
      r.bank?.ref,
      r.bank?.name,
      r.port || '',
      r.pattern,
      r.locked ? 'Yes' : 'No',
      r.pex.size,
      smallLength(r.spacing, units),
      len(r.floor),
      len(r.supply),
      len(r.back),
      len(r.extra),
      len(r.total),
      len(r.pex.limit),
      Number.isFinite(r.minRadius) ? smallLength(r.minRadius, units) : '',
      r.pex.radius ? smallLength(r.pex.radius, units) : '',
      r.status,
      report.assignments.get(r.number) ?? (r.connected ? 'Too long' : ''),
    ]),
  ])
}

export function materialCSV(report: Takeoff) {
  const { units, materials, manifolds, coilLength, reserve } = report
  const rows: Cell[][] = [['Item', 'Size or reference', 'Quantity', 'Unit', 'Details']]
  for (const m of materials) {
    rows.push([
      'PEX',
      m.size,
      rounded(m.estimate, units),
      units,
      m.cuts.length ? 'Connected runs only' : 'Preliminary estimate',
    ])
    if (!m.cuts.length) continue
    rows.push([
      'Manifold connections',
      m.size,
      2 * m.cuts.length,
      'ends',
      'Two ends per connected loop',
    ])
    rows.push([
      'PEX with reserve',
      m.size,
      rounded(m.required, units),
      units,
      reserve + '% reserve per loop',
    ])
    for (const reel of m.reels)
      rows.push([
        'Coil ' + reel.ref,
        m.size,
        coilLength,
        units,
        reel.cuts
          .map((c) => 'Loop ' + c.label + ' (' + rounded(c.length, units) + ' ' + units + ')')
          .join(', ') +
          ' · ' +
          rounded(reel.remaining, units) +
          ' ' +
          units +
          ' left over',
      ])
    for (const c of m.oversize)
      rows.push([
        'Longer coil required',
        m.size,
        rounded(c.length, units),
        units,
        'Loop ' + c.label + ' including reserve',
      ])
  }
  for (const m of manifolds)
    rows.push([
      'Manifold',
      m.ref,
      1,
      'each',
      m.name + ' · ' + m.ports + ' ports · ' + m.used + ' assigned',
    ])
  if (report.mains) {
    const { boiler, branches } = report.mains
    rows.push([
      'Boiler',
      'B',
      1,
      'each',
      smallLength(boiler.spacing, units) +
        ' ' +
        smallUnit(units) +
        ' centers, ' +
        smallLength(boiler.clearance, units) +
        ' ' +
        smallUnit(units) +
        ' side clearance',
    ])
    for (const { ref, pair } of branches)
      if (pair) {
        rows.push(['Boiler supply', ref, rounded(pair.supplyLength, units), units, 'Plan length only'])
        rows.push(['Boiler return', ref, rounded(pair.returnLength, units), units, 'Plan length only'])
      }
  }
  for (const message of report.warnings) rows.push(['Review', '', '', '', message])
  return csv(rows)
}
