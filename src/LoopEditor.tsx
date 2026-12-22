import { BoilerLayer } from './BoilerLayer.tsx'
import { boilerLines } from './boiler.ts'
import { useRef, useState, useMemo, useLayoutEffect } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Lock,
  Minus,
  Plus,
  Redo2,
  Scan,
  Undo2,
} from 'lucide-react'
import type { PointerEvent } from 'react'

import type { Plan, Point, Units } from './model.ts'
import { vertices, clearancePaths } from './geometry.ts'
import { pipeLength } from './piping.ts'
import type { Route } from './routes.ts'
import { editPath, jog, slide, snapshot, review } from './manual.ts'
import type { RouteLock, RunPath } from './manual.ts'

type View = { x: number; y: number; zoom: number }
type Edit = { index: number; run: RunPath; part: number; selection: number }
type Drag = { id: number; start: Point; index: number; run: RunPath; view: View }
const origin = { x: 0, y: 0, zoom: 1 }
const coord = (p: Point) => p.x + ',' + p.y
const poly = (ps: Point[]) => ps.map(coord).join(' ')
const distance = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y)
const mid = (p: Point, q: Point) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })
const pathOf = (r: RunPath, part: number) => (part ? r.leads[part - 1] : r.points)

export function LoopEditor({
  plan,
  route,
  routes,
  index: initialIndex,
  number,
  units,
  save,
  cancel,
}: {
  plan: Plan
  route: Route
  routes: Route[]
  index: number
  number: number
  units: Units
  save: (lock: RouteLock, indices?: number[]) => void
  cancel: () => void
}) {
  const { row } = route,
    g = row.group
  const [base] = useState(() => snapshot(route))
  const [index, switchLoop] = useState(initialIndex)
  const [lock, setLock] = useState(base)
  const run = lock.runs[index]
  function setRun(next: RunPath, at = index) {
    setLock({ ...lock, runs: lock.runs.map((item, i) => (i === at ? next : item)) })
  }
  function go(i: number, tab: number, active: number) {
    if (i !== index || tab !== part) move(origin)
    switchLoop(i)
    choose(tab)
    select(active)
  }
  function restore(edit: Edit) {
    go(edit.index, edit.part, edit.selection)
    setRun(edit.run, edit.index)
    // The active loop may have changed since this edit was made.
    return { ...edit, run: lock.runs[edit.index] }
  }
  const [past, undo] = useState<Edit[]>([]),
    [future, redo] = useState<Edit[]>([])
  const [part, choose] = useState(0),
    [selection, select] = useState(0)
  const [view, move] = useState<View>(origin)
  const drag = useRef<Drag | null>(null)
  const container = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const dialog = container.current?.closest('dialog')
    if (dialog) dialog.scrollTop = 0
  }, [])
  const { loops, error } = useMemo(() => review(plan, routes, route, lock), [plan, routes, route, lock])
  const edited = loops[index]
  const path = pathOf(run, part)
  const first = part ? 1 : 0,
    last = path.length - 2
  const active = Math.min(Math.max(selection, first), last)
  const a = path[active],
    b = path[active + 1]
  const removable =
    !part &&
    active >= 2 &&
    active + 3 < path.length &&
    Math.abs(
      (a.x - b.x) * (path[active - 2].y - path[active + 3].y) -
        (a.y - b.y) * (path[active - 2].x - path[active + 3].x),
    ) < 1e-6
  const step = units === 'ft' ? 1 : 10 / 25.4
  const color = part === 1 ? '#db460d' : part === 2 ? '#175ac3' : '#087d70'
  const digits = (n: number) => (units === 'ft' ? +n.toFixed(2) + '″' : Math.round(n * 25.4) + ' mm')
  const all = pathOf(base.runs[index], part)
  const xs = all.map((p) => p.x),
    ys = all.map((p) => p.y)
  const spanX = Math.max(...xs) - Math.min(...xs),
    spanY = Math.max(...ys) - Math.min(...ys)
  const span = (Math.max(spanX, spanY, base.spacing * 3) * 1.18) / view.zoom
  const cx = Math.min(...xs) + spanX / 2 + view.x,
    cy = Math.min(...ys) + spanY / 2 + view.y
  const r = span / 54
  const current = { index, run, part, selection }
  function record(prev: RunPath) {
    undo([...past.slice(-49), { ...current, run: prev }])
    redo([])
  }
  function change(next: Point[], nextIndex = active) {
    record(run)
    setRun(editPath(run, part, next))
    select(nextIndex)
  }
  function moved(source: RunPath, i: number, delta: Point) {
    const ps = pathOf(source, part)
    return editPath(
      source,
      part,
      part
        ? ps.map((p, j) => (j === i ? { x: p.x + delta.x, y: p.y + delta.y } : p))
        : slide(ps, i, delta),
    )
  }
  function nudge(x: number, y: number) {
    record(run)
    setRun(moved(run, active, { x: x * step, y: y * step }))
  }
  function position(e: PointerEvent<SVGSVGElement>, v: View) {
    const box = e.currentTarget.getBoundingClientRect(),
      scale = span / Math.min(box.width, box.height)
    return {
      x: (e.clientX - box.left - box.width / 2) * scale + cx - view.x + v.x,
      y: (e.clientY - box.top - box.height / 2) * scale + cy - view.y + v.y,
    }
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    if (drag.current || e.button !== 0) return
    const start = position(e, view)
    let nearest = -1,
      best = r * 2.6
    for (let i = first; i <= last; i++) {
      const p = path[i],
        q = path[i + 1],
        dx = q.x - p.x,
        dy = q.y - p.y
      const t = part
        ? 0
        : Math.min(
            1,
            Math.max(0, ((start.x - p.x) * dx + (start.y - p.y) * dy) / (dx * dx + dy * dy || 1)),
          )
      const d = distance(start, { x: p.x + t * dx, y: p.y + t * dy })
      if (d < best) {
        nearest = i
        best = d
      }
    }
    if (nearest >= 0) select(nearest)
    drag.current = { id: e.pointerId, start, index: nearest, view, run }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function update(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const p = position(e, d.view),
      dx = p.x - d.start.x,
      dy = p.y - d.start.y
    if (d.index < 0) move({ ...view, x: d.view.x - dx, y: d.view.y - dy })
    else {
      const snap = (v: number) => Math.round(v / step) * step
      setRun(moved(d.run, d.index, { x: snap(dx), y: snap(dy) }))
    }
  }
  function finish(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    if (e.type === 'pointercancel') setRun(d.run)
    else if (d.index >= 0 && JSON.stringify(d.run) !== JSON.stringify(run)) record(d.run)
    drag.current = null
  }
  function addPoint() {
    const at = active < 1 ? 1 : active + 1
    change([...path.slice(0, at), mid(path[at - 1], path[at]), ...path.slice(at)], at)
  }
  return (
    <div ref={container} className="loopEditor">
      <div className="editTitle">
        <select
          aria-label="Loop to edit"
          value={index}
          onChange={(e) => go(+e.currentTarget.value, 0, 0)}
        >
          {lock.runs.map((_, i) => (
            <option key={i} value={i}>
              Loop {number - initialIndex + i} · {g.name}
            </option>
          ))}
        </select>
        <span>{row.manifold ? 'Port ' + row.ports[index] : 'Floor only'}</span>
      </div>
      <div className="editTabs">
        {['Floor', 'Supply', 'Return'].map((label, i) => (
          <button
            key={label}
            disabled={i > run.leads.length}
            aria-pressed={part === i}
            onClick={() => {
              go(index, i, i ? 1 : 0)
              move(origin)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="editMap">
        <svg
          aria-label="Edit tubing"
          viewBox={[cx - span / 2, cy - span / 2, span, span].join(' ')}
          onPointerDown={down}
          onPointerMove={update}
          onPointerUp={finish}
          onPointerCancel={finish}
        >
          <polygon points={poly(vertices(g))} stroke="#95a7b6" strokeWidth={r * 0.2} fill="white" />
          {plan.zones
            ?.filter((z) => z.kind === 'keepout')
            .map((z) => (
              <g key={z.id}>
                {clearancePaths(z).map((ps, i) => (
                  <polygon
                    key={i}
                    points={poly(ps)}
                    fill="#fde3e3"
                    stroke="#c85555"
                    strokeWidth={r * 0.2}
                  />
                ))}
                <polygon points={poly(vertices(z))} fill="#de8a86" />
              </g>
            ))}
          <g transform={'scale(' + r / 14 + ')'}>
            <BoilerLayer mains={boilerLines(plan)} c={{ x: 0, y: 0, s: 14 / r }} compact />
          </g>
          <g fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth={r * 0.31}>
            {routes
              .flatMap((r) =>
                r === route ? (edited ? loops : r.loops).filter((_, i) => i !== index) : r.loops,
              )
              .map((l, i) => (
                <g key={i} stroke="#bac7d1">
                  <path d={l.d} />
                  {l.leads.map((ps, j) => (
                    <polyline key={j} points={poly(ps)} />
                  ))}
                </g>
              ))}
            {edited ? (
              <path d={edited.d} stroke={part ? '#7cb6af' : color} />
            ) : (
              <polyline points={poly(run.points)} stroke="#bf3640" />
            )}
            {run.leads.map((ps, j) => (
              <polyline
                key={j}
                points={poly(ps)}
                stroke={j ? '#175ac3' : '#db460d'}
                strokeWidth={r * (part === j + 1 ? 0.55 : 0.3)}
                strokeDasharray={j && part !== 2 ? r + ' ' + r * 0.65 : undefined}
              />
            ))}
            {!part && (
              <line
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={error ? '#bd2936' : '#ed581f'}
                strokeWidth={r * 0.72}
              />
            )}
          </g>
          {row.manifold && <circle cx={row.manifold.x} cy={row.manifold.y} r={r} fill="#203146" />}
          {(part ? path.slice(1, -1) : [mid(a, b)]).map((p, i) => (
            <circle
              data-handle={i}
              key={i}
              cx={p.x}
              cy={p.y}
              r={r * (part && i + 1 !== active ? 0.64 : 1)}
              stroke={part ? color : '#ed581f'}
              strokeWidth={r * 0.42}
              fill={part && i + 1 !== active ? 'white' : '#fff0e5'}
            />
          ))}
        </svg>
        <div className="editZoom">
          <button
            aria-label="Zoom in"
            onClick={() => move({ ...view, zoom: Math.min(16, view.zoom * 1.5) })}
          >
            <Plus />
          </button>
          <button
            aria-label="Zoom out"
            onClick={() => move({ ...view, zoom: Math.max(0.25, view.zoom / 1.5) })}
          >
            <Minus />
          </button>
          <button aria-label="Fit path" onClick={() => move(origin)}>
            <Scan />
          </button>
        </div>
      </div>
      <p>
        {part
          ? 'Drag a point, or add one after the selected point.'
          : 'Drag any straight pass to slide it. Add a jog to reroute part of a pass.'}{' '}
        Drag empty space to pan.
      </p>
      <div className="editTools">
        <button
          aria-label="Previous section"
          disabled={active <= first}
          onClick={() => select(active - 1)}
        >
          <ChevronLeft />
        </button>
        <strong>
          {part ? 'Point' : 'Pass'}{' '}
          {active < first ? '–' : active - first + 1 + ' / ' + (last - first + 1)}
        </strong>
        <button aria-label="Next section" disabled={active >= last} onClick={() => select(active + 1)}>
          <ChevronRight />
        </button>
        <div className="spacer" />
        {part ? (
          <>
            <button onClick={addPoint}>Add point</button>
            <button
              disabled={active < first}
              onClick={() =>
                change(
                  path.filter((_, i) => i !== active),
                  active - 1,
                )
              }
            >
              Remove
            </button>
          </>
        ) : removable ? (
          <button
            onClick={() =>
              change([...path.slice(0, active - 1), ...path.slice(active + 3)], active - 2)
            }
          >
            Remove jog
          </button>
        ) : (
          <button
            disabled={distance(a, b) < 3 * step}
            onClick={() => change(jog(path, active, base.spacing / 2), active + 2)}
          >
            Add jog
          </button>
        )}
      </div>
      <div className="editTools">
        <span>{digits(step)} step</span>
        {(
          [
            [-1, 0, ArrowLeft, 'Left'],
            [1, 0, ArrowRight, 'Right'],
            [0, -1, ArrowUp, 'Up'],
            [0, 1, ArrowDown, 'Down'],
          ] as const
        ).map(([x, y, Icon, label]) => (
          <button
            key={label}
            aria-label={'Move ' + label}
            disabled={active < first || (!part && Math.abs(x * (a.y - b.y) + y * (b.x - a.x)) < 1e-6)}
            onClick={() => nudge(x, y)}
          >
            <Icon size={16} />
          </button>
        ))}
        <div className="spacer" />
        <button
          aria-label="Undo edit"
          disabled={!past.length}
          onClick={() => {
            const inverse = restore(past.at(-1)!)
            undo(past.slice(0, -1))
            redo([...future, inverse])
          }}
        >
          <Undo2 />
        </button>
        <button
          aria-label="Redo edit"
          disabled={!future.length}
          onClick={() => {
            const inverse = restore(future.at(-1)!)
            redo(future.slice(0, -1))
            undo([...past, inverse])
          }}
        >
          <Redo2 />
        </button>
      </div>
      <div className="editStats">
        <span>
          Total{' '}
          <strong>
            {edited ? pipeLength(edited.total, units) : '–'} / {pipeLength(row.pex.limit, units)}
          </strong>
        </span>
        <span>
          Tightest floor bend{' '}
          <strong>{edited && isFinite(edited.minRadius) ? digits(edited.minRadius) : '–'}</strong>
        </span>
      </div>
      <p role="status" className={error ? 'issue' : 'editOk'}>
        {error || (
          <>
            <Check size={16} /> No crossings detected. Check spacing and feed bends.
          </>
        )}
      </p>
      <div className="groupActions">
        <button onClick={cancel}>Back</button>
        {lock.runs.length > 1 && (!g.lock || g.lock.fixed) && (
          <button
            disabled={!!error}
            onClick={() => {
              const changes = lock.runs.flatMap((run, i) => (run !== base.runs[i] ? [i] : []))
              save(lock, [...new Set([...(g.lock?.fixed ?? []), index, ...changes])])
            }}
          >
            Lock edits
          </button>
        )}
        <button className="primary" disabled={!!error} onClick={() => save(lock)}>
          <Lock size={16} />
          Keep &amp; lock group
        </button>
      </div>
    </div>
  )
}
