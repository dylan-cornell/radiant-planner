import { loopLabel, manifoldCorners, manifoldBounds } from './ports.ts'
import { vertices, clearancePaths } from './geometry.ts'
import type { Plan, Point, Units } from './model.ts'
import type { Route, Loop } from './routes.ts'
import { boilerLines } from './boiler.ts'

// DXF uses a right-handed coordinate system. The SVG plan has Y increasing down.
export function drawing(plan: Plan, routes: Route[] | undefined, units: Units) {
  const scale = units === 'ft' ? 1 : 25.4
  const parts: (number | string)[] = []
  const add = (...data: (number | string)[]) => {
    parts.push(...data)
  }
  const coord = (p: Point) => add(10, +(p.x * scale).toFixed(6), 20, +(-p.y * scale).toFixed(6))
  const layers = new Map([
    ['0', 7],
    ['WALLS', 7],
    ['GROUPS', 3],
    ['KEEP_OUT', 1],
    ['CLEARANCE', 6],
    ['SUPPLY', 1],
    ['RETURN', 5],
    ['EQUIPMENT', 4],
    ['LABELS', 7],
  ])
  let handle = 256
  const id = () => (handle++).toString(16).toUpperCase()
  let n = 0
  for (const route of routes ?? [])
    for (const loop of route.loops)
      layers.set('LOOP_' + loopLabel(route.row, loop.port, ++n), [3, 5, 6, 2, 4, 30][(n - 1) % 6])
  add(
    0,
    'SECTION',
    2,
    'HEADER',
    9,
    '$ACADVER',
    1,
    'AC1015',
    9,
    '$INSUNITS',
    70,
    scale === 1 ? 1 : 4,
    0,
    'ENDSEC',
  )
  add(
    0,
    'SECTION',
    2,
    'TABLES',
    0,
    'TABLE',
    2,
    'LAYER',
    5,
    '10',
    330,
    '0',
    100,
    'AcDbSymbolTable',
    70,
    layers.size,
  )
  for (const [name, color] of layers)
    add(
      0,
      'LAYER',
      5,
      id(),
      330,
      '10',
      100,
      'AcDbSymbolTableRecord',
      100,
      'AcDbLayerTableRecord',
      2,
      name,
      70,
      0,
      62,
      color,
      6,
      'CONTINUOUS',
    )
  add(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES')
  function line(layer: string, points: Point[], closed = false, bulge?: Map<Point, number>) {
    const path = points.filter(
      (p, i) => !i || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > 1e-7 || bulge?.has(p),
    )
    if (path.length < 2) return
    add(
      0,
      'LWPOLYLINE',
      5,
      id(),
      100,
      'AcDbEntity',
      8,
      layer,
      100,
      'AcDbPolyline',
      90,
      path.length,
      70,
      closed ? 1 : 0,
    )
    for (const p of path) {
      coord(p)
      if (bulge?.has(p)) add(42, bulge.get(p)!)
    }
  }
  function label(p: Point, text: string) {
    add(0, 'TEXT', 5, id(), 100, 'AcDbEntity', 8, 'LABELS', 100, 'AcDbText')
    coord(p)
    add(40, 3 * scale, 1, text, 100, 'AcDbText')
  }
  function marker(p: Point, text: string) {
    add(0, 'CIRCLE', 5, id(), 100, 'AcDbEntity', 8, 'EQUIPMENT', 100, 'AcDbCircle')
    coord(p)
    add(40, 3 * scale)
    label({ x: p.x + 4, y: p.y }, text)
  }
  for (const r of plan.rooms) line('WALLS', vertices(r), true)
  for (const z of plan.zones ?? []) {
    line(z.kind === 'group' ? 'GROUPS' : 'KEEP_OUT', vertices(z), true)
    if (z.kind === 'keepout' && z.clearance)
      for (const path of clearancePaths(z)) line('CLEARANCE', path, true)
  }
  plan.manifolds?.forEach((m, i) => {
    const b = manifoldBounds(m)
    line('EQUIPMENT', manifoldCorners(m), true)
    label({ x: b.x + b.w + 2, y: m.y }, 'M' + (i + 1))
  })
  if (plan.boiler) marker(plan.boiler, 'Boiler')
  for (const { pair } of boilerLines(plan)?.branches ?? [])
    if (pair) {
      line('SUPPLY', pair.supply)
      line('RETURN', pair.back)
    }
  function floor(l: Loop, index: string) {
    // Consecutive quarter turns share a tangent point on a hairpin.
    const path: Point[] = [l.start]
    const arcs = new Map<Point, number>()
    for (const [i, [a, b]] of l.bends.entries()) {
      const mid = l.trace[2 + i * 3]
      const turn = (mid.x - a.x) * (b.y - a.y) - (mid.y - a.y) * (b.x - a.x)
      const prev = path.at(-1)!
      if (Math.hypot(a.x - prev.x, a.y - prev.y) > 1e-7) path.push(a)
      arcs.set(path.at(-1)!, -Math.sign(turn) * Math.tan(Math.PI / 8))
      path.push(b)
    }
    path.push(l.end)
    line('LOOP_' + index, path, false, arcs)
    label(l.start, 'L' + index)
    if (l.leads.length === 2) {
      l.leads.forEach((ps, i) => {
        const curve = l.curves?.[i]
        const bulges = curve && new Map(curve.arcs.map((b) => [b.from, -Math.tan(b.sweep / 4)]))
        line(i ? 'RETURN' : 'SUPPLY', curve?.vertices ?? ps, false, bulges)
      })
    }
  }
  n = 0
  for (const route of routes ?? [])
    for (const loop of route.loops) floor(loop, loopLabel(route.row, loop.port, ++n))
  add(0, 'ENDSEC', 0, 'EOF')
  return parts.join('\r\n') + '\r\n'
}
