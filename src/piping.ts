import { validPitch, validBody } from './ports.ts'
import { checkFeeds, validFeeds, type FeedRules } from './feeds.ts'
import { wallRules, nearWall, floorBands, type Wall } from './setbacks.ts'
import { boilerLines, reserved, type Mains } from './boiler.ts'
import { coverage } from './geometry.ts'
import type { Plan, Room, Point, Units } from './model.ts'
import { lockProblem, validLock } from './manual.ts'
import { field, lockedLoops, maxPorts } from './routes.ts'
import { connectionPlanner, requiresContact, touches } from './connections.ts'
import type { Planner } from './connections.ts'
export { maxPorts }

export type Manifold = Point & {
  feeds?: FeedRules
  id: string
  name: string
  ports: number
  portPitch?: number
  bodyLength?: number
  bodyDepth?: number
  vertical: boolean
}
export type Pex = { size: string; spacing: number; limit: number; allowance: number; radius?: number }
// Undefined target means automatic. Null deliberately leaves a group unassigned.
// A zero in pins lets the allocator pick that loop's port.
export type Assignment = { target?: string | null; pins?: number[]; pex?: Pex }
export const defaults: Pex = { size: '1/2″', spacing: 9, limit: 3600, allowance: 0 }
export const sizes = ['3/8″', '1/2″', '5/8″', '3/4″', '12 mm', '16 mm', '17 mm', '20 mm']
export const pipeLength = (n: number, u: Units) =>
  +(u === 'ft' ? n / 12 : n * 0.0254).toFixed(1) + ' ' + u

export const maxManifolds = 64

export function validPex(p: Pex) {
  return (
    !!p &&
    sizes.includes(p.size) &&
    [p.limit, p.spacing, p.allowance].every(Number.isFinite) &&
    p.limit >= 12 &&
    p.limit <= 12000 &&
    p.spacing >= 1 &&
    p.spacing <= 48 &&
    p.allowance >= 0 &&
    p.allowance <= 1200 &&
    (p.radius === undefined || (Number.isFinite(p.radius) && p.radius >= 0 && p.radius <= 48))
  )
}
export function validPiping(plan: Plan, shapes: Room[]) {
  const ms = plan.manifolds ?? []
  if (
    (plan.pex !== undefined && !validPex(plan.pex)) ||
    !Array.isArray(ms) ||
    ms.length > maxManifolds ||
    !ms.every(
      (m) =>
        m &&
        typeof m.name === 'string' &&
        typeof m.id === 'string' &&
        !!m.id &&
        (m.portPitch === undefined || validPitch(m.portPitch)) &&
        validFeeds(m.feeds) &&
        Number.isInteger(m.ports) &&
        m.ports >= 1 &&
        m.ports <= maxPorts &&
        validBody(m) &&
        typeof m.vertical === 'boolean' &&
        [m.x, m.y].every((n) => Number.isFinite(n) && Math.abs(n) < 1e6),
    )
  )
    return false
  const ids = new Set(ms.map((m) => m.id))
  if (ids.size !== ms.length || shapes.some((r) => ids.has(r.id))) return false
  return shapes.every((r) => {
    const a = r.assignment
    if (a === undefined) return true
    if (!a || typeof a !== 'object' || Array.isArray(a) || r.kind !== 'group') return false
    return (
      (a.pex === undefined || validPex(a.pex)) &&
      (a.target == null || ids.has(a.target)) &&
      (a.pins === undefined ||
        (!!a.target &&
          Array.isArray(a.pins) &&
          a.pins.length <= maxPorts &&
          a.pins.every((n) => Number.isInteger(n) && n >= 0 && n <= maxPorts)))
    )
  })
}
export function withoutManifold(plan: Plan, id: string): Plan {
  return {
    ...plan,
    manifolds: plan.manifolds?.filter((m) => m.id !== id),
    zones: plan.zones?.map((r) =>
      r.assignment?.target === id ? { ...r, assignment: { pex: r.assignment.pex, target: null } } : r,
    ),
  }
}

