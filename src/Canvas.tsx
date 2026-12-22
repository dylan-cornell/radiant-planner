import { BoilerLayer } from './BoilerLayer.tsx'
import { boilerId } from './boiler.ts'
import { RouteLayer } from './RouteLayer.tsx'
import type { Route } from './routes.ts'
import type { Manifold, Schedule } from './piping.ts'
import {
  clearancePaths,
  color,
  coverage,
  footprint,
  inside,
  labelPoint,
  palette,
  reshape,
  vertices,
} from './geometry.ts'
import { useState, useLayoutEffect, useRef, useImperativeHandle } from 'react'
import type { PointerEvent as PE, Ref } from 'react'
import {
  Heater,
  Plus,
  Minus,
  Maximize,
  MousePointer2,
  Hand,
  SquarePlus,
  Ruler,
  SlidersVertical,
  Pentagon,
  Flame,
  Ban,
  Undo2,
  X,
  Check,
} from 'lucide-react'
import { area, bottom, bounds, clamp, length, near, resize, right, problem } from './model.ts'
import type { Room, Point, Units, Opening, Side } from './model.ts'

export type Tool =
  | 'boiler'
  | 'manifold'
  | 'polygon'
  | 'group'
  | 'keepout'
  | 'select'
  | 'draw'
  | 'pan'
  | 'measure'
export type CanvasHandle = {
  fit: (rooms: Room[], manifolds?: Manifold[]) => void
  exportSVG: () => string
  cancel: () => void
}
type Props = {
  routes?: Route[]
  piping: boolean
  manifolds: Manifold[]
  schedule: Schedule
  active: string
  placeBoiler: (pos: Point) => void
  place: (pos: Point, manifold?: Manifold) => void

  heating: boolean
  rooms: Room[]
  selected?: Room
  select: (id: string) => void
  update: (rooms: Room[]) => void
  tool: Tool
  setTool: (tool: Tool) => void
  units: Units
  snap: boolean
  step: number
  dimensions: boolean
  edit: (id: string, field: 'w' | 'h') => void
  notify: (s: string) => void
  ref: Ref<CanvasHandle>
}
type Camera = Point & { s: number }
type Gesture = {
  boiler?: Point
  manifold?: Manifold
  op: 'boiler' | 'manifold' | 'trace' | 'pan' | 'drag' | 'draw' | 'measure' | 'pinch'
  start: Point
  cam: Camera
  room?: Room
  handle?: string
  dist?: number
}
const ink = '#253244',
  orange = '#ef5a26'
