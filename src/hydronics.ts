import { loopLabel } from './ports.ts'
import { boilerLines } from './boiler.ts'
import { catalogue, inch, type HeatSettings } from './heatSettings.ts'
import { measureFloor } from './heatFloor.ts'
import type { Plan, Units } from './model.ts'
import { defaults } from './piping.ts'
import type { Loop, Route } from './routes.ts'

const gravity = 9.80665
const surfaceFilm = 10 // W/m²K, combined convection and radiation
const sum = (ns: number[]) => ns.reduce((n, v) => n + v, 0)
export function water(temp: number) {
  // Pure water near atmospheric pressure, density in kg/m³ and viscosity in Pa s.
  const rho = 1000 * (1 - ((temp + 288.9414) / (508929.2 * (temp + 68.12963))) * (temp - 3.9863) ** 2)
  const mu = 2.414e-5 * 10 ** (247.8 / (temp + 133.15))
  return { rho, mu, cp: 4180 }
}

// SI volume flow (m³/s), metres of actual pipe, bore in millimetres.
export function friction(
  flow: number,
  metres: number,
  bore: number,
  temperature: number,
  fittings = 0,
) {
  const { rho, mu } = water(temperature)
  const d = bore / 1000
  const velocity = (4 * flow) / (Math.PI * d * d)
  const re = (rho * velocity * d) / mu
  if (!flow) return { velocity: 0, re: 0, head: 0, pressure: 0 }
  const turbulent = (r: number) => 0.25 / Math.log10(0.0000015 / (3.7 * d) + 5.74 / r ** 0.9) ** 2
  // Darcy factor, linear interpolation between 2300 and 4000.
  const factor =
    re < 2300
      ? 64 / re
      : re >= 4000
        ? turbulent(re)
        : 64 / 2300 + ((turbulent(4000) - 64 / 2300) * (re - 2300)) / 1700
  const head = (((factor * metres * (1 + fittings / 100)) / d) * velocity ** 2) / (2 * gravity)
  return { velocity, re, head, pressure: rho * gravity * head }
}

export function tube(h: HeatSettings, size: string) {
  const spec = catalogue.find((c) => c.size === size)!
  return { ...spec, id: h.bores.find((b) => b.size === size)?.id ?? spec.id }
}