export function estimate(net: number, pex: Pex, distance: number) {
  const floor = net / pex.spacing
  const leads = 2 * (distance + pex.allowance)
  const available = pex.limit - leads
  if (!floor) return { floor, leads, count: 0, total: 0 }
  if (available <= 0) return { floor, leads, count: 0, total: null }
  const count = Math.max(1, Math.ceil(floor / available - 1e-10))
  return { floor, leads, count, total: floor + count * leads }
}
type Port = { group: Room; loop: number }
export type CircuitPlan = ReturnType<typeof estimate> & {
  bankRef?: string
  floorTarget?: number
  group: Room
  divisions?: import('./corridor.ts').Band[]
  colorLoops?: boolean
  refreshed?: Room['lock']
  walls?: Wall[]
  reserved?: Room[]
  pex: Pex
  manifold?: Manifold
  ports: number[]
  optimization?: Plan['optimization']
  contactError?: boolean
  warning: string
}
export type Schedule = {
  mains?: Mains
  connect: Planner
  groups: CircuitPlan[]
  banks: Map<string, (Port | null)[]>
}

function netArea(plan: Plan, group: Room, net: number, pex: Pex) {
  const bands = floorBands(wallRules(plan), group, pex.spacing)
  if (!bands.length) return net
  return (
    coverage([
      group,
      ...(plan.zones ?? []).filter((z) => z.kind === 'keepout'),
      ...reserved(plan),
      ...bands,
    ]).usable.get(group.id) ?? 0
  )
}

// Try the actual endpoints for each candidate loop count. Retain the
// net-area allowance as a conservative floor budget for rectangular strips.
export function sizeFor(plan: Plan, group: Room, net: number, manifold: Manifold, connect: Planner) {
  const pex = group.assignment?.pex ?? plan.pex ?? defaults
  const initial = estimate(netArea(plan, group, net, pex), pex, 0)
  const row: CircuitPlan = {
    group,
    pex,
    walls: wallRules(plan),
    reserved: reserved(plan),
    optimization: plan.optimization,
    manifold,
    ports: [],
    warning: '',
    ...initial,
  }
  const fail = (reason: string) => ({ ...initial, manifold, reason, total: null, leads: 0 })
  if (nearWall(manifold, row.walls!))
    return fail(
      'Manifold inside the feed wall setback. Move the marker farther from the wall or adjust the feed minimum.',
    )
  if (!initial.count && net && row.walls?.length)
    return fail('Wall setbacks leave no usable floor. Check your setback distances.')
  if (!initial.count || initial.count > maxPorts) return { ...initial, manifold, reason: '' }
  let last: ReturnType<typeof estimate> | undefined
  for (let count = initial.count; count <= maxPorts; count++) {
    row.count = count
    try {
      const { loops, regular } = field(row, plan.zones ?? [], plan.routing ?? 'spiral', connect)
      if (!loops.length) {
        if (!last) return fail('No passes fit. Review spacing, clearances or group width.')
        break
      }
      if (loops.some((l) => l.blocked))
        return fail(
          'No clear path to the manifold around floor runs and keep-outs. Move the marker or split the group.',
        )
      const leads = loops.reduce((n, l) => n + l.travel + 2 * pex.allowance, 0) / loops.length
      const amount = loops.length
      const need = Math.max(
        ...loops.map(
          (l) =>
            l.travel +
            2 * pex.allowance +
            (regular && !manifold.feeds?.integrated
              ? Math.max(l.floor, initial.floor / amount)
              : l.floor),
        ),
      )
      if (loops.some((l) => l.travel + 2 * pex.allowance >= pex.limit)) break
      // Integrated leads already occupy floor area. Charge the measured
      // floor and both leads once instead of adding travel to the area estimate.
      const floor = manifold.feeds?.integrated ? loops.reduce((n, l) => n + l.floor, 0) : initial.floor
      last = { floor, leads, count: amount, total: floor + amount * leads }
      if (need <= pex.limit + 1e-6)
        return {
          ...last,
          manifold,
          reason: '',
          ...(manifold.feeds?.integrated
            ? { floorTarget: initial.floor, feedIssue: checkFeeds(manifold, loops).problem }
            : {}),
        }
      if (amount < count) break
      count = Math.max(count, amount)
    } catch (error) {
      return fail(error instanceof Error ? error.message : 'Could not plan connections.')
    }
  }
  if (last)
    return {
      ...last,
      manifold,
      reason: 'Loop limit exceeded. Split the group or move the manifold.',
    }
  return fail('No loop fits the available space or length limit. Review spacing and manifold position.')
}