const mid = (p: Point, q: Point) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })
const distance = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y)
const world = (p: Point, c: Camera) => ({ x: (p.x - c.x) / c.s, y: (p.y - c.y) / c.s })
const project = (p: Point, c: Camera) => ({ x: p.x * c.s + c.x, y: p.y * c.s + c.y })
const scaleAt = (p: Point, c: Camera, factor: number, center = p) => {
  const s = clamp(c.s * factor, 0.01, 16),
    a = world(p, c)
  return { s, x: center.x - s * a.x, y: center.y - s * a.y }
}
function fitView(rooms: Room[], w: number, h: number, manifolds: Manifold[]) {
  if (manifolds.length)
    rooms = [...rooms, ...manifolds.map((m) => ({ ...m, w: 0, h: 0, openings: [] }))]

  const b = rooms.length ? bounds(rooms) : { x: 0, y: 0, w: 360, h: 240 }
  const mobile = w < 650
  const s = Math.min((w - (mobile ? 88 : 165)) / b.w, (h - (mobile ? 182 : 235)) / b.h, 3.5)
  const zoom = Math.max(0.01, s)
  return { x: (w - b.w * zoom) / 2 - b.x * zoom, y: (h - b.h * zoom) / 2 - b.y * zoom + 7, s: zoom }
}
function OpeningShape({
  o,
  w,
  h,
  stroke,
  scale,
}: {
  o: Opening
  w: number
  h: number
  stroke: number
  scale: number
}) {
  const { side, kind, fraction } = o
  const l = side === 'n' || side === 's' ? w : h
  const d = Math.min(o.width * scale, l * Math.min(fraction, 1 - fraction) * 1.75)
  const a = l * fraction - d / 2
  const t = {
    n: '',
    s: 'translate(0 ' + h + ') scale(1 -1)',
    w: 'matrix(0 1 1 0 0 0)',
    e: 'matrix(0 1 -1 0 ' + w + ' 0)',
  }[side]
  return (
    <g transform={t} pointerEvents="none">
      <g transform={'translate(' + a + ' 0)'} stroke={ink} strokeWidth="1.4" fill="white">
        <rect x="0" y={-stroke / 2} width={d} height={stroke} />
        {kind === 'window' ? (
          <path d={'M0 0h' + d} strokeWidth="1" />
        ) : (
          <>
            <path d={'M1 0V' + d} strokeWidth="2.8" />
            <path
              d={'M0 ' + d + 'A' + d + ' ' + d + ' 0 0 0 ' + d + ' 0'}
              stroke="#697582"
              fill="none"
              strokeWidth="1.25"
            />
            <path d={'M1 0H' + (d - 1)} stroke="white" strokeWidth={stroke + 1.5} />
          </>
        )}
      </g>
    </g>
  )
}
type Down = (e: PE, r?: Room, h?: string) => void
function coords(pts: Point[], cam: Camera) {
  return pts
    .map((p) => {
      const v = project(p, cam)
      return v.x + ',' + v.y
    })
    .join(' ')
}
function ShapeLabel({
  r,
  c,
  units,
  obstacles,
  net,
  circuit,
}: {
  circuit?: string
  r: Room
  c: Camera
  units: Units
  obstacles: Room[]
  net?: number
}) {
  const w = r.w * c.s,
    h = r.h * c.s
  if (w < 54 || h < 35) return null
  const pos = labelPoint(r, obstacles)
  if (!pos) return null
  const { x, y } = project(pos, c)
  const font = clamp(w / 10, 10, r.kind ? 15 : 18)
  const span = 2 * Math.min(pos.x - r.x, right(r) - pos.x) * c.s
  const max = Math.max(3, Math.floor((span - 14) / (font * 0.62)))
  const text = r.name.length > max ? r.name.slice(0, max - 1) + '…' : r.name
  const full = h > 46 && span > 67
  const badge = circuit && h > 76 && span > 100
  return (
    <g
      textAnchor="middle"
      transform={'translate(' + x + ' ' + (badge ? y - 11 : y) + ')'}
      pointerEvents="none"
      stroke={r.kind ? '#fff' : '#f8fafc'}
      strokeOpacity=".85"
      strokeWidth="3"
      paintOrder="stroke"
    >
      <text fontSize={font} y={full ? -2 : 4} fontWeight="640" fill={color(r)}>
        {text}
      </text>
      {full && (
        <text fontSize={clamp(w / 12, 10, 13)} y={clamp(w / 9, 13, 19)} fill="#47576a">
          {area(net ?? footprint(r), units)}
        </text>
      )}
      {badge && (
        <g stroke="none">
          <rect x="-48" y="26" width="96" height="20" rx="6" fill={color(r)} />
          <text textAnchor="middle" fontWeight="600" fontSize="10.5" y="40" fill="white">
            {circuit}
          </text>
        </g>
      )}
    </g>
  )
}
function PlanDrawing({
  mains,
  sheet,
  routes,
  focus,
  labels,
  heating,
  printing = false,
  rooms,
  sel,
  c,
  units,
  dims,
  onDown,
  edit,
  interactive = true,
}: {
  routes?: Route[]
  mains?: Schedule['mains']
  sheet?: string
  focus?: string
  labels?: Map<string, string>
  rooms: Room[]
  heating: boolean
  printing?: boolean
  sel?: string
  c: Camera
  units: Units
  dims: boolean
  onDown: Down
  edit: Props['edit']
  interactive?: boolean
}) {
  const s = c.s,
    stroke = clamp(4.5 * s, 4, 10)
  const boxes = rooms.map((r) => ({ r, ...project(r, c), w: r.w * s, h: r.h * s }))
  const floors = boxes.filter((b) => !b.r.kind)
  const dimensions = sheet && focus ? boxes.filter((b) => b.r.kind === 'group') : floors
  const zones = boxes
    .filter((b) => b.r.kind)
    .sort((a, b) => Number(a.r.kind === 'keepout') - Number(b.r.kind === 'keepout'))
  const blocked = zones.map((b) => b.r).filter((r) => r.kind === 'keepout')
  const hatch = sheet ?? (printing ? 'print-stripes' : 'stripes')
  const net = heating ? coverage([...rooms, ...(mains?.masks ?? [])]).usable : undefined
  return (
    <>
      <defs>
        <pattern id={hatch} patternUnits="userSpaceOnUse" width="8" height="8">
          <rect width="8" height="8" fill="#ffe6e7" />
          <path d="M-1 1L1 -1 M0 8L8 0 M7 9L9 7" stroke="#db717e" strokeWidth="1.35" />
        </pattern>
      </defs>
      {floors.map(({ r }) => (
        <polygon
          key={r.id}
          points={coords(vertices(r), c)}
          fill={sel === r.id ? '#fff0e6' : '#f0f4f8'}
          fillOpacity=".83"
          stroke={ink}
          strokeWidth={stroke}
          strokeLinejoin="round"
          data-room={r.name}
          className="room"
          onPointerDown={(e) => (heating ? onDown(e) : onDown(e, r, 'move'))}
        />
      ))}
      {floors.map(({ r, x, y, w, h }) => (
        <g key={r.id} transform={'translate(' + x + ' ' + y + ')'} pointerEvents="none">
          {r.openings.map((o, i) => (
            <OpeningShape key={i} o={o} w={w} h={h} scale={s} stroke={stroke} />
          ))}
        </g>
      ))}
      {zones.map(({ r }) => (
        <g key={r.id} opacity={heating ? 1 : 0.32} pointerEvents={heating ? 'auto' : 'none'}>
          {r.clearance
            ? clearancePaths(r).map((path, i) => (
                <polygon
                  key={i}
                  points={coords(path, c)}
                  pointerEvents="none"
                  fill={color(r)}
                  fillOpacity=".09"
                  stroke={color(r)}
                  strokeWidth="1.3"
                  strokeDasharray="5 4"
                />
              ))
            : null}
          <polygon
            data-zone={r.name}
            points={coords(vertices(r), c)}
            fill={r.kind === 'keepout' ? 'url(#' + hatch + ')' : color(r)}
            fillOpacity={r.kind === 'keepout' ? 1 : routes?.length ? 0.045 : 0.18}
            stroke={color(r)}
            strokeLinejoin="round"
            strokeWidth="2.5"
            className="room"
            onPointerDown={(e) => onDown(e, r, 'move')}
          />
        </g>
      ))}
      {routes && <RouteLayer routes={routes} c={c} focus={focus} sheet={!!sheet} />}
      {(!heating || !zones.length) &&
        floors.map(({ r }) => <ShapeLabel key={r.id} r={r} c={c} units={units} obstacles={[]} />)}
      {heating &&
        zones
          .filter(
            ({ r }) => !routes?.some((route) => route.row.group.id === r.id && route.loops.length),
          )
          .map(({ r }) => (
            <ShapeLabel
              key={r.id}
              r={r}
              c={c}
              units={units}
              obstacles={r.kind === 'group' ? blocked : []}
              circuit={labels?.get(r.id)}
              net={net?.get(r.id)}
            />
          ))}
      {dims &&
        dimensions.map(({ r, x, y, w, h }) => {
          if (r.points) {
            const pts = vertices(r)
            return (
              <g key={r.id} pointerEvents="none">
                {pts.map((a, i) => {
                  const b = pts[(i + 1) % pts.length],
                    p = mid(project(a, c), project(b, c)),
                    len = distance(a, b)
                  if (len * s < 69) return null
                  const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
                  return (
                    <g
                      key={i}
                      transform={
                        'translate(' +
                        p.x +
                        ' ' +
                        p.y +
                        ') rotate(' +
                        (Math.abs(angle) > 90 ? angle + 180 : angle) +
                        ')'
                      }
                    >
                      <text
                        y="-13"
                        textAnchor="middle"
                        fontSize="12"
                        fontWeight="550"
                        fill="#47576a"
                        stroke="#f8fafc"
                        strokeWidth="4"
                        paintOrder="stroke"
                      >
                        {length(len, units)}
                      </text>
                    </g>
                  )
                })}
              </g>
            )
          }
          const compact = s < 1
          function dim(side: Side, start: number, d: number, size: number) {
            const v = side === 'e' || side === 'w'
            const offset = (compact ? 24 : 36) * (side === 'w' || side === 'n' ? -1 : 1)
            const label = length(v ? r.h : r.w, units),
              width = label.length * (compact ? 6 : 7.5) + 12
            if (size < width - 8) return null
            return (
              <g
                key={side}
                transform={
                  v ? 'matrix(0 1 1 0 ' + d + ' ' + start + ')' : 'translate(' + start + ' ' + d + ')'
                }
              >
                <path
                  fill="none"
                  stroke="#8896a6"
                  strokeWidth="1"
                  d={
                    'M0 ' +
                    offset * 0.35 +
                    ' V' +
                    offset * 1.18 +
                    ' M' +
                    size +
                    ' ' +
                    offset * 0.35 +
                    ' V' +
                    offset * 1.18 +
                    ' M0 ' +
                    offset +
                    ' h' +
                    size +
                    ' M-4 ' +
                    (offset + 4) +
                    ' l8 -8 M' +
                    (size - 4) +
                    ' ' +
                    (offset + 4) +
                    ' l8 -8'
                  }
                />
                <g
                  transform={'translate(' + size / 2 + ' ' + offset + ')' + (v ? ' scale(-1 1)' : '')}
                  className="dimension"
                  onPointerDown={(e) => {
                    if (interactive) {
                      e.stopPropagation()
                      edit(r.id, v ? 'h' : 'w')
                    }
                  }}
                >
                  <rect x={-width / 2} y="-11" height="22" width={width} rx="4" fill="#f8fafc" />
                  <text
                    textAnchor="middle"
                    y="4"
                    fontSize={compact ? 11 : 13}
                    fontWeight="550"
                    fill="#47576a"
                  >
                    {label}
                  </text>
                </g>
              </g>
            )
          }
          const free = (side: Side) =>
            !rooms.some(
              (b) =>
                b.kind === r.kind &&
                !b.points &&
                b !== r &&
                (side === 'n' || side === 's'
                  ? near(side === 'n' ? bottom(b) : b.y, side === 'n' ? r.y : bottom(r)) &&
                    Math.min(right(r), right(b)) - Math.max(r.x, b.x) > 1e-6
                  : near(side === 'w' ? right(b) : b.x, side === 'w' ? r.x : right(r)) &&
                    Math.min(bottom(r), bottom(b)) - Math.max(r.y, b.y) > 1e-6),
            )
          return (
            <g key={r.id}>
              {free('n') && dim('n', x, y, w)}
              {free('s') && dim('s', x, y + h, w)}
              {free('w') && dim('w', y, x, h)}
              {free('e') && dim('e', y, x + w, h)}
            </g>
          )
        })}
      {boxes
        .filter((b) => b.r.id === sel && b.r.points)
        .map(({ r }) => {
          const pts = vertices(r).map((p) => project(p, c))
          return (
            <g key={r.id}>
              <polygon
                fill="none"
                stroke={orange}
                strokeWidth="3"
                points={coords(vertices(r), c)}
                pointerEvents="none"
              />
              {pts.map((p, i) => {
                const end = pts[(i + 1) % pts.length],
                  m = mid(p, end)
                return (
                  <g key={i} cursor="move" onPointerDown={(e) => onDown(e, r, 'edge' + i)}>
                    <line
                      x1={p.x}
                      y1={p.y}
                      x2={end.x}
                      y2={end.y}
                      stroke="transparent"
                      strokeWidth="18"
                    />
                    {distance(p, end) > 40 && (
                      <circle cx={m.x} cy={m.y} r="4.5" fill="white" stroke={orange} strokeWidth="2" />
                    )}
                  </g>
                )
              })}
              {pts.map((p, i) => (
                <g
                  key={i}
                  cursor="move"
                  data-vertex={i}
                  onPointerDown={(e) => onDown(e, r, 'vertex' + i)}
                >
                  <circle cx={p.x} cy={p.y} r="13" fill="transparent" />
                  <rect
                    x={p.x - 5}
                    y={p.y - 5}
                    width="10"
                    height="10"
                    rx="2"
                    fill="white"
                    stroke={orange}
                    strokeWidth="2.4"
                  />
                </g>
              ))}
            </g>
          )
        })}
      {boxes
        .filter((b) => b.r.id === sel && !b.r.points)
        .map(({ r, x, y, w, h }) => (
          <g key={r.id} transform={'translate(' + x + ' ' + y + ')'}>
            <rect
              width={w}
              height={h}
              fill="none"
              stroke={orange}
              strokeWidth="3"
              pointerEvents="none"
            />
            {(['n', 's', 'w', 'e', 'nw', 'se', 'ne', 'sw'] as const).map((dir) => {
              const cor = dir.length === 2,
                v = dir === 'e' || dir === 'w'
              const a = dir.includes('e') ? w : dir.includes('w') ? 0 : w / 2,
                b = dir.includes('s') ? h : dir.includes('n') ? 0 : h / 2
              const width = cor ? Math.min(26, w * 0.65) : v ? Math.min(22, w * 0.55) : w,
                height = cor ? Math.min(26, h * 0.65) : v ? h : Math.min(22, h * 0.55)
              return (
                <g
                  key={dir}
                  transform={'translate(' + a + ' ' + b + ')'}
                  style={{ cursor: dir + '-resize' }}
                  onPointerDown={(e) => onDown(e, r, dir)}
                  data-handle={dir}
                >
                  <rect
                    width={width}
                    height={height}
                    x={-width / 2}
                    y={-height / 2}
                    fill="transparent"
                  />
                  {cor ? (
                    <rect
                      width="11"
                      height="11"
                      x="-5.5"
                      y="-5.5"
                      rx="2"
                      fill="white"
                      stroke={orange}
                      strokeWidth="2.6"
                    />
                  ) : (
                    <circle r="4.6" fill="white" stroke={orange} strokeWidth="2.3" />
                  )}
                </g>
              )
            })}
          </g>
        ))}
    </>
  )
}