// Screening model for parallel isothermal line sources in a homogeneous
// slab. Add PEX wall and finish resistances and a room-side surface film.
// The water-to-room log mean is used for the average output.
export function slabOutput(h: HeatSettings, air: number, cover: number, spacing: number, size: string) {
  const { od, id } = tube(h, size)
  const r = od / 2000
  const spread =
    (spacing / (2 * Math.PI * h.conductivity)) *
    Math.log((spacing / (Math.PI * r)) * Math.sinh((2 * Math.PI * h.depth) / spacing))
  const pipe = (spacing * Math.log(od / id)) / (2 * Math.PI * 0.4)
  const resistance = spread + pipe + cover + 1 / surfaceFilm
  if (h.supply <= h.back || h.back <= air) return 0
  const delta = (h.supply - h.back) / Math.log1p((h.supply - h.back) / (h.back - air))
  return delta / resistance
}
export function heating(
  plan: Plan,
  routes: Route[] | undefined,
  h: HeatSettings,
  units: Units,
  floor = measureFloor(plan, routes),
) {
  const issues: string[] = [],
    notes: string[] = []
  const loads = new Map<Loop, number>()
  const rise = h.supply - h.back,
    mean = (h.supply + h.back) / 2
  const { rho, cp } = water(mean)
  const flowFor = (q: number) => (temperatureOK ? q / (cp * rise * rho) : 0)
  const temperatureOK =
    rise > 0 &&
    floor.every(({ room }) => h.back > (h.rooms.find((r) => r.id === room.id)?.indoor ?? h.indoor))
  if (!temperatureOK)
    issues.push('Supply must be warmer than return, and return warmer than every heated room.')
  if (!routes?.some((r) => r.loops.length))
    issues.push(
      'Generate connected routes and choose Show on plan to calculate circuit and pump targets.',
    )
  const pitches =
    units === 'ft' ? [12, 10, 9, 8, 6, 4].map((n) => n * inch) : [0.3, 0.25, 0.2, 0.15, 0.1]
  const rooms = floor.map(({ room, floor, net, active, portions, outside, glass, doors }) => {
    const input = h.rooms.find((r) => r.id === room.id)
    const air = input?.indoor ?? h.indoor,
      height = input?.height ?? h.height,
      cover = input?.cover ?? h.cover
    const glazing = input?.glassArea ?? glass * Math.min(height, h.glassHeight)
    const doorArea = input?.doorArea ?? doors * Math.min(height, h.doorHeight)
    const solid = outside * height - glazing - doorArea
    const delta = Math.max(0, air - h.outdoor)
    const envelope = Math.max(0, solid) * h.wall * delta
    const openings = (glazing * h.window + doorArea * h.door) * delta
    const roof = floor * h.ceiling * delta
    const edge = outside * h.edge * delta
    const airLoss = ((1.2 * 1005 * h.ach * floor * height) / 3600) * delta
    const computed = envelope + openings + roof + edge + airLoss
    const load = input?.load ?? computed
    if (input?.load === undefined) {
      if (air <= h.outdoor)
        issues.push(room.name + ' · Outdoor design temperature must be below room temperature.')
      if (solid < -1e-5)
        issues.push(room.name + ' · Window and door area exceeds the exposed wall area.')
    }
    const area = active || net
    const flux = area ? load / area : 0
    const surface = air + flux / surfaceFilm
    const sizes = portions.length
      ? [...new Set(portions.map((p) => p.size))]
      : [(plan.pex ?? defaults).size]
    const possible = area > 0 && load > 0 && surface <= h.maxSurface && temperatureOK
    const meetsLoad = (s: number) => sizes.every((size) => slabOutput(h, air, cover, s, size) >= flux)
    const surfaceSafe = (s: number) =>
      sizes.every((size) => air + slabOutput(h, air, cover, s, size) / surfaceFilm <= h.maxSurface)
    const suggested = possible ? pitches.find((s) => meetsLoad(s) && surfaceSafe(s)) : undefined
    const capacity = temperatureOK
      ? sum(portions.map((p) => p.area * slabOutput(h, air, cover, p.spacing, p.size)))
      : 0
    const actual = [...new Set(portions.map((p) => p.spacing))]
    const warnings: string[] = []
    if (load > 0 && area === 0) issues.push(room.name + ' · No floor available for heating.')
    if (load > 0 && !active && routes?.length)
      issues.push(room.name + ' · No heating group covers this room.')
    if (active > 0 && net - active > 0.01 * net)
      warnings.push('Only part of the usable floor is grouped. The full load is assigned to that area.')
    if (load > 0 && surface > h.maxSurface)
      warnings.push('Required surface temperature exceeds the limit. Check supplemental heat.')
    else if (possible && !suggested)
      warnings.push(
        pitches.some(meetsLoad)
          ? 'No tested pitch meets the load within the surface limit. Check water temperatures and controls.'
          : 'No tested pitch meets the load. Check the assembly or supplemental heat.',
      )
    if (active && temperatureOK && capacity + 1e-6 < load)
      warnings.push('Current spacing may deliver less than the required heat.')
    if (
      temperatureOK &&
      portions.some(
        (p) => air + slabOutput(h, air, cover, p.spacing, p.size) / surfaceFilm > h.maxSurface,
      )
    )
      warnings.push('Continuous output could exceed the surface limit. Check temperature controls.')
    for (const part of portions) {
      const n = sum(part.weights.map((w) => w.length))
      if (!n && load > 0 && routes?.length)
        issues.push(room.name + ' · Missing floor runs in ' + part.group.name + '.')
      for (const w of part.weights)
        loads.set(w.loop, (loads.get(w.loop) ?? 0) + (((load * part.area) / active) * w.length) / n)
    }
    return {
      room,
      air,
      height,
      cover,
      glazing,
      doorArea,
      solid,
      outside,
      floor,
      net,
      active,
      area,
      flux,
      surface,
      computed,
      load,
      envelope,
      openings,
      roof,
      edge,
      airLoss,
      suggested,
      actual,
      capacity,
      warnings,
      manual: input?.load !== undefined,
    }
  })
  const total = sum(rooms.map((r) => r.load))
  if (!total) issues.push('No positive heating load. Review the room inputs.')
  const mains = boilerLines(plan)
  if (mains?.warnings.length) issues.push(...mains.warnings)
  let number = 0
  const loops = (routes ?? []).flatMap((r) => {
    const m = r.row.manifold
    const blocked =
      !m ||
      r.feedConflict ||
      r.crowded ||
      r.row.contactError ||
      !r.loops.length ||
      r.loops.length !== r.row.count ||
      r.loops.some((l) => l.blocked || l.over || l.tight || l.leads.length !== 2 || !l.port)
    if (blocked) issues.push(r.row.group.name + ' · Resolve the routing or port warnings first.')
    else for (const msg of r.issues) notes.push(r.row.group.name + ' · ' + msg)
    return r.loops.map((l) => {
      const load = loads.get(l) ?? 0,
        flow = flowFor(load)
      const size = r.row.pex.size,
        bore = tube(h, size).id
      const loss = friction(flow, l.total * inch, bore, mean, h.fittings)
      const id = ++number
      const label = loopLabel(r.row, l.port, id)
      if (!load) notes.push('Loop ' + label + ' has no assigned demand. Check its room and coverage.')
      if (loss.velocity > 1.2)
        notes.push('Loop ' + label + ' exceeds 1.2 m/s. Check velocity and pipe size.')
      return {
        number: id,
        label,
        group: r.row.group.name,
        bank: m?.id,
        port: l.port,
        load,
        flow,
        size,
        bore,
        metres: l.total * inch,
        ...loss,
      }
    })
  })
  const banks = (plan.manifolds ?? [])
    .map((m, i) => {
      const runs = loops.filter((l) => l.bank === m.id)
      const flow = sum(runs.map((l) => l.flow))
      const pair = mains?.branches.find((b) => b.id === m.id)?.pair
      const metres = pair ? (pair.supplyLength + pair.returnLength) * inch : 0
      const loss = friction(flow, metres, h.mainID, mean, h.fittings)
      const head = Math.max(0, ...runs.map((l) => l.head)) + loss.head
      const ref = 'M' + (i + 1)
      if (metres && loss.velocity > 1.2) notes.push(ref + ' · Review branch velocity above 1.2 m/s.')
      return { id: m.id, ref, name: m.name, flow, metres, branch: loss.head, head, runs }
    })
    .filter((b) => b.runs.length)
  const flow = flowFor(total)
  if (routes?.length && Math.abs(total - sum(loops.map((l) => l.load))) > 1e-5)
    issues.push('Some room demand could not be assigned to loops.')
  const shared = friction(flow, h.common, h.mainID, mean, h.fittings)
  if (!h.extra)
    notes.push(
      'Equipment head is zero. Add boiler, valve and manifold losses at design flow in Settings.',
    )
  if (h.common && shared.velocity > 1.2) notes.push('Review common pipe velocity above 1.2 m/s.')
  const worst = Math.max(0, ...banks.map((b) => b.head))
  const duty = worst + shared.head + h.extra
  const ready = issues.length === 0 && banks.length > 0
  const targets = loops.map((l) => {
    const bank = banks.find((b) => b.id === l.bank)
    const path = l.head + (bank?.branch ?? 0)
    return { ...l, ref: bank?.ref ?? '—', path, trim: Math.max(0, worst - path) }
  })
  return {
    rooms,
    loops: targets,
    banks,
    total,
    flow,
    ready,
    temperatureOK,
    shared: shared.head,
    worst,
    duty,
    pressure: duty * rho * gravity,
    issues: [...new Set(issues)],
    notes: [...new Set(notes)],
  }
}
export type Heating = ReturnType<typeof heating>