export function schedule(plan: Plan, usable: Map<string, number>): Schedule {
  const mains = boilerLines(plan)
  if (mains) usable = coverage([...(plan.zones ?? []), ...mains.masks]).usable
  const connect: Planner = plan.manifolds?.length
    ? connectionPlanner(plan, plan.pex?.spacing ?? defaults.spacing)
    : () => undefined
  const ms = plan.manifolds ?? []
  const banks = new Map(ms.map((m) => [m.id, Array<Port | null>(m.ports).fill(null)]))
  const groups: CircuitPlan[] = (plan.zones ?? [])
    .filter((r) => r.kind === 'group')
    .map((group) => {
      const pex = group.assignment?.pex ?? plan.pex ?? defaults
      return {
        group,
        colorLoops: plan.colorLoops,
        pex,
        walls: wallRules(plan),
        reserved: reserved(plan),
        optimization: plan.optimization,
        ports: [],
        warning: '',
        ...estimate(netArea(plan, group, usable.get(group.id) ?? 0, pex), pex, 0),
      }
    })
  const strict = requiresContact(plan)
  function candidates(row: CircuitPlan) {
    const g = row.group
    return ms
      .filter((m) => !g.assignment?.target || g.assignment.target === m.id)
      .filter((m) => !strict || touches(g, m, plan.zones ?? []))
      .map((m) => sizeFor(plan, g, usable.get(g.id) ?? 0, m, connect))
  }
  function reject(row: CircuitPlan, message: string) {
    row.warning = message
    row.contactError = true
    row.total = null
    row.count = 0
  }
  // Locked geometry reserves its actual ports before new proposals.
  // Keep incompatible snapshots in the project so they can be restored.
  for (const row of groups) {
    const lock = row.group.lock
    if (!lock) continue
    const manifold = ms.find((m) => m.id === lock.manifold)
    // Preserve the port schedule and locked geometries. Rebuild open
    // strips and accept the combination only after a full group review.
    let loops = lockedLoops(row, lock)
    let retained = false
    if (lock.fixed) {
      retained = true
      try {
        const trial = {
          ...row,
          manifold,
          pex: { ...row.pex, spacing: lock.spacing },
          group: { ...row.group, lock: undefined },
          count: lock.runs.length,
          ports: lock.ports,
        }
        const candidate = field(trial, plan.zones ?? [], plan.routing ?? lock.pattern, connect)
        if (candidate.loops.length === loops.length) {
          const runs = candidate.loops.map(({ points, leads }, i) =>
            lock.fixed!.includes(i)
              ? { ...lock.runs[i], pattern: lock.runs[i].pattern ?? lock.pattern }
              : { points, leads },
          )
          const mixed = { ...lock, runs, pattern: candidate.pattern }
          const fresh = lockedLoops(row, mixed)
          if (
            validLock(mixed) &&
            !fresh.some((l) => l.over || l.tight || l.blocked) &&
            !lockProblem(plan, row.group, { ...mixed, fixed: undefined }, fresh)
          ) {
            row.refreshed = mixed
            loops = fresh
            retained = false
          }
        }
      } catch {
        /* The original snapshot must still pass the checks below. */
      }
    }
    const bank = manifold && banks.get(manifold.id)
    const issue =
      lockProblem(plan, row.group, lock, loops) ||
      (manifold && strict && !touches(row.group, manifold, plan.zones ?? [])
        ? 'The group must touch its manifold.'
        : '') ||
      (bank && lock.ports.some((port) => bank[port - 1] !== null)
        ? 'A locked port is unavailable.'
        : '')
    if (issue) {
      reject(row, issue + ' Restore the plan or unlock this group in Routes.')
      continue
    }
    row.count = loops.length
    row.ports = lock.ports.slice()
    row.manifold = manifold
    row.floor = loops.reduce((sum, l) => sum + l.floor, 0)
    row.total = loops.reduce((sum, l) => sum + l.total, 0)
    row.leads = (row.total - row.floor) / row.count
    if (bank) row.ports.forEach((n, i) => (bank[n - 1] = { group: row.group, loop: i }))
    const warnings = []
    if (retained)
      warnings.push(
        'Could not fit new runs around the locked loops. Keeping the last layout for this group.',
      )
    if (!manifold) warnings.push('Locked floor only. Unlock to connect a manifold.')
    if (Math.abs(lock.spacing - row.pex.spacing) > 1e-6)
      warnings.push('Spacing changed. Locked runs retain their original spacing.')
    if (loops.some((l) => l.over)) warnings.push('Locked loop exceeds the length limit.')
    row.warning = warnings.join(' ')
  }
  // Reserve pinned ports across all manual groups before filling the gaps.
  const manual = groups.filter((r) => !r.group.lock && r.group.assignment?.target)
  for (const row of manual) {
    const choice = candidates(row).find((m) => m.manifold.id === row.group.assignment!.target)
    if (!choice) {
      reject(
        row,
        'This group must touch its assigned manifold. Move the marker or edit the group boundary.',
      )
      continue
    }
    if (strict && choice.reason && choice.total === null) {
      reject(row, choice.reason)
      continue
    }
    Object.assign(row, choice)
    row.warning = choice.reason
    const bank = banks.get(choice.manifold.id)!
    row.ports = Array(Math.min(row.count, maxPorts)).fill(0)
    row.ports.forEach((_, i) => {
      const pin = row.group.assignment?.pins?.[i]
      if (!pin) return
      if (pin > bank.length || bank[pin - 1])
        row.warning = 'A selected port is unavailable. Choose a different port.'
      else {
        bank[pin - 1] = { group: row.group, loop: i }
        row.ports[i] = pin
      }
    })
  }
  function fill(row: CircuitPlan) {
    if (!row.manifold) return
    const bank = banks.get(row.manifold.id)!
    row.ports.forEach((n, i) => {
      if (n || row.group.assignment?.pins?.[i]) return
      const free = bank.indexOf(null)
      if (free < 0) return
      bank[free] = { group: row.group, loop: i }
      row.ports[i] = free + 1
    })
    if (!row.warning && row.ports.filter(Boolean).length < row.count)
      row.warning = 'Too few ports. Increase capacity or change manifold.'
  }
  manual.forEach(fill)
  // Larger automatic groups get first choice. Keep a group on one manifold.
  const auto = groups
    .filter((r) => !r.group.lock && r.group.assignment?.target === undefined)
    .sort((a, b) => b.floor - a.floor)
  for (const row of auto) {
    if (!row.floor) continue
    const options = candidates(row).sort(
      (a, b) =>
        Number('feedIssue' in a && !!a.feedIssue) - Number('feedIssue' in b && !!b.feedIssue) ||
        a.count * a.leads - b.count * b.leads,
    )
    const choice = options.find(
      (o) => !o.reason && o.count > 0 && o.count <= banks.get(o.manifold.id)!.filter((p) => !p).length,
    )
    if (!choice) {
      if (strict && !options.length) {
        reject(
          row,
          'No manifold touches this group. Place a marker on its edge or inside it, clear of keep-outs.',
        )
        continue
      }
      if (strict && options.every((o) => o.reason && o.total === null)) {
        reject(row, options[0].reason)
        continue
      }
      row.warning = !ms.length
        ? 'Place a manifold to assign this group.'
        : options.every((o) => o.reason)
          ? options[0].reason
          : options.every((o) => !o.count)
            ? 'Connection lengths exceed the loop limit.'
            : 'No single manifold has enough free ports within the loop limit.' +
              (options.length === 1
                ? ' ' +
                  options[0].manifold.name +
                  ' needs ' +
                  options[0].count +
                  ' free ports and has ' +
                  banks.get(options[0].manifold.id)!.filter((p) => !p).length +
                  '.'
                : '')
      continue
    }
    Object.assign(row, choice)
    row.ports = Array(row.count).fill(0)
    fill(row)
  }
  for (const row of groups) {
    if (ms.length > 1 && row.manifold)
      row.bankRef = 'M' + (ms.findIndex((m) => m.id === row.manifold?.id) + 1)
    if (row.contactError || row.group.lock) continue
    if (!row.floor)
      row.warning = row.walls?.length
        ? 'No usable area remains. Check wall setbacks and keep-outs.'
        : 'No usable area remains after exclusions.'
    else if (!row.count) row.warning = 'Connection lengths exhaust the loop limit.'
    else if (row.group.assignment?.target === null) {
      if (strict && !ms.some((m) => touches(row.group, m, plan.zones ?? [])))
        reject(row, 'No manifold touches this group. Move a marker onto the group.')
      else row.warning = 'No manifold assigned.'
    }
  }
  return { groups, banks, connect, mains }
}