function ManifoldLayer({
  only,
  items,
  c,
  active,
  schedule,
  down,
  printing = false,
}: {
  only?: string
  items: Manifold[]
  c: Camera
  active?: string
  schedule: Schedule
  down?: (e: PE, m: Manifold) => void
  printing?: boolean
}) {
  return (
    <>
      {items.map((m, i) => {
        if (only && m.id !== only) return null
        const { x, y } = project(m, c)
        const bank = schedule.banks.get(m.id) ?? []
        const focus = !!active && (active === m.id || bank.some((p) => p?.group.id === active))
        const size = Math.max(34, Math.min(m.ports * 7 + 8, 86))
        const caption = printing
          ? 'M' + (i + 1) + ' · ' + m.name + ' · ' + bank.filter(Boolean).length + '/' + m.ports
          : 'M' + (i + 1)
        return (
          <g
            key={m.id}
            data-manifold={m.name}
            transform={'translate(' + x + ' ' + y + ')'}
            onPointerDown={(e) => down?.(e, m)}
            style={{ cursor: down ? 'move' : 'inherit' }}
            pointerEvents={down ? 'auto' : 'none'}
          >
            <title>
              {m.name} · {bank.filter(Boolean).length}/{m.ports} ports
            </title>
            {m.feeds?.spacing && focus ? (
              <circle
                r={(m.feeds.radius ?? 12) * c.s}
                fill="#ed58270c"
                stroke="#c5571c"
                strokeDasharray="5 4"
                pointerEvents="none"
              />
            ) : null}
            <g transform={m.vertical ? 'rotate(90)' : undefined}>
              <rect x={-size / 2 - 6} width={size + 12} y="-20" height="40" fill="transparent" />
              <rect
                x={-size / 2}
                y="-13"
                width={size}
                height="26"
                rx="5"
                fill="#202d40"
                stroke={focus ? orange : 'white'}
                strokeWidth={focus ? 3 : 2}
              />
              {[-4, 4].map((a) => (
                <line
                  key={a}
                  x1={-size / 2 + 5}
                  x2={size / 2 - 5}
                  y1={a}
                  y2={a}
                  stroke={a < 0 ? '#ff815f' : '#65b6ff'}
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              ))}
              {bank.map((port, j) => (
                <circle
                  key={j}
                  cx={-size / 2 + 5 + ((j + 0.5) * (size - 10)) / m.ports}
                  cy="0"
                  r={Math.min(2.4, 28 / m.ports)}
                  fill={port ? color(port.group) : '#7d8a9a'}
                  stroke={port ? 'white' : 'none'}
                  strokeWidth=".8"
                />
              ))}
            </g>
            <text
              y={m.vertical ? size / 2 + 15 : 27}
              textAnchor="middle"
              fill={ink}
              fontSize="12"
              fontWeight="700"
              stroke="white"
              strokeWidth="4"
              paintOrder="stroke"
            >
              {caption}
            </text>
          </g>
        )
      })}
    </>
  )
}

