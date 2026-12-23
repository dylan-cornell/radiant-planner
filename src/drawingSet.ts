import { heatUnits } from './heatDisplay.ts'
import { heating } from './hydronics.ts'
import { installation, passes, type Pass, type Run } from './installation.ts'
import { bounds, type Plan, type Point, type Units } from './model.ts'
import type { Schedule } from './piping.ts'
import type { Takeoff } from './report.ts'
import type { Route } from './routes.ts'

type Bank = Takeoff['manifolds'][number]
export type PortPair = {
  port: number
  run?: Run
  reserved?: string
}
export type FeedPoint = {
  radius?: number
  run: Run
  path: 'Supply' | 'Return'
  step: number
  point: Point
  end: boolean
}
export type Sheet = { id: string; title: string } & (
  | { kind: 'Layout' }
  | { kind: 'Schedule'; runs: Run[] }
  | { kind: 'Manifolds'; bank: Bank; pairs: PortPair[] }
  | { kind: 'Feeds'; bank: Bank; points: FeedPoint[] }
  | { kind: 'Loops'; run: Run; lines: Pass[] }
  | { kind: 'Review'; messages: string[] }
)

function chunks<T>(rows: T[], count: number) {
  return Array.from({ length: Math.ceil(rows.length / count) }, (_, i) =>
    rows.slice(i * count, (i + 1) * count),
  )
}

// Both lists start at the manifold. The return lead is stored in flow order,
// so reverse a copy. Keep each port pair on one sheet whenever it fits.
function feedPages(pairs: PortPair[]) {
  const pages: FeedPoint[][] = []
  for (const { run } of pairs) {
    if (!run?.connected) continue
    const points = run.loop.leads.flatMap((path, i) => {
      const curve = run.loop.curves?.[i]
      const vertices = curve?.vertices ?? path
      const outward = i ? [...vertices].reverse() : vertices
      const fromCenter = curve?.arcs.some((a) => (i ? a.to : a.from) === outward[0])
      const start = run.loop.toPort || fromCenter ? 0 : 1
      return outward.slice(start).map(
        (point, j): FeedPoint => ({
          run,
          path: i ? 'Return' : 'Supply',
          point,
          radius: curve?.arcs.find((a) => (i ? a.to : a.from) === point)?.radius,
          step: j + start,
          end: j + start === outward.length - 1,
        }),
      )
    })
    for (const part of chunks(points, 30)) {
      const last = pages.at(-1)
      if (last && last.length + part.length <= 30) last.push(...part)
      else pages.push(part)
    }
  }
  return pages
}

// Keep drawing references stable even when only a subset is issued.
export function selectedSheets(sheets: Sheet[], excluded: Set<string>) {
  const selected = sheets.filter((s) => s.kind !== 'Review' && !excluded.has(s.id))
  return selected.length ? [...selected, ...sheets.filter((s) => s.kind === 'Review')] : []
}
export function drawingSet(plan: Plan, schedule: Schedule, routes: Route[] | undefined, units: Units) {
  const job = installation(plan, schedule, routes, units)
  const { runs, report } = job
  const sheets: Sheet[] = [{ kind: 'Layout', id: 'P1', title: 'Piping layout' }]
  const warnings = new Set(report.warnings)
  if (!runs.length)
    warnings.add('No floor runs shown. Generate routes and choose Show on plan before installation.')
  for (const run of runs) {
    if (run.blocked) warnings.add('Loop ' + run.label + ' · ' + run.group.name + ' · ' + run.status)
  }
  const design = plan.heat && runs.length ? heating(plan, routes, plan.heat, units) : undefined
  if (design) {
    for (const msg of [...design.issues, ...design.notes]) warnings.add(msg)
    for (const r of design.rooms) for (const msg of r.warnings) warnings.add(r.room.name + ' · ' + msg)
  }
  const { flow } = heatUnits(units)
  const targets = new Map(design?.ready ? design.loops.map((l) => [l.number, flow.show(l.flow)]) : [])
  const flowNote = targets.size
    ? 'Estimated design flows from Heat & flow. Confirm settings on site.'
    : plan.heat
      ? 'Flow targets unavailable. Review Heat & flow.'
      : 'Save design inputs in Heat & flow to include flow targets.'
  for (const [i, part] of chunks(runs, 12).entries()) {
    sheets.push({ kind: 'Schedule', id: 'S' + (i + 1), title: 'Loop schedule', runs: part })
  }
  const feedSheets: Sheet[] = []
  for (const bank of report.manifolds) {
    const slots = schedule.banks.get(bank.id)
    const assigned = new Map(
      runs.filter((r) => r.bank?.id === bank.id && r.port).map((r) => [r.port, r]),
    )
    const pairs = Array.from({ length: bank.ports }, (_, i) => {
      const port = i + 1,
        run = assigned.get(port),
        reservation = slots?.[i]
      const reserved = !run && reservation ? reservation.group.name : undefined
      if (reserved !== undefined)
        warnings.add(
          bank.ref + ' · Port ' + port + ' reserved for ' + reserved + ' without a floor run.',
        )
      return { port, run, reserved }
    })
    const pages = chunks(pairs, 10)
    for (const [i, part] of pages.entries()) {
      sheets.push({
        kind: 'Manifolds',
        id: bank.ref + (pages.length > 1 ? '.' + (i + 1) : ''),
        title: bank.ref === bank.name ? 'Manifold connections' : bank.name,
        bank,
        pairs: part,
      })
    }
    const feeds = feedPages(pairs)
    for (const [i, points] of feeds.entries()) {
      const id = 'F' + bank.ref.slice(1) + (feeds.length > 1 ? '.' + (i + 1) : '')
      feedSheets.push({ kind: 'Feeds', id, title: bank.ref + ' · Feed dimensions', bank, points })
    }
  }
  // Keep navigation, printed order and sheet references in agreement.
  sheets.push(...feedSheets)
  for (const run of runs) {
    const pages = chunks(passes(run.loop, job.walls), 30)
    if (!pages.length) {
      pages.push([])
      warnings.add('Loop ' + run.label + ' · No straight passes to dimension.')
    }
    for (const [i, lines] of pages.entries()) {
      sheets.push({
        kind: 'Loops',
        id: 'L' + run.label + (pages.length > 1 ? '.' + (i + 1) : ''),
        title: 'Loop ' + run.label + ' · ' + run.group.name,
        run,
        lines,
      })
    }
  }
  // Budget extra space for wrapping and preserve complete warnings on a page.
  let page = 0,
    remaining = 0
  let messages: string[] = []
  for (const message of warnings) {
    for (const part of message.match(/[\s\S]{1,840}/gu) ?? []) {
      const rows = 1 + Math.ceil(part.length / 70)
      if (rows > remaining) {
        messages = []
        sheets.push({ kind: 'Review', id: 'R' + ++page, title: 'Review before installation', messages })
        remaining = 20
      }
      messages.push(part)
      remaining -= rows
    }
  }
  return { job, units, datum: bounds(plan.rooms), sheets, targets, flowNote, warnings: [...warnings] }
}
export type DrawingSet = ReturnType<typeof drawingSet>
