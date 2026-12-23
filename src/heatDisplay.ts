import { btu, foot, inch, type HeatKey, type HeatSettings } from './heatSettings.ts'
import { tube, type Heating } from './hydronics.ts'
import type { Plan, Units } from './model.ts'
import { defaults } from './piping.ts'
import { csv } from './report.ts'

function dimension(unit: string, factor = 1, digits = 2, offset = 0) {
  const convert = (v: number) => v * factor + offset
  const number = (v: number) => +convert(v).toFixed(digits)
  const show = (v: number) =>
    number(v).toLocaleString('en-US', { maximumFractionDigits: digits }) + ' ' + unit
  return { unit, convert, number, show, read: (v: number) => (v - offset) / factor }
}
export type Dimension = ReturnType<typeof dimension>
export function heatUnits(units: Units) {
  const us = units === 'ft',
    a = us ? foot : 1
  return {
    temp: us ? dimension('°F', 1.8, 1, 32) : dimension('°C', 1, 1),
    load: us ? dimension('Btu/h', btu, 0) : dimension('W', 1, 0),
    flux: us ? dimension('Btu/(h·ft²)', btu * foot ** 2, 1) : dimension('W/m²', 1, 1),
    flow: us ? dimension('gpm', 15850.32314) : dimension('L/min', 60000),
    pressure: us ? dimension('psi', 1 / 6894.757293) : dimension('kPa', 1 / 1000),
    speed: dimension(units + '/s', 1 / a),
    length: dimension(units, 1 / a),
    area: dimension(units + '²', 1 / a ** 2, 1),
    pitch: us ? dimension('in', 1 / inch, 2) : dimension('mm', 1000, 1),
    bore: us ? dimension('in', 1 / 25.4, 4) : dimension('mm'),
    u: us ? dimension('Btu/(h·ft²·°F)', (btu * foot ** 2) / 1.8, 4) : dimension('W/(m²·K)', 1, 3),
    edge: us ? dimension('Btu/(h·ft·°F)', (btu * foot) / 1.8, 3) : dimension('W/(m·K)', 1, 3),
    r: us ? dimension('R', 1.8 / (btu * foot ** 2), 3) : dimension('m²·K/W', 1, 3),
  }
}
export function heatFields(units: Units) {
  const { temp, length, pitch, bore, u, edge, r } = heatUnits(units)
  const sections: { title: string; hint: string; fields: [HeatKey, string, Dimension][] }[] = [
    {
      title: 'Design temperatures',
      hint: 'Use local winter design conditions and the water temperatures at the floor circuits.',
      fields: [
        ['outdoor', 'Outdoors', temp],
        ['indoor', 'Indoors', temp],
        ['supply', 'Supply', temp],
        ['back', 'Return', temp],
      ],
    },
    {
      title: 'Building envelope',
      hint: 'U-values measure heat transfer. Use zero where there is no temperature difference. Use the slab edge F-factor for ground losses.',
      fields: [
        ['height', 'Room height', length],
        ['glassHeight', 'Window height', length],
        ['doorHeight', 'Door height', length],
        ['ach', 'Air changes', dimension('ACH')],
        ['wall', 'Wall U', u],
        ['window', 'Window U', u],
        ['door', 'Door U', u],
        ['ceiling', 'Ceiling U', u],
        ['edge', 'Slab edge F', edge],
      ],
    },
    {
      title: 'Slab & finish',
      hint: 'Depth is from tube center to the top of the slab. Include the finish and underlay in the floor resistance.',
      fields: [
        ['cover', 'Floor resistance', r],
        ['depth', 'Tube depth', pitch],
        ['conductivity', 'Conductivity', dimension('W/(m·K)')],
        ['maxSurface', 'Surface limit', temp],
      ],
    },
    {
      title: 'Circulator & piping',
      hint: 'Common length includes both directions outside drawn branches. Use the same bore for common and branch pipes. Add head for equipment, valves and other losses at design flow.',
      fields: [
        ['common', 'Common length', length],
        ['mainID', 'Main inside diameter', bore],
        ['extra', 'Equipment head', length],
        ['fittings', 'Fittings allowance', dimension('%')],
      ],
    },
  ]
  return sections
}
export function tubesUsed(plan: Plan, h: HeatSettings) {
  const base = plan.pex ?? defaults
  return [
    ...new Set([
      base.size,
      ...(plan.zones ?? []).flatMap((g) => (g.assignment?.pex ? [g.assignment.pex.size] : [])),
    ]),
  ].map((size) => tube(h, size))
}
export const scope =
  'Preliminary estimates for water in a slab. Verify room loads, finish limits, tubing output and actual component losses with manufacturer data before selecting equipment.'