// Report drawings use model coordinates and a separate view so the current
// editor zoom, selected room and hidden layers cannot change the printout.
export function SheetDrawing({
  rooms,
  manifolds,
  schedule,
  routes,
  units,
  detail,
}: {
  rooms: Room[]
  manifolds: Manifold[]
  schedule: Schedule
  routes?: Route[]
  units: Units
  detail?: Manifold
}) {
  const groupRoutes = detail ? routes?.filter((r) => r.row.manifold?.id === detail.id) : undefined
  const region = groupRoutes?.length ? groupRoutes.map((r) => r.row.group) : rooms
  const b = bounds(region)
  let x = b.x,
    y = b.y,
    maxX = x + b.w,
    maxY = y + b.h
  function extend(p: Point) {
    x = Math.min(x, p.x)
    y = Math.min(y, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  if (detail) {
    extend(detail)
    groupRoutes?.forEach((r) => r.loops.forEach((l) => l.leads.forEach((path) => path.forEach(extend))))
  } else manifolds.forEach(extend)
  const shapes = detail
    ? [
        ...region,
        ...rooms.filter((r) => {
          const gap = r.clearance ?? 0
          return (
            r.kind === 'keepout' &&
            r.x - gap < maxX &&
            right(r) + gap > x &&
            r.y - gap < maxY &&
            bottom(r) + gap > y
          )
        }),
      ]
    : rooms
  const s = Math.min(1060 / (maxX - x), 550 / (maxY - y))
  const c = { s, x: 600 - ((x + maxX) * s) / 2, y: 340 - ((y + maxY) * s) / 2 }
  return (
    <svg
      className="sheetDrawing"
      viewBox="0 0 1200 680"
      role="img"
      aria-label={detail ? 'Detail for ' + detail.name : 'Dimensioned layout'}
    >
      <PlanDrawing
        mains={schedule.mains}
        sheet={'sheet-hatch-' + (detail ? manifolds.indexOf(detail) + 1 : 0)}
        printing
        rooms={shapes}
        heating={shapes.some((r) => r.kind)}
        routes={routes}
        focus={detail?.id}
        c={c}
        units={units}
        dims
        interactive={false}
        onDown={() => {}}
        edit={() => {}}
      />
      <BoilerLayer mains={schedule.mains} c={c} only={detail?.id} />
      <ManifoldLayer items={manifolds} c={c} schedule={schedule} only={detail?.id} />
    </svg>
  )
}

export function Canvas({
  routes,
  piping,
  manifolds,
  schedule,
  active,
  placeBoiler,
  place,
  heating,
  rooms,
  selected,
  select,
  update,
  tool,
  setTool,
  units,
  snap,
  step,
  dimensions,
  edit,
  notify,
  ref,
}: Props) {
  const [trace, setTrace] = useState<Point[]>([])
  const [cursor, aim] = useState<Point>()
  const tracing = tool === 'polygon' || tool === 'group' || tool === 'keepout'
  const kind = tool === 'group' || tool === 'keepout' ? tool : undefined
  function newShape(): Room {
    const count = rooms.filter((r) => r.kind === kind).length
    const base = kind === 'group' ? 'Group' : kind === 'keepout' ? 'Keep-out' : 'Room'
    let num = count + 1
    while (rooms.some((r) => r.name === base + ' ' + num)) num++
    return {
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      id: '',
      kind,
      name: base + ' ' + num,
      openings: [],
      color: kind === 'group' ? count % palette.length : undefined,
    }
  }
  function finish() {
    if (trace.length < 3) return
    const shape = reshape(newShape(), trace),
      next = [...rooms, shape]
    const error = problem(next)
    if (error) return notify(error)
    shape.id = crypto.randomUUID()
    update(next)
    select(shape.id)
    setTool('select')
  }
  const stage = useRef<SVGSVGElement>(null),
    drawing = useRef<SVGSVGElement>(null)
  const [cam, setCam] = useState<Camera>({ x: 0, y: 0, s: 1 }),
    [base, setBase] = useState(1)
  const [preview, setPreview] = useState<Room[]>(),
    [line, setLine] = useState<Point[]>()
  const [box, setBox] = useState({ w: 1, h: 1 })
  const current = useRef<Gesture | undefined>(undefined),
    points = useRef(new Map<number, Point>())
  const draft = useRef<Room[] | undefined>(undefined)
  const [boilerPreview, previewBoiler] = useState<Point>()
  const [marker, setMarker] = useState<Manifold>()
  const manifoldRef = useRef(manifolds)
  manifoldRef.current = manifolds
  function fit(list: Room[], ms = manifoldRef.current) {
    const { clientWidth: w, clientHeight: h } = stage.current!
    const c = fitView(list, w, h, ms)
    setCam(c)
    setBase(c.s)
    setBox({ w, h })
  }
  function cancel() {
    previewBoiler(undefined)
    setMarker(undefined)
    setTrace([])
    aim(undefined)
    current.current = undefined
    points.current.clear()
    draft.current = undefined
    setPreview(undefined)
    setLine(undefined)
  }
  useImperativeHandle(ref, () => ({
    fit,
    cancel,
    exportSVG: () => new XMLSerializer().serializeToString(drawing.current!),
  }))
  const latest = useRef(rooms)
  latest.current = rooms
  useLayoutEffect(() => {
    const node = stage.current!
    const observer = new ResizeObserver(() => fit(latest.current))
    observer.observe(node)
    function wheel(e: WheelEvent) {
      e.preventDefault()
      if (points.current.size) return
      const b = node.getBoundingClientRect()
      setCam((c) =>
        scaleAt({ x: e.clientX - b.left, y: e.clientY - b.top }, c, Math.exp(-e.deltaY * 0.0015)),
      )
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      node.removeEventListener('wheel', wheel)
    }
  }, [])
  const zoom = (f: number) => setCam(scaleAt({ x: box.w / 2, y: box.h / 2 }, cam, f))
  function pixel(e: PE) {
    const b = stage.current!.getBoundingClientRect()
    return { x: e.clientX - b.left, y: e.clientY - b.top }
  }
  function align(p: Point, exclude?: Room) {
    const axis = (n: number, edges: number[]) => {
      if (!snap) return n
      let best = Math.round(n / step) * step
      let gap = Math.min(7 / cam.s, Math.abs(n - best) + 2 / cam.s)
      for (const edge of edges)
        if (Math.abs(edge - n) < gap) {
          best = edge
          gap = Math.abs(edge - n)
        }
      return best
    }
    const others = rooms.filter((r) => r !== exclude)
    return {
      x: axis(
        p.x,
        others.flatMap((r) => vertices(r).map((p) => p.x)),
      ),
      y: axis(
        p.y,
        others.flatMap((r) => vertices(r).map((p) => p.y)),
      ),
    }
  }
  const down: Down = (e, r, handle) => {
    if (e.button !== 0 && e.button !== 1) return
    e.stopPropagation()
    const p = pixel(e),
      map = points.current
    stage.current!.setPointerCapture(e.pointerId)
    map.set(e.pointerId, p)
    if (map.size > 1) {
      const [a, b] = map.values()
      previewBoiler(undefined)
      setMarker(undefined)
      current.current = { op: 'pinch', cam, start: mid(a, b), dist: distance(a, b) || 1 }
      draft.current = undefined
      setPreview(undefined)
      setLine(undefined)
      return
    }
    if (piping && tool === 'select' && r) {
      if (r.kind === 'group') select(r.id)
      current.current = { op: 'pan', cam, start: p, room: r }
      return
    }
    const op: Gesture['op'] =
      e.button === 1
        ? 'pan'
        : tool === 'select'
          ? r
            ? 'drag'
            : 'pan'
          : tool === 'polygon' || tool === 'group' || tool === 'keepout'
            ? 'trace'
            : tool
    if (tool === 'select' && r) select(r.id)
    if (op === 'measure') setLine(undefined)
    current.current = { op, cam, start: p, room: r, handle }
  }
  function dragMarker(e: PE, m: Manifold) {
    down(e)
    if (points.current.size !== 1 || e.button !== 0) return
    select(m.id)
    current.current = { op: 'manifold', start: pixel(e), cam, manifold: m }
  }
  function move(e: PE) {
    const g = current.current,
      map = points.current
    if (!g || !map.has(e.pointerId)) {
      if (tracing && trace.length && e.pointerType === 'mouse') aim(align(world(pixel(e), cam)))
      return
    }
    const p = pixel(e)
    map.set(e.pointerId, p)
    if (g.op === 'pinch') {
      const [a, b] = map.values()
      if (b) setCam(scaleAt(g.start, g.cam, distance(a, b) / g.dist!, mid(a, b)))
      return
    }
    const dx = p.x - g.start.x,
      dy = p.y - g.start.y
    if (g.op === 'pan') {
      setCam({ ...g.cam, x: g.cam.x + dx, y: g.cam.y + dy })
      return
    }
    if (!draft.current && distance(p, g.start) < 3) return
    const a = align(world(g.start, g.cam)),
      b = align(world(p, g.cam))
    if (g.op === 'boiler') {
      if (g.boiler) previewBoiler(align({ x: g.boiler.x + dx / g.cam.s, y: g.boiler.y + dy / g.cam.s }))
      return
    }
    if (g.op === 'manifold') {
      const m = g.manifold
      if (m) setMarker({ ...m, ...align({ x: m.x + dx / g.cam.s, y: m.y + dy / g.cam.s }) })
      return
    }
    if (g.op === 'measure') {
      setLine([a, b])
      return
    }
    if (g.op === 'trace' && (trace.length || tool === 'polygon')) {
      aim(b)
      return
    }
    let next: Room[]
    if (g.op === 'draw' || g.op === 'trace') {
      next = [
        ...rooms,
        {
          ...newShape(),
          x: Math.min(a.x, b.x),
          y: Math.min(a.y, b.y),
          w: Math.abs(b.x - a.x),
          h: Math.abs(b.y - a.y),
        },
      ]
    } else {
      const r = g.room!,
        handle = g.handle!
      const x = handle.includes('e') && handle !== 'move' ? right(r) : r.x,
        y = handle.includes('s') ? bottom(r) : r.y
      const end = align({ x: x + dx / g.cam.s, y: y + dy / g.cam.s }, r)
      if (handle === 'move') {
        const moved = { ...r, ...end }
        next = rooms.map((room) => {
          if (room === r) return moved
          if (!r.kind && room.kind && inside(room, [r]))
            return { ...room, x: room.x + end.x - r.x, y: room.y + end.y - r.y }
          return room
        })
      } else if (handle.startsWith('vertex') || handle.startsWith('edge')) {
        const pts = vertices(r),
          i = Number(handle.replace(/[^0-9]/g, '')),
          j = (i + 1) % pts.length
        const a = pts[i],
          b = pts[j],
          q = align({ x: a.x + dx / g.cam.s, y: a.y + dy / g.cam.s }, r)
        if (handle.startsWith('edge')) {
          const vx = b.x - a.x,
            vy = b.y - a.y
          const f = ((q.x - a.x) * vy - (q.y - a.y) * vx) / (vx * vx + vy * vy)
          for (const k of [i, j]) pts[k] = { x: pts[k].x + vy * f, y: pts[k].y - vx * f }
        } else pts[i] = q
        next = rooms.map((room) => (room === r ? reshape(r, pts) : room))
      } else next = resize(rooms, r, handle, end.x - x, end.y - y)
    }
    draft.current = next
    setPreview(next)
  }
  function up(e: PE) {
    const g = current.current
    if (!g || !points.current.delete(e.pointerId)) return
    if (points.current.size) return
    if (g.op === 'boiler') {
      if (!g.boiler) placeBoiler(align(world(pixel(e), g.cam)))
      else if (boilerPreview) placeBoiler(boilerPreview)
      else select(boilerId)
      previewBoiler(undefined)
      current.current = undefined
      return
    }
    if (g.op === 'manifold') {
      if (!g.manifold) place(align(world(pixel(e), g.cam)))
      else if (marker) place(marker, g.manifold)
      setMarker(undefined)
      current.current = undefined
      return
    }
    const next = draft.current
    if (next) {
      const error = problem(next)
      if (!error) {
        if (g.op === 'draw' || g.op === 'trace') {
          const id = crypto.randomUUID()
          next[next.length - 1].id = id
          select(id)
          setTool('select')
        }
        update(next)
      } else notify(error)
    } else if (g.op === 'trace') {
      const v = align(world(pixel(e), cam))
      if (trace.length >= 3 && distance(v, trace[0]) * cam.s < 9) finish()
      else if (trace.length === 128) notify('Finish this shape before adding more corners.')
      else if (!trace.length || distance(v, trace[trace.length - 1]) > 0.001) {
        setTrace([...trace, v])
        aim(undefined)
      }
    } else if (g.op === 'draw') notify('Drag across an empty part of the grid to draw a room.')
    else if (tool === 'select' && !g.room && distance(g.start, pixel(e)) < 3) select('')
    current.current = undefined
    draft.current = undefined
    setPreview(undefined)
  }
  const show = preview?.every((r) => r.w > 0 && r.h > 0) ? preview : rooms
  const grid = step * cam.s
  const minor = grid * Math.pow(4, Math.max(0, Math.ceil(Math.log(8 / grid) / Math.log(4))))
  const invalid = preview && problem(preview)
  const guide = line?.map((p) => project(p, cam))
  const labels = new Map(
    schedule.groups.map((row) => {
      const index = manifolds.findIndex((m) => m.id === row.manifold?.id)
      const tag =
        index < 0
          ? 'Unassigned'
          : row.warning
            ? 'M' + (index + 1) + ' · Check'
            : 'M' + (index + 1) + ' · ~' + row.count + (row.count === 1 ? ' loop' : ' loops')
      return [row.group.id, tag]
    }),
  )
  const svgView = fitView(rooms, 1400, 1000, manifolds)
  return (
    <section className={'canvas ' + tool}>
      <svg
        ref={stage}
        className="stage"
        onPointerDown={(e) => down(e)}
        onPointerMove={move}
        onPointerUp={up}
        // A placement can immediately open a sheet under the finger.
        // All drawing gestures already use pointer events.
        onTouchEnd={(e) => e.preventDefault()}
        onPointerCancel={cancel}
        aria-label="Floor plan"
      >
        <defs>
          {[1, 4].map((n) => (
            <pattern
              key={n}
              id={'grid' + n}
              width={minor * n}
              height={minor * n}
              x={cam.x}
              y={cam.y}
              patternUnits="userSpaceOnUse"
            >
              <path
                d={'M0 ' + minor * n + 'V0H' + minor * n}
                stroke={n === 1 ? '#e6ebf1' : '#d9e1e9'}
                fill="none"
                strokeWidth={n === 1 ? 1.35 : 1.8}
              />
            </pattern>
          ))}
        </defs>
        <rect width="100%" height="100%" fill="url(#grid1)" />
        <rect width="100%" height="100%" fill="url(#grid4)" />
        <g className={invalid ? 'invalid' : ''}>
          <PlanDrawing
            mains={schedule.mains}
            rooms={show}
            routes={piping ? routes : undefined}
            focus={active}
            labels={piping ? labels : undefined}
            heating={heating}
            sel={
              tool === 'select' && !piping
                ? selected?.id
                : preview && (tool === 'draw' || tracing)
                  ? ''
                  : undefined
            }
            c={cam}
            units={units}
            dims={dimensions}
            onDown={down}
            edit={edit}
            interactive={!piping && tool === 'select' && !points.current.size}
          />
        </g>
        <BoilerLayer
          mains={schedule.mains}
          c={cam}
          active={piping && active === boilerId}
          preview={boilerPreview}
          down={
            piping && tool === 'select'
              ? (e) => {
                  down(e)
                  if (points.current.size !== 1 || e.button !== 0) return
                  current.current = {
                    op: 'boiler',
                    start: pixel(e),
                    cam,
                    boiler: schedule.mains?.boiler,
                  }
                }
              : undefined
          }
        />
        <ManifoldLayer
          items={manifolds.map((m) => (marker?.id === m.id ? marker : m))}
          c={cam}
          active={piping ? active : undefined}
          schedule={schedule}
          down={piping && tool === 'select' ? dragMarker : undefined}
        />
        {trace.length > 0 && (
          <g pointerEvents="none">
            <polygon
              points={coords(cursor ? [...trace, cursor] : trace, cam)}
              fill={color(newShape())}
              fillOpacity=".14"
              stroke={orange}
              strokeWidth="2"
              strokeDasharray="5 4"
            />
            <polyline points={coords(trace, cam)} stroke={orange} strokeWidth="3" fill="none" />
            {trace.map((p, i) => (
              <circle
                key={i}
                r={i ? 4 : 7}
                fill="white"
                stroke={orange}
                strokeWidth="2.5"
                cx={project(p, cam).x}
                cy={project(p, cam).y}
              />
            ))}
          </g>
        )}
        {guide && line && tool === 'measure' && (
          <g pointerEvents="none">
            <line
              x1={guide[0].x}
              y1={guide[0].y}
              x2={guide[1].x}
              y2={guide[1].y}
              stroke={orange}
              strokeWidth="2"
            />
            {guide.map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r="4" fill={orange} />
            ))}
            <g
              transform={
                'translate(' + mid(guide[0], guide[1]).x + ' ' + (mid(guide[0], guide[1]).y - 21) + ')'
              }
            >
              <rect x="-54" y="-14" width="108" height="28" rx="6" fill={ink} />
              <text fill="white" fontSize="13" textAnchor="middle" y="5">
                {length(distance(line[0], line[1]), units)}
              </text>
            </g>
          </g>
        )}
      </svg>
      <div className="tools float">
        {(
          [
            ['select', MousePointer2, 'Select', 'V'],
            ['pan', Hand, 'Pan', 'H'],
            ['draw', SquarePlus, 'Room', 'R'],
            ['polygon', Pentagon, 'Polygon', 'P'],
            ['group', Flame, 'Group', 'G'],
            ['keepout', Ban, 'Keep-out', 'K'],
            ['manifold', SlidersVertical, 'Manifold', 'B'],
            ['boiler', Heater, 'Boiler', 'T'],
            ['measure', Ruler, 'Measure', 'M'],
          ] as const
        ).map(([name, Icon, label, key]) => (
          <button
            key={name}
            title={label + ' (' + key + ')'}
            aria-label={label}
            aria-pressed={tool === name}
            onClick={() => {
              cancel()
              setTool(name)
            }}
          >
            <Icon size={19} />
            <span>{label}</span>
          </button>
        ))}
      </div>
      {(tool === 'manifold' || tool === 'boiler') && (
        <div className="trace float">
          <span>
            {tool === 'boiler'
              ? 'Tap the floor or wall to position the boiler'
              : 'Tap the plan to place a manifold'}
          </span>
          <button title="Cancel placement" onClick={() => setTool('select')}>
            <X />
          </button>
        </div>
      )}
      {tracing && (
        <div className="trace float">
          {trace.length ? (
            <>
              <button
                title="Undo corner"
                onClick={() => {
                  setTrace(trace.slice(0, -1))
                  aim(undefined)
                }}
              >
                <Undo2 />
              </button>
              <span>
                {trace.length} {trace.length === 1 ? 'corner' : 'corners'}
              </span>
              <button className="primary" disabled={trace.length < 3} onClick={finish}>
                <Check />
                Finish
              </button>
            </>
          ) : (
            <span>{kind ? 'Drag a rectangle or tap corners' : 'Tap corners to outline a room'}</span>
          )}
          <button title="Cancel drawing" onClick={() => setTool('select')}>
            <X />
          </button>
        </div>
      )}
      {!tracing && !rooms.length && !preview && (
        <div className="empty">Drag on the grid with the Room tool to begin</div>
      )}
      <div className="zoom float">
        <button title="Zoom out" onClick={() => zoom(0.8)}>
          <Minus />
        </button>
        <button title="Reset zoom" onClick={() => fit(rooms)}>
          {Math.round((cam.s / base) * 100)}%
        </button>
        <button title="Zoom in" onClick={() => zoom(1.25)}>
          <Plus />
        </button>
        <i />
        <button title="Fit plan (F)" onClick={() => fit(rooms)}>
          <Maximize />
        </button>
      </div>
      <svg
        ref={drawing}
        className="printPlan"
        width="1400"
        height="1000"
        viewBox="0 0 1400 1000"
        fontFamily="Arial, sans-serif"
      >
        <rect width="1400" height="1000" fill="white" />
        <PlanDrawing
          mains={schedule.mains}
          rooms={rooms}
          heating={rooms.some((r) => r.kind)}
          printing
          routes={routes}
          labels={manifolds.length ? labels : undefined}
          c={svgView}
          units={units}
          dims={true}
          onDown={() => {}}
          edit={edit}
          interactive={false}
        />
        {(manifolds.length > 0 || !!routes?.length) && (
          <text x="700" y="974" fontSize="15" textAnchor="middle" fill="#47576a">
            {routes?.length
              ? 'Orange supply · Dashed blue return · Verify connections, crossings and bend radii before installation.'
              : 'Estimated loops only · Verify actual routes, lengths and available ports before installation.'}
          </text>
        )}
        <BoilerLayer mains={schedule.mains} c={svgView} />
        <ManifoldLayer items={manifolds} c={svgView} schedule={schedule} printing />
      </svg>
    </section>
  )
}
