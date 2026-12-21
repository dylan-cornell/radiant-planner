import { useState, useLayoutEffect, useRef, useImperativeHandle } from 'react'
import type { PointerEvent as PE, Ref } from 'react'
import { Plus, Minus, Maximize, MousePointer2, Hand, SquarePlus, Ruler } from 'lucide-react'
import { area, bottom, bounds, clamp, length, near, resize, right, valid } from './model.ts'
import type { Room, Point, Units, Opening, Side } from './model.ts'

export type Tool = 'select' | 'draw' | 'pan' | 'measure'
export type CanvasHandle = { fit: (rooms: Room[]) => void; exportSVG: () => string; cancel: () => void }
type Props = {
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
  op: 'pan' | 'drag' | 'draw' | 'measure' | 'pinch'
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
function fitView(rooms: Room[], w: number, h: number) {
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
function PlanDrawing({
  rooms,
  sel,
  c,
  units,
  dims,
  onDown,
  edit,
  interactive = true,
}: {
  rooms: Room[]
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
  return (
    <>
      {boxes.map(({ r, x, y, w, h }) => (
        <rect
          key={r.id}
          x={x}
          y={y}
          width={w}
          height={h}
          fill={sel === r.id ? '#fff0e6' : '#f0f4f8'}
          fillOpacity=".83"
          stroke={ink}
          strokeWidth={stroke}
          strokeLinejoin="round"
          data-room={r.name}
          className="room"
          onPointerDown={(e) => onDown(e, r, 'move')}
        />
      ))}
      {boxes.map(({ r, x, y, w, h }) => (
        <g key={r.id} transform={'translate(' + x + ' ' + y + ')'} pointerEvents="none">
          {r.openings.map((o, i) => (
            <OpeningShape key={i} o={o} w={w} h={h} scale={s} stroke={stroke} />
          ))}
          {w > 49 && h > 38 && (
            <g textAnchor="middle" transform={'translate(' + w / 2 + ' ' + h / 2 + ')'}>
              <text fontSize={clamp(w / 9, 11, 18)} y="-2" fontWeight="620" fill={ink}>
                {r.name.length > Math.floor((w / clamp(w / 9, 11, 18)) * 1.45)
                  ? r.name.slice(0, Math.floor((w / clamp(w / 9, 11, 18)) * 1.45) - 1) + '…'
                  : r.name}
              </text>
              <text fontSize={clamp(w / 11, 10, 14)} y={clamp(w / 9, 14, 20)} fill="#566779">
                {area(r.w * r.h, units)}
              </text>
            </g>
          )}
        </g>
      ))}
      {dims &&
        boxes.map(({ r, x, y, w, h }) => {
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
        .filter((b) => b.r.id === sel)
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
              const width = cor ? 26 : v ? 22 : w,
                height = cor ? 26 : v ? h : 22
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

export function Canvas({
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
  function fit(list: Room[]) {
    const { clientWidth: w, clientHeight: h } = stage.current!
    const c = fitView(list, w, h)
    setCam(c)
    setBase(c.s)
    setBox({ w, h })
  }
  function cancel() {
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
        others.flatMap((r) => [r.x, right(r)]),
      ),
      y: axis(
        p.y,
        others.flatMap((r) => [r.y, bottom(r)]),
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
      current.current = { op: 'pinch', cam, start: mid(a, b), dist: distance(a, b) || 1 }
      draft.current = undefined
      setPreview(undefined)
      setLine(undefined)
      return
    }
    const op = e.button === 1 ? 'pan' : tool === 'select' ? (r ? 'drag' : 'pan') : tool
    if (tool === 'select' && r) select(r.id)
    if (op === 'measure') setLine(undefined)
    current.current = { op, cam, start: p, room: r, handle }
  }
  function move(e: PE) {
    const g = current.current,
      map = points.current
    if (!g || !map.has(e.pointerId)) return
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
    if (g.op === 'measure') {
      setLine([a, b])
      return
    }
    let next: Room[]
    if (g.op === 'draw') {
      next = [
        ...rooms,
        {
          x: Math.min(a.x, b.x),
          y: Math.min(a.y, b.y),
          w: Math.abs(b.x - a.x),
          h: Math.abs(b.y - a.y),
          id: '',
          name: 'Room ' + (rooms.length + 1),
          openings: [],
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
        next = rooms.map((room) => (room === r ? moved : room))
      } else next = resize(rooms, r, handle, end.x - x, end.y - y)
    }
    draft.current = next
    setPreview(next)
  }
  function up(e: PE) {
    const g = current.current
    if (!g || !points.current.delete(e.pointerId)) return
    if (points.current.size) return
    const next = draft.current
    if (next) {
      if (valid(next) && next.length <= 250) {
        if (g.op === 'draw') {
          const id = crypto.randomUUID()
          next[next.length - 1].id = id
          select(id)
          setTool('select')
        }
        update(next)
      } else notify('Rooms must be at least 1 ft wide and cannot overlap.')
    } else if (g.op === 'draw') notify('Drag across an empty part of the grid to draw a room.')
    else if (tool === 'select' && !g.room && distance(g.start, pixel(e)) < 3) select('')
    current.current = undefined
    draft.current = undefined
    setPreview(undefined)
  }
  const show = preview?.every((r) => r.w > 0 && r.h > 0) ? preview : rooms
  const grid = step * cam.s
  const minor = grid * Math.pow(4, Math.max(0, Math.ceil(Math.log(8 / grid) / Math.log(4))))
  const invalid = preview && !valid(preview)
  const guide = line?.map((p) => project(p, cam))
  const svgView = fitView(rooms, 1400, 1000)
  return (
    <section className={'canvas ' + tool}>
      <svg
        ref={stage}
        className="stage"
        onPointerDown={(e) => down(e)}
        onPointerMove={move}
        onPointerUp={up}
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
            rooms={show}
            sel={tool === 'select' ? selected?.id : preview && tool === 'draw' ? '' : undefined}
            c={cam}
            units={units}
            dims={dimensions}
            onDown={down}
            edit={edit}
            interactive={tool === 'select' && !points.current.size}
          />
        </g>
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
      {!rooms.length && !preview && (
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
          rooms={rooms}
          c={svgView}
          units={units}
          dims={true}
          onDown={() => {}}
          edit={edit}
          interactive={false}
        />
      </svg>
    </section>
  )
}