export const method =
  'Assumes exposed walls and ceiling, slab edge loss and air exchange. Spacing assumes uniform coverage of the grouped or available floor. Check actual gaps and setbacks on the plan. Flow uses the supply–return difference. Head uses Darcy–Weisbach friction and the highest-loss parallel path.'
export function heatingCSV(plan: Plan, h: HeatSettings, d: Heating, units: Units) {
  const { load, area, temp, r, flow, length, pressure, speed, pitch, flux, bore } = heatUnits(units)
  const num = load.number,
    len = length.number
  return csv([
    ['Heating design', plan.name],
    [scope],
    [method],
    ['Room demand', num(d.total), load.unit],
    ['Required flow', d.temperatureOK ? flow.number(d.flow) : null, flow.unit],
    ['Pump head', d.ready ? len(d.duty) : null, length.unit],
    ['Pump differential', d.ready ? pressure.number(d.pressure) : null, pressure.unit],
    ['Critical path', d.ready ? len(d.worst) : null, length.unit],
    ['Common loss', d.ready ? len(d.shared) : null, length.unit],
    ...d.issues.map((s) => ['Incomplete', s]),
    ...d.notes.map((s) => ['Review', s]),
    [],
    [
      'Room',
      'Floor ' + area.unit,
      'Exposed wall length ' + length.unit,
      'Window ' + area.unit,
      'Door ' + area.unit,
      'Height ' + length.unit,
      'Indoor ' + temp.unit,
      'Finish ' + r.unit,
      'Wall ' + load.unit,
      'Openings ' + load.unit,
      'Ceiling ' + load.unit,
      'Edge ' + load.unit,
      'Air ' + load.unit,
      'Calculated ' + load.unit,
      'Design ' + load.unit,
      'Source',
      'Available ' + area.unit,
      'Grouped ' + area.unit,
      'Needed ' + flux.unit,
      'Surface ' + temp.unit,
      'Current ' + pitch.unit,
      'Suggested ' + pitch.unit,
      'Potential ' + load.unit,
      'Review',
    ],
    ...d.rooms.map((a) => [
      a.room.name,
      area.number(a.floor),
      len(a.outside),
      area.number(a.glazing),
      area.number(a.doorArea),
      len(a.height),
      temp.number(a.air),
      r.number(a.cover),
      num(a.envelope),
      num(a.openings),
      num(a.roof),
      num(a.edge),
      num(a.airLoss),
      num(a.computed),
      num(a.load),
      a.manual ? 'Entered' : 'Calculated',
      area.number(a.net),
      area.number(a.active),
      a.area ? flux.number(a.flux) : null,
      a.area ? temp.number(a.surface) : null,
      a.actual.map(pitch.number).join(' / '),
      a.suggested ? pitch.number(a.suggested) : null,
      d.temperatureOK && a.active ? num(a.capacity) : null,
      a.warnings.join(' '),
    ]),
    [],
    [
      'Ref',
      'Manifold',
      'Flow ' + flow.unit,
      'Branch pair ' + length.unit,
      'Branch head ' + length.unit,
      'Including worst loop ' + length.unit,
    ],
    ...d.banks.map((b) => [
      b.ref,
      b.name,
      d.ready ? flow.number(b.flow) : null,
      len(b.metres),
      d.ready ? len(b.branch) : null,
      d.ready ? len(b.head) : null,
    ]),
    [],
    [
      'Loop',
      'Group',
      'Manifold',
      'Port',
      'PEX',
      'Inside ' + bore.unit,
      'Length ' + length.unit,
      'Load ' + load.unit,
      'Target ' + flow.unit,
      'Velocity ' + speed.unit,
      'Drop ' + pressure.unit,
      'Head ' + length.unit,
      'With branch ' + length.unit,
      'Balance head ' + length.unit,
    ],
    ...d.loops.map((l) => [
      l.port || l.label,
      l.group,
      l.ref,
      l.port,
      l.size,
      bore.number(l.bore),
      len(l.metres),
      num(l.load),
      ...(d.ready
        ? [
            flow.number(l.flow),
            speed.number(l.velocity),
            pressure.number(l.pressure),
            len(l.head),
            len(l.path),
            l.flow ? len(l.trim) : null,
          ]
        : [null, null, null, null, null, null]),
    ]),
    [],
    ['Project settings', 'Value', 'Unit'],
    ...heatFields(units).flatMap((s) =>
      s.fields.map(([k, label, u]) => [label, u.number(h[k]), u.unit]),
    ),
    ...tubesUsed(plan, h).map((t) => [t.size + ' inside diameter', bore.number(t.id), bore.unit]),
  ])
}
