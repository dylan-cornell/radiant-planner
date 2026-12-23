import { loopLabel, manifoldBounds } from './ports.ts'
import { ManifoldMark } from './ManifoldBody.tsx'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { GripHorizontal, Minus, Plus, RotateCcw } from 'lucide-react'
import { draftDivision, moveSeam, seams } from './divisions.ts'
import { transferLimits } from './balance.ts'
import { bounds, length, type Plan, type Units } from './model.ts'
import type { Route } from './routes.ts'
import type { RouteLock } from './manual.ts'
import { pipeLength } from './piping.ts'
import { vertices, clearancePaths } from './geometry.ts'
import type { Band } from './corridor.ts'
import './boundaries.css'

type Props = {
  plan: Plan
  routes: Route[]
  route: Route
  initial: Band[]
  start: number
  units: Units
  cancel: () => void
  save: (lock: RouteLock) => void
}
const ink = ['#137b70', '#315fc0']
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

export function BoundaryEditor({ plan, routes, route, initial, start, units, cancel, save }: Props) {
  const container = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const dialog = container.current?.closest('dialog')
    if (dialog) dialog.scrollTop = 0
  }, [])
  const { row } = route
  const g = row.group,
    m = row.manifold!,
    s = g.lock?.spacing ?? row.pex.spacing
  const [bands, change] = useState(initial)
  const options = seams(bands, !m.feeds?.axis)
  const [i, select] = useState(options.find((n) => n >= 0) ?? -1)
  const split = i === -1
  const a = bands[Math.max(0, i)],
    b = bands[i + 1]
  const alongY = a.axis === 'y'
  const horizontal = split ? !alongY : alongY
  const span = alongY ? g.w : g.h,
    origin = alongY ? g.x : g.y
  const margin = 1.5 * s
  const distance = split ? a.center - origin : b.low - g[a.axis]
  const first = split ? margin : 1,
    last = split ? span - margin : a.pairs + b.pairs - 1
  const step = split ? (units === 'ft' ? 0.5 : 10 / 25.4) : 1
  const value = split ? distance : a.pairs
  const end = (band: Band) => band.low + band.pairs * 2 * s
  const move = (v: number) => {
    const val = clamp(v, first, last)
    change(
      split
        ? bands.map((q) => ({ ...q, center: origin + val }))
        : moveSeam(bands, i, Math.round(val), s),
    )
  }
  const setShare = (share: number) => change(bands.map((q, j) => (j === i ? { ...q, share } : q)))
  const draft = useMemo(() => draftDivision(plan, routes, route, bands), [plan, routes, route, bands])
  const loops = draft.loops
  const canShare = !split && route.pattern === 'serpentine'
  const limits = useMemo(() => {
    if (!canShare) return { min: 0, max: 0, suggested: 0 }
    const raw = draftDivision(
      plan,
      routes,
      route,
      bands.map((b) => ({ ...b, share: 0 })),
    )
    return raw.loops.length
      ? transferLimits(
          raw.loops,
          i,
          { ...row.pex, spacing: s },
          bands.map((b) => b.share),
        )
      : { min: -49, max: 49, suggested: 0 }
  }, [plan, routes, route, bands, i, canShare, s, row.pex])
  const partial = canShare && (limits.min !== limits.max || !!a.share)
  const marker = split ? a.center : b.low
  const near = a.side < 0 ? origin : a.center,
    far = a.side < 0 ? a.center : origin + span
  const from = split ? g[a.axis] : near,
    to = split ? g[a.axis] + (alongY ? g.h : g.w) : far
  const region = bounds([g, { ...m, openings: [], ...manifoldBounds(m) }])
  const scale = Math.min(468 / region.w, 232 / region.h)
  const x = (v: number) => (v - region.x - region.w / 2) * scale + 250
  const y = (v: number) => (v - region.y - region.h / 2) * scale + 126
  const pos = horizontal ? y(marker) : x(marker)
  const left = horizontal ? x(from) : y(from),
    right = horizontal ? x(to) : y(to)
  const drag = useRef<number | undefined>(undefined)
  const changed = JSON.stringify(initial) !== JSON.stringify(bands)
  const longest = Math.max(...loops.map((l) => l.total))
  const show = (n: number) => pipeLength(n, units)
  const sideColor = (j: number) => (split ? ink[bands[j].side < 0 ? 0 : 1] : ink[j - i])
  const label = (i: number) => loopLabel(row, row.ports[i], start + i + 1)
  const title = (n: number) => (n < 0 ? 'Feed corridor' : 'Loops ' + label(n) + ' & ' + label(n + 1))
  function adjust(
    label: string,
    v: number,
    min: number,
    max: number,
    step: number,
    update: (v: number) => void,
  ) {
    return (
      <div className="boundaryRange">
        <button
          aria-label={'Decrease ' + label}
          disabled={v <= min + 1e-6}
          onClick={() => update(v - step)}
        >
          <Minus size={16} />
        </button>
        <input
          aria-label={label}
          type="range"
          min={min}
          max={max}
          step={step}
          value={v}
          disabled={min === max}
          onChange={(e) => update(+e.target.value)}
        />
        <button
          aria-label={'Increase ' + label}
          disabled={v >= max - 1e-6}
          onClick={() => update(v + step)}
        >
          <Plus size={16} />
        </button>
      </div>
    )
  }
  return (
    <div className="groupPreview boundaries" ref={container}>
      <div className="boundaryTop">
        <strong>Loop boundaries</strong>
        <button onClick={() => change(initial)} disabled={!changed}>
          <RotateCcw size={15} />
          Reset
        </button>
      </div>
      <label className="boundaryTop">
        <span>{g.name}</span>
        <select aria-label="Shared boundary" value={i} onChange={(e) => select(+e.target.value)}>
          {options.map((n) => (
            <option key={n} value={n}>
              {title(n)}
            </option>
          ))}
        </select>
      </label>
      <svg
        className="boundaryMap"
        viewBox="0 0 500 262"
        aria-label="Drag the orange boundary"
        role="img"
        onPointerMove={(e) => {
          if (drag.current !== e.pointerId) return
          const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
            e.currentTarget.getScreenCTM()!.inverse(),
          )
          const point = horizontal ? (p.y - y(0)) / scale : (p.x - x(0)) / scale
          move(
            split ? Math.round((point - origin) / step) * step : Math.round((point - a.low) / (2 * s)),
          )
        }}
        onLostPointerCapture={() => (drag.current = undefined)}
      >
        <rect
          x={x(g.x)}
          y={y(g.y)}
          width={g.w * scale}
          height={g.h * scale}
          fill="#fff"
          stroke="#334b5a"
          strokeWidth="2"
        />
        {bands.map((q, j) => {
          const u = q.side < 0 ? origin : q.center,
            v = q.side < 0 ? q.center : origin + span
          const color = sideColor(j)
          if (!color) return null
          return (
            <rect
              key={j}
              x={x(alongY ? u : q.low)}
              y={y(alongY ? q.low : u)}
              width={(alongY ? v - u : end(q) - q.low) * scale}
              height={(alongY ? end(q) - q.low : v - u) * scale}
              fill={color}
              opacity=".09"
            />
          )
        })}
        {[...(plan.zones ?? []).filter((z) => z.kind === 'keepout'), ...(row.reserved ?? [])].map(
          (z, n) => (
            <g key={n}>
              {clearancePaths(z).map((path, k) => (
                <polygon
                  key={k}
                  points={path.map((p) => x(p.x) + ',' + y(p.y)).join(' ')}
                  fill="#fce9e6"
                  stroke="#cd6965"
                  strokeDasharray="3 3"
                />
              ))}
              <polygon
                points={vertices(z)
                  .map((p) => x(p.x) + ',' + y(p.y))
                  .join(' ')}
                fill="#eebfbc"
                stroke="#ac4841"
              />
            </g>
          ),
        )}
        <g transform={`translate(${x(0)} ${y(0)}) scale(${scale})`} fill="none">
          {loops.map((l, j) => (
            <g key={j}>
              <path
                d={l.d}
                stroke={l.over || l.tight ? '#bb2638' : (sideColor(j) ?? '#c3cfd5')}
                strokeWidth={(sideColor(j) ? 1.8 : 1.2) / scale}
              />
              {l.leads.map((path, k) => (
                <polyline
                  key={k}
                  points={path.map((p) => p.x + ',' + p.y).join(' ')}
                  stroke={k ? '#3369bc' : '#e45323'}
                  opacity=".6"
                  strokeWidth={0.85 / scale}
                />
              ))}
            </g>
          ))}
        </g>
        <g transform={`translate(${x(m.x)} ${y(m.y)})`}>
          <ManifoldMark m={m} scale={scale} caption={row.bankRef ?? 'M1'} />
        </g>
        <g
          transform={horizontal ? `translate(${left} ${pos})` : `translate(${pos} ${left}) rotate(90)`}
          style={{ cursor: horizontal ? 'ns-resize' : 'ew-resize' }}
          onPointerDown={(e) => {
            e.preventDefault()
            drag.current = e.pointerId
            e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId)
          }}
        >
          <path d={'M0 0H' + (right - left)} stroke="#e74f1c" strokeWidth="3" strokeDasharray="7 3" />
          <rect data-divider="" width={right - left} height="50" y="-25" fill="transparent" />
          <g transform={`translate(${(right - left) / 2} 0)`}>
            <rect
              x="-20"
              y="-13"
              width="40"
              height="26"
              fill="#de4b14"
              stroke="white"
              strokeWidth="2"
              rx="10"
            />
            <GripHorizontal x="-10" y="-10" size={20} color="white" />
          </g>
        </g>
      </svg>
      <div className="boundaryStats" aria-live="polite">
        {split ? (
          <>
            <span>
              Longest loop <b>{loops.length ? show(longest) : '—'}</b>
            </span>
            <span>
              Limit <b>{show(row.pex.limit)}</b>
            </span>
          </>
        ) : (
          [i, i + 1].map((j) => (
            <span key={j} style={{ color: loops[j]?.over ? '#bc2939' : sideColor(j) }}>
              Loop {label(j)} <b>{loops[j] ? show(loops[j].total) : '—'}</b>
            </span>
          ))
        )}
      </div>
      <div className="boundaryTop">
        <strong>
          {split ? 'Corridor' : 'Divider'} from {horizontal ? 'top' : 'left'}
        </strong>
        <span>{length(distance, units)}</span>
      </div>
      {adjust('Boundary position', value, first, last, step, move)}
      {partial && (
        <>
          <div className="boundaryTop">
            <strong>Partial row</strong>
            <button onClick={() => setShare(limits.suggested)} disabled={limits.suggested === a.share}>
              Balance pair
            </button>
            <button onClick={() => setShare(0)} disabled={!a.share}>
              {a.share ? 'Straighten' : 'Straight'}
            </button>
          </div>
          {adjust('Partial row', a.share, limits.min, limits.max, 1, setShare)}
        </>
      )}
      {draft.error ? (
        <p className="issue" role="alert">
          {draft.error}
        </p>
      ) : (
        <p>
          {split
            ? 'Move the feed lanes and resize both sides.'
            : 'Drag the divider to move two passes at a time.'}{' '}
          {partial && 'Use Partial row for smaller changes.'} Lengths include both feeds. Saving locks
          this group.
        </p>
      )}
      <div className="groupActions">
        <button onClick={cancel}>Back</button>
        <button
          className="primary"
          disabled={!changed || !!draft.error || !draft.lock}
          onClick={() => save(draft.lock!)}
        >
          Keep boundaries
        </button>
      </div>
    </div>
  )
}
