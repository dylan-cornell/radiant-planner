import { useId, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, RotateCcw } from 'lucide-react'
import { clearancePaths, containsPoint, inside, vertices } from './geometry.ts'
import { bounds, near, type Plan, type Room, type Units, type Point } from './model.ts'
import {
  offset,
  place,
  offsetValue,
  parseOffset,
  changeReference,
  checkPlacement,
  equipmentConflict,
  type Axis,
  type Anchor,
} from './position.ts'
import './position.css'

type Props = { plan: Plan; zone: Room; units: Units; cancel: () => void; apply: (next: Room) => void }
type DrawingProps = {
  plan: Plan
  zone: Room
  units: Units
  room?: Room
  anchor: Anchor
  invalid: boolean
}

function PositionPreview({ plan, room, zone, units, anchor, invalid }: DrawingProps) {
  const hatch = useId()
  const frame = room ?? bounds(plan.rooms)
  const scale = Math.min(334 / frame.w, 190 / frame.h)
  const x = (v: number) => 240 + (v - frame.x - frame.w / 2) * scale
  const y = (v: number) => 130 + (v - frame.y - frame.h / 2) * scale
  const points = (list: Point[]) => list.map((p) => x(p.x) + ',' + y(p.y)).join(' ')
  const left = x(frame.x),
    right = x(frame.x + frame.w),
    top = y(frame.y),
    bottom = y(frame.y + frame.h)
  const cx = x(zone.x + zone.w / 2),
    cy = y(zone.y + zone.h / 2)
  const ax = anchor.center ? cx : x(zone.x + (anchor.x ? zone.w : 0))
  const ay = anchor.center ? cy : y(zone.y + (anchor.y ? zone.h : 0))
  const unit = units === 'ft' ? '″' : ' mm'
  const label = (axis: Axis) => offsetValue(offset(frame, zone, axis, anchor), units) + unit
  const ink = '#12675e'
  const floor = room ? [room] : plan.rooms
  const horiz = anchor.x ? right : left,
    vert = anchor.y ? bottom : top
  const dimY = anchor.y ? bottom + 17 : top - 17
  const dimX = anchor.x ? right + 17 : left - 17
  const markers: { p: Point; label: string }[] = (plan.manifolds ?? []).map((p, i) => ({
    p,
    label: 'M' + (i + 1),
  }))
  if (plan.boiler) markers.push({ p: plan.boiler, label: 'B' })
  return (
    <svg
      viewBox="0 0 480 260"
      className="kpMap"
      role="img"
      aria-label={
        'Placement preview · ' +
        label('x') +
        ' from ' +
        (anchor.x ? 'right' : 'left') +
        ' · ' +
        label('y') +
        ' from ' +
        (anchor.y ? 'bottom' : 'top')
      }
    >
      <defs>
        <clipPath id={hatch + '-floor'}>
          {floor.map((r) => (
            <polygon key={r.id} points={points(vertices(r))} />
          ))}
        </clipPath>
        <pattern id={hatch} patternUnits="userSpaceOnUse" width="7" height="7">
          <rect width="7" height="7" fill="#ffe7e5" />
          <path d="M0 7 L7 0" stroke="#cd5d60" strokeWidth="1.5" />
        </pattern>
      </defs>
      {floor.map((r) => (
        <polygon
          key={r.id}
          points={points(vertices(r))}
          stroke="#34475b"
          strokeWidth="2.4"
          fill="white"
        />
      ))}
      {(room?.points || !room) && (
        <rect
          x={left}
          y={top}
          width={right - left}
          height={bottom - top}
          fill="none"
          stroke="#96a6b9"
          strokeDasharray="4 4"
        />
      )}
      <g clipPath={'url(#' + hatch + '-floor)'}>
        {plan.zones
          ?.filter((r) => r.kind === 'keepout' && r.id !== zone.id)
          .map((r) => (
            <polygon key={r.id} points={points(vertices(r))} stroke="#9eabb8" fill="#e4e8ee" />
          ))}
        {!!zone.clearance &&
          clearancePaths(zone).map((ps, i) => (
            <polygon
              key={i}
              points={points(ps)}
              stroke="#cb5056"
              fill="#fce1de"
              fillOpacity=".5"
              strokeDasharray="4 3"
            />
          ))}
      </g>
      <polygon
        points={points(vertices(zone))}
        stroke="#b93240"
        strokeWidth="2"
        fill={'url(#' + hatch + ')'}
      />
      {markers
        .filter(({ p }) => !room || containsPoint(room, p))
        .map(({ p, label }) => (
          <g key={label} transform={'translate(' + x(p.x) + ' ' + y(p.y) + ')'}>
            <rect
              x="-13"
              y="-9"
              width="26"
              height="18"
              rx="4"
              fill={label === 'B' ? '#923507' : '#253548'}
            />
            <text textAnchor="middle" y="4" fill="white" fontSize="11">
              {label}
            </text>
          </g>
        ))}
      {anchor.center && (
        <rect
          x={x(zone.x)}
          y={y(zone.y)}
          width={zone.w * scale}
          height={zone.h * scale}
          fill="none"
          stroke="#9e3541"
          strokeDasharray="3 3"
        />
      )}
      {!invalid && (
        <g stroke={ink} fill="none" strokeWidth="1.4">
          <path
            d={`M${horiz} ${vert}V${dimY} M${horiz} ${vert}H${dimX} M${ax} ${dimY}V${ay}H${dimX}`}
            strokeDasharray="4 3"
          />
          <path d={`M${horiz} ${dimY}H${ax} M${dimX} ${vert}V${ay}`} />
          {[horiz, ax].map((v, i) => (
            <path key={i} d={`M${v - 4} ${dimY + 4}l8 -8`} />
          ))}
          {[vert, ay].map((v, i) => (
            <path key={i} d={`M${dimX - 4} ${v + 4}l8 -8`} />
          ))}
          <circle cx={ax} cy={ay} r="4.5" fill={ink} stroke="white" />
          <g fontSize="14" fontWeight="660" textAnchor="middle" fill={ink} stroke="none">
            <text x={(horiz + ax) / 2} y={dimY + (anchor.y ? 15 : -5)}>
              {label('x')}
            </text>
            <text
              transform={`translate(${dimX + (anchor.x ? 18 : -9)} ${Math.max(72, Math.min(188, (vert + ay) / 2))}) rotate(-90)`}
            >
              {label('y')}
            </text>
          </g>
        </g>
      )}
    </svg>
  )
}
export function KeepoutPosition({ plan, zone, units, cancel, apply }: Props) {
  const [room, setRoom] = useState(() => plan.rooms.find((r) => inside(zone, [r])))
  const [anchor, setAnchor] = useState<Anchor>({ x: false, y: false, center: false })
  const [draft, setDraft] = useState(zone)
  const [text, edit] = useState<{ x?: string; y?: string }>({})
  const [step, setStep] = useState(units === 'ft' ? 1 : 10)
  const frame = room ?? bounds(plan.rooms)
  const unit = units === 'ft' ? 'in' : 'mm'
  const metric = units === 'm'
  function validInput(value: string) {
    const v = parseOffset(value, units)
    return Number.isFinite(v) && v >= 0 && v < 2e6
  }
  const bad = Object.values(text).some((value) => value !== undefined && !validInput(value))
  const error = bad
    ? metric
      ? 'Enter a distance such as 450 or 0.45 m.'
      : 'Enter a distance such as 18, 6 1/2 or 2′ 6″.'
    : checkPlacement(plan, draft, room)
  const changed = !near(draft.x, zone.x) || !near(draft.y, zone.y)
  function move(axis: Axis, value: string) {
    edit({ ...text, [axis]: value })
    if (validInput(value)) setDraft(place(frame, draft, axis, anchor, parseOffset(value, units)))
  }
  function shift(axis: Axis, sign: number) {
    const delta = (step * sign) / (metric ? 25.4 : 1)
    setDraft({ ...draft, [axis]: draft[axis] + delta })
    edit({})
  }
  function center(axis: Axis) {
    const side = axis === 'x' ? 'w' : 'h'
    setDraft({ ...draft, [axis]: frame[axis] + (frame[side] - draft[side]) / 2 })
    edit({ ...text, [axis]: undefined })
  }
  function field(axis: Axis) {
    const sides = axis === 'x' ? ['Left', 'Right'] : ['Top', 'Bottom']
    const name = axis === 'x' ? 'Horizontal' : 'Vertical'
    return (
      <div>
        <div className="kpSides">
          {sides.map((s, i) => (
            <button
              key={s}
              type="button"
              aria-pressed={anchor[axis] === !!i}
              onClick={() => {
                setAnchor({ ...anchor, [axis]: !!i })
                edit({ ...text, [axis]: undefined })
              }}
            >
              {s}
            </button>
          ))}
        </div>
        <label>
          From {sides[Number(anchor[axis])].toLowerCase()} ({unit})
          <input
            aria-label={name + ' offset (' + unit + ')'}
            autoComplete="off"
            inputMode={metric ? 'decimal' : 'text'}
            maxLength={32}
            value={text[axis] ?? offsetValue(offset(frame, draft, axis, anchor), units)}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => move(axis, e.target.value)}
          />
        </label>
        <button type="button" className="kpCenter" onClick={() => center(axis)}>
          Center {axis === 'x' ? 'horizontally' : 'vertically'}
        </button>
      </div>
    )
  }
  return (
    <form
      className="kp"
      onSubmit={(e) => {
        e.preventDefault()
        if (!error && changed) apply(draft)
      }}
    >
      <div className="kpInfo">
        <strong>{zone.name}</strong>
        <span>
          {offsetValue(zone.w, units)} × {offsetValue(zone.h, units)} {unit}
        </span>
      </div>
      <PositionPreview
        plan={plan}
        room={room}
        zone={draft}
        units={units}
        anchor={anchor}
        invalid={!!error}
      />
      <div className="kpRefs">
        <label>
          Reference
          <select
            value={room?.id ?? ''}
            onChange={(e) => {
              const next = plan.rooms.find((r) => r.id === e.target.value)
              setDraft(changeReference(draft, frame, next, anchor))
              setRoom(next)
              edit({})
            }}
          >
            {plan.rooms.map((r) => (
              <option value={r.id} key={r.id}>
                {r.name}
              </option>
            ))}
            <option value="">Entire floor</option>
          </select>
        </label>
        <div>
          Measure to
          <div className="kpSides">
            {['Edge', 'Center'].map((s, i) => (
              <button
                type="button"
                key={s}
                aria-pressed={anchor.center === !!i}
                onClick={() => {
                  setAnchor({ ...anchor, center: !!i })
                  edit({})
                }}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="kpFields">
        {field('x')}
        {field('y')}
      </div>
      <div className="kpNudge">
        <label>
          Nudge
          <select aria-label="Nudge step" value={step} onChange={(e) => setStep(+e.target.value)}>
            {(metric ? [1, 10, 100] : [0.125, 0.5, 1, 6]).map((n) => (
              <option key={n} value={n}>
                {n} {unit}
              </option>
            ))}
          </select>
        </label>
        <div>
          {(
            [
              ['x', -1, 'left', ArrowLeft],
              ['x', 1, 'right', ArrowRight],
              ['y', -1, 'up', ArrowUp],
              ['y', 1, 'down', ArrowDown],
            ] as const
          ).map(([axis, sign, name, Icon]) => (
            <button
              type="button"
              key={name}
              aria-label={'Nudge ' + name}
              disabled={bad}
              onClick={() => shift(axis, sign)}
            >
              <Icon size={17} />
            </button>
          ))}
        </div>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : equipmentConflict(plan, draft) ? (
        <p role="status">The shape or its clearance covers a manifold or boiler. Check routing.</p>
      ) : (
        <p>
          {room?.points || !room ? 'Offsets use the outer bounds of the reference. ' : ''}
          {zone.points ? 'The shape is measured by its bounding box. ' : ''}Clearance is excluded.{' '}
          {metric ? 'Enter millimeters or include m.' : 'Enter inches, fractions or feet and inches.'}
        </p>
      )}
      <div className="kpActions">
        <button
          type="button"
          onClick={() => {
            setDraft(zone)
            setRoom(plan.rooms.find((r) => inside(zone, [r])))
            edit({})
            setAnchor({ x: false, y: false, center: false })
          }}
        >
          <RotateCcw size={15} />
          Reset
        </button>
        <button type="button" onClick={cancel}>
          Cancel
        </button>
        <button className="primary" disabled={!!error || !changed}>
          <Check size={16} />
          Apply position
        </button>
      </div>
    </form>
  )
}
