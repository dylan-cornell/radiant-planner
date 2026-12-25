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
  Hand,
  Maximize2,
  Minimize2,
  LocateFixed,
  Minus,
  Plus,
  Redo2,
  Scan,
  Scissors,
  Undo2,
} from 'lucide-react'
import { useEditView } from './useEditView.ts'
import { EditManifold } from './EditManifold.tsx'
import { CornerTools } from './CornerTools.tsx'
import { leadPath } from './leadBends.ts'
import {
  allowsDiagonal,
  connectionRadius,
  type FeedEnd,
  type FeedIssue,
  type FeedSide,
} from './feeds.ts'
import { prioritizeFeeds, fitFeeds } from './feedFit.ts'
import { connectPort, defaultPitch, portPoint, numberedPort, manifoldCorners } from './ports.ts'
import './loopEditor.css'

import type { Plan, Point, Units } from './model.ts'
import { vertices, clearancePaths } from './geometry.ts'
import { pipeLength } from './piping.ts'
import type { Route } from './routes.ts'
import {
  assignPort,
  reviewDraft,
  saveDraft,
  setPath,
  slots,
  startDraft,
  type Draft,
} from './portDraft.ts'
import { editPath, jog, resizePass, slide, trimPass } from './manual.ts'
import type { RunPath } from './manual.ts'

type Edit = { index: number; route: Route; draft: Draft; part: number; selection: number }
const coord = (p: Point) => p.x + ',' + p.y
const poly = (ps: Point[]) => ps.map(coord).join(' ')
const distance = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y)
const mid = (p: Point, q: Point) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })
const pathOf = (r: RunPath, part: number) => (part ? r.leads[part - 1] : r.points)
// Switching ports can reorder or reverse the same pair of feeds.
function issueKey(issue: FeedIssue) {
  const ends = issue.kind === 'diagonal' ? [issue.first] : [issue.first, issue.second]
  return (
    issue.kind +
    ends
      .map((e) => e.port + '/' + e.part)
      .sort()
      .join(',')
  )
}

export function LoopEditor({
  plan,
  route: initialRoute,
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
  save: (plan: Plan) => void
  cancel: () => void
}) {
  const [route, setRoute] = useState(initialRoute)
  const { row } = route,
    g = row.group
  const [original] = useState(() => startDraft(routes, initialRoute))
  const base = original.get(route)!
  const [index, switchLoop] = useState(initialIndex)
  const [draft, setDraft] = useState(original)
  const lock = draft.get(route)!
  const bank = slots(routes, draft, route)
  const run = lock.runs[index]
  function setRun(next: RunPath, at = index) {
    setDraft(setPath(draft, route, at, next))
  }
  function go(i: number, tab: number, active: number, next = route) {
    setRoute(next)
    setSelectedIssue(undefined)
    if (next !== route || i !== index || (tab !== part && (!map.atPort || !tab))) map.reset()
    switchLoop(i)
    choose(tab)
    select(active)
  }
  function restore(edit: Edit) {
    go(edit.index, edit.part, edit.selection, edit.route)
    setDraft(edit.draft)
    return { ...edit, draft }
  }
  const [past, undo] = useState<Edit[]>([]),
    [future, redo] = useState<Edit[]>([])
  const [part, choose] = useState(0),
    [selection, select] = useState(0)
  const [expanded, expand] = useState(false)
  const m = row.manifold
  const radius = m ? connectionRadius(m) : 0
  const circle = Math.min(radius, run.connectionOverride ?? radius)
  const port = lock.ports[index]
  const refName = 'M' + ((plan.manifolds?.findIndex((item) => item.id === m?.id) ?? -1) + 1)
  const pitch = m?.portPitch ?? defaultPitch
  const target = m && portPoint(m, port)
  const mains = useMemo(() => boilerLines(plan), [plan])
  const container = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const dialog = container.current?.closest('dialog')
    if (dialog) dialog.scrollTop = 0
  }, [])
  const canLockEdits = lock.runs.length > 1 && (!g.lock || !!g.lock.fixed)
  const { loops, error, preview, touched, details, editError } = useMemo(() => {
    const details: FeedIssue[] = []
    const group = reviewDraft(plan, routes, original, draft, route, details)
    if (!canLockEdits || !group.error) return { ...group, details, editError: group.error }
    const blocking: FeedIssue[] = []
    const edits = reviewDraft(plan, routes, original, draft, route, blocking, index)
    // A group warning can mask a different error on the actual edit.
    return { ...group, details: edits.error ? blocking : details, editError: edits.error }
  }, [plan, routes, original, draft, route, canLockEdits, index])
  const saveEdits = (partial: boolean) => save(saveDraft(plan, original, draft, route, index, partial))
  const edited = loops[index]
  const [selectedIssue, setSelectedIssue] = useState<string>()
  const [failure, setFailure] = useState<{ draft: Draft; port: number }>()
  const failedFit = failure?.draft === draft && failure.port === port
  const issues = useMemo(() => prioritizeFeeds(details, port, part), [details, port, part])
  const currentIssue = selectedIssue
    ? Math.max(
        0,
        issues.findIndex((i) => issueKey(i) === selectedIssue),
      )
    : 0
  const issue = issues[currentIssue]
  const endsInIssue = issue
    ? issue.kind === 'diagonal'
      ? [issue.first]
      : [issue.first, issue.second]
    : []
  const related = endsInIssue.some((e) => e.port === port)
  const canEdit = (end: FeedEnd) => bank.get(end.port)?.reserved === false
  const partialOnly = !!error && !editError
  const circleOverrides =
    m && preview.some((r) => r.row.manifold?.id === m.id && r.loops.some((l) => l.connectionOverride))
  const diagonalOverrides =
    m && preview.some((r) => r.row.manifold?.id === m.id && r.loops.some((l) => l.diagonalOverride))
  const overrideNotice = [
    circleOverrides && 'Connection override active. Check the marked takeoffs at the manifold.',
    diagonalOverrides && 'Diagonal override active. Check feed paths beyond the transition.',
  ]
    .filter(Boolean)
    .join(' ')
  const flaggedSide =
    related && issue?.kind === 'diagonal' ? (issue.first.part === 1 ? 'supply' : 'return') : undefined
  const geometry = edited?.curves?.[part - 1]
  const turns = geometry?.arcs
  const path = pathOf(run, part)
  const first = part ? 1 : 0,
    last = path.length - 2
  const active = Math.min(Math.max(selection, first), last)
  const ends = [
    { label: 'Start', endpoint: 'start', pass: 0, point: path[0], ink: '#c5440b' },
    { label: 'End', endpoint: 'end', pass: last, point: path.at(-1)!, ink: '#175ac3' },
  ] as const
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
  const measure = (n: number) => (units === 'ft' ? +n.toFixed(3) + '″' : +(n * 25.4).toFixed(2) + ' mm')
  const feedName = (end: FeedEnd) => 'P' + end.port + (end.part === 1 ? ' supply' : ' return')
  const detail = !issue
    ? ''
    : issue.kind === 'diagonal'
      ? 'Diagonal beyond transition'
      : (measure(issue.actual) === measure(issue.required) ? '< ' : '') +
        measure(issue.actual) +
        ' apart · ' +
        measure(issue.required) +
        ' min ' +
        (issue.kind === 'circle' ? 'outside circle' : 'beyond transition')
  function locate(end: FeedEnd) {
    const slot = bank.get(end.port)
    if (!slot || slot.reserved) return
    const ps = draft.get(slot.route)!.runs[slot.index].leads[end.part - 1]
    const point = issue.points[end === issue.first ? 0 : 1]
    let nearest = 1
    for (let i = 2; i < ps.length - 1; i++)
      if (distance(ps[i], point) < distance(ps[nearest], point)) nearest = i
    go(slot.index, end.part, nearest, slot.route)
    setSelectedIssue(issueKey(issue))
    if (map.pan) map.togglePan()
    map.fit(ps.length > 2 ? [...issue.points, ps[nearest]] : issue.points)
  }
  function repair() {
    const next = fitFeeds(plan, routes, original, draft, route, index)
    if (!next) return setFailure({ draft, port })
    record(run)
    setRun(next)
    setSelectedIssue(undefined)
    map.fit(extent(next))
  }
  function extent(source: RunPath) {
    const path = pathOf(source, part)
    return m ? [...path, ...(!part ? source.leads.flat() : []), ...manifoldCorners(m)] : path
  }
  const map = useEditView(
    extent(base.runs[index]),
    base.spacing * 2,
    run,
    pick,
    (source, { index: i, insert, endpoint }, delta) => {
      if (endpoint) {
        const next = resizePass(source.points, endpoint, delta, step)
        return setRun(next === source.points ? source : editPath(source, 0, next))
      }
      const snap = (v: number) => Math.round(v / step) * step
      const x = snap(delta.x),
        y = snap(delta.y)
      if (!x && !y) return setRun(source)
      if (insert) {
        const ps = pathOf(source, part)
        source = editPath(source, part, [...ps.slice(0, i), insert, ...ps.slice(i)])
        select(i)
      }
      setRun(moved(source, i, { x, y }))
    },
    setRun,
    record,
    m ? { m, port, part, assign } : undefined,
  )
  const r = 8 / map.s
  const current = { index, route, part, selection }
  function record(prev: RunPath) {
    undo([...past.slice(-49), { ...current, draft: setPath(draft, route, index, prev) }])
    redo([])
  }
  function change(next: Point[], nextIndex = active) {
    record(run)
    setRun(editPath(run, part, next))
    select(nextIndex)
  }
  function trim() {
    const next = trimPass(path, active)
    if (next === path) return
    change(next, active === 0 ? 0 : next.length - 2)
    map.reveal(active === 0 ? next[0] : next.at(-1)!)
  }
  function moved(source: RunPath, i: number, delta: Point) {
    const ps = pathOf(source, part)
    return editPath(
      source,
      part,
      part
        ? ps.map((p, j) => (j === i ? { ...p, x: p.x + delta.x, y: p.y + delta.y } : p))
        : slide(ps, i, delta),
    )
  }
  function nudge(x: number, y: number) {
    record(run)
    setRun(moved(run, active, { x: x * step, y: y * step }))
  }
  function pick(start: Point, radius: number) {
    let nearest = -1,
      best = radius
    if (!part) {
      // Prefer the nearest handle so short passes can still slide by their midpoint.
      const cap = distance(start, ends[0].point) <= distance(start, ends[1].point) ? ends[0] : ends[1]
      const gap = distance(start, cap.point)
      if (gap < radius && gap < distance(start, mid(a, b))) {
        select(cap.pass)
        return { index: cap.pass, endpoint: cap.endpoint }
      }
    }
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
    // A rounded corner can be far from the intersection of its two guides.
    // Picking the arc itself edits the same control point.
    if (geometry && nearest < 0) {
      for (const arc of geometry.arcs) {
        const end = geometry.trace.indexOf(arc.to)
        for (let i = geometry.trace.indexOf(arc.from); i < end; i++) {
          const d = distance(start, geometry.trace[i])
          if (d < best) {
            best = d
            nearest = arc.index
          }
        }
      }
    }
    if (nearest >= 0) select(nearest)
    // Pull directly on a feed leg to create a waypoint, including the short
    // segment next to the port. Taps and pinch gestures leave no new points.
    if (part && nearest < 0) {
      let insert: Point | undefined
      for (let i = 1; i < path.length; i++) {
        const a = turns?.find((t) => t.index === i - 1)?.to ?? path[i - 1],
          b = turns?.find((t) => t.index === i)?.from ?? path[i]
        const dx = b.x - a.x,
          dy = b.y - a.y
        const t = ((start.x - a.x) * dx + (start.y - a.y) * dy) / (dx * dx + dy * dy)
        if (!(t > 0 && t < 1)) continue
        const p = { x: a.x + dx * t, y: a.y + dy * t }
        const d = distance(start, p)
        if (d < best) {
          best = d
          insert = p
          nearest = i
        }
      }
      return { index: nearest, insert }
    }
    return { index: nearest }
  }
  function assign(n: number, source = run, trim = 0) {
    const before = setPath(draft, route, index, source)
    const next = assignPort(routes, before, route, index, n, trim)
    if (next !== before) record(source)
    setDraft(next)
  }
  function togglePort() {
    if (!m) return
    record(run)
    setRun(connectPort(run, m, port, !run.toPort))
  }
  function toggleDiagonal(side: FeedSide) {
    const other = side === 'supply' ? 'return' : 'supply'
    const keepOther = allowsDiagonal(run.diagonalOverride, other)
    const enabled = !allowsDiagonal(run.diagonalOverride, side)
    record(run)
    setRun({
      ...run,
      diagonalOverride: enabled ? (keepOther ? 'both' : side) : keepOther ? other : undefined,
    })
    setSelectedIssue(undefined)
  }
  function addPoint() {
    const at = active < 1 ? 1 : active + 1
    const start = turns?.find((t) => t.index === at - 1)?.to ?? path[at - 1]
    const end = turns?.find((t) => t.index === at)?.from ?? path[at]
    change([...path.slice(0, at), mid(start, end), ...path.slice(at)], at)
  }
  return (
    <div ref={container} className={'loopEditor' + (expanded ? ' expanded' : '')}>
      <div className="editHeader">
        <div className="editTitle">
          <select
            aria-label="Loop to edit"
            value={m ? port : index}
            onChange={(e) => {
              const n = +e.currentTarget.value
              const slot = m && bank.get(n)
              if (slot) go(slot.index, 0, 0, slot.route)
              else if (!m) go(n, 0, 0)
            }}
          >
            {m
              ? Array.from(bank.entries())
                  .filter(([, s]) => !s.reserved)
                  .sort(([a], [b]) => a - b)
                  .map(([n, s]) => (
                    <option key={n} value={n}>
                      Loop {n} · {s.route.row.group.name}
                    </option>
                  ))
              : lock.runs.map((_, i) => (
                  <option key={i} value={i}>
                    Loop U{number - initialIndex + i} · {g.name}
                  </option>
                ))}
          </select>
          {target && m ? (
            <button
              className="editTarget"
              title="Zoom to assigned port"
              aria-label="Zoom to assigned port"
              onClick={() => map.focus(target, m, pitch)}
            >
              <LocateFixed size={16} />
              {refName} · Port {port}
            </button>
          ) : (
            <span>Floor only</span>
          )}
        </div>
        <div className="editTabs">
          {['Floor', 'Supply', 'Return'].map((label, i) => (
            <button
              key={label}
              disabled={i > run.leads.length}
              aria-pressed={part === i}
              onClick={() => {
                go(index, i, i === 2 && map.atPort ? run.leads[1].length - 2 : i ? 1 : 0)
                if (i === part) map.reset()
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="editMap">
        <svg aria-label="Edit tubing" {...map.bind} style={{ cursor: map.pan ? 'grab' : 'crosshair' }}>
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
            <BoilerLayer mains={mains} c={{ x: 0, y: 0, s: 14 / r }} compact />
          </g>
          {m && circle > 0 && (
            <circle
              data-connection-circle=""
              cx={m.x}
              cy={m.y}
              r={circle}
              pointerEvents="none"
              fill={run.connectionOverride ? '#ffab2630' : '#ed58270c'}
              stroke="#c5571c"
              strokeWidth={r * 0.2}
              strokeDasharray={r * 0.8 + ' ' + r * 0.5}
            />
          )}
          <g fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth={r * 0.31}>
            {preview
              .flatMap((r) =>
                r.row === row ? (edited ? loops : r.loops).filter((_, i) => i !== index) : r.loops,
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
              <path
                key={j}
                data-feed={j ? 'return' : 'supply'}
                d={edited?.curves ? leadPath(edited.curves[j]) : 'M' + poly(ps)}
                stroke={j ? '#175ac3' : '#db460d'}
                strokeWidth={r * (part === j + 1 ? 0.55 : 0.3)}
                strokeDasharray={j && part !== 2 ? r + ' ' + r * 0.65 : undefined}
              />
            ))}
            {turns?.map((t) => (
              <polyline
                key={t.index}
                points={poly([t.from, path[t.index], t.to])}
                stroke={color}
                opacity={t.index === active ? 0.62 : 0.32}
                strokeWidth={r * 0.19}
                strokeDasharray={r * 0.52 + ' ' + r * 0.46}
              />
            ))}
            {!part && (
              <line
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={editError ? '#bd2936' : '#ed581f'}
                strokeWidth={r * 0.72}
              />
            )}
          </g>
          {map.tip && m && (
            <g pointerEvents="none" stroke="#087d70" strokeWidth={r * 0.35}>
              <line
                x1={run.toPort ? target!.x : m.x}
                y1={run.toPort ? target!.y : m.y}
                x2={map.tip.x}
                y2={map.tip.y}
                strokeDasharray={r + ' ' + r * 0.65}
              />
              <circle cx={map.tip.x} cy={map.tip.y} r={r} fill="#ecfffa" />
            </g>
          )}
          {issue && related && (
            <g
              data-feed-gap=""
              pointerEvents="none"
              stroke="#b03317"
              strokeWidth={r * 0.27}
              fill="#ffb3224d"
            >
              <line
                x1={issue.points[0].x}
                y1={issue.points[0].y}
                x2={issue.points[1].x}
                y2={issue.points[1].y}
                strokeWidth={r * 0.5}
              />
              {issue.points.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r={r * 1.35} />
              ))}
            </g>
          )}
          {m && (
            <EditManifold
              m={m}
              scale={map.s}
              port={port}
              refName={refName}
              connected={!!run.toPort}
              interactive={!map.pan}
              bank={bank}
              hover={map.tip && numberedPort(m, map.tip, map.s, true)}
              connect={assign}
              approach={part === 2 ? run.leads[1].at(-2)! : run.leads[0][1]}
            />
          )}
          {(part ? path.slice(1, -1) : [mid(a, b)]).map((p, i) => (
            <circle
              data-handle={i}
              key={i}
              cx={p.x}
              cy={p.y}
              r={r * (part && i + 1 !== active ? 0.81 : 1.17)}
              stroke={part ? color : '#ed581f'}
              strokeWidth={r * 0.36}
              fill={part && i + 1 !== active ? 'white' : '#fff0e5'}
            />
          ))}
          {!part &&
            ends.map(({ point, ink, endpoint, label }) => (
              <g key={endpoint} data-endpoint={endpoint} transform={'translate(' + coord(point) + ')'}>
                <title>{label} · Drag along the pass to change its length</title>
                <rect
                  x={-r}
                  y={-r}
                  width={2 * r}
                  height={2 * r}
                  rx={r * 0.32}
                  fill={ink}
                  stroke="white"
                  strokeWidth={r * 0.24}
                />
                <circle r={r * 0.32} fill="white" />
              </g>
            ))}
        </svg>
        <div className="editZoom">
          <button
            title={expanded ? 'Show controls' : 'Expand drawing'}
            aria-label={expanded ? 'Show controls' : 'Expand drawing'}
            onClick={() => expand(!expanded)}
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </button>
          <button title="Pan" aria-label="Pan drawing" aria-pressed={map.pan} onClick={map.togglePan}>
            <Hand />
          </button>
          <button title="Zoom in" aria-label="Zoom in" onClick={() => map.zoom(1.5)}>
            <Plus />
          </button>
          <button title="Zoom out" aria-label="Zoom out" onClick={() => map.zoom(1 / 1.5)}>
            <Minus />
          </button>
          <button title="Fit path" aria-label="Fit path" onClick={() => map.fit(extent(run))}>
            <Scan />
          </button>
        </div>
        {expanded && editError && (
          <div role="alert" className="editWarning">
            {issue ? endsInIssue.map(feedName).join(' / ') + ' · ' + detail : editError || error}
          </div>
        )}
      </div>
      <div className="editPanel">
        <div className="editDetails">
          {m && (
            <div className="editBank">
              <div>
                <strong>
                  {refName} · {m.name}
                </strong>
                <small>
                  {run.toPort ? 'At port ' + port : 'At center'} ·{' '}
                  {units === 'ft' ? +pitch.toFixed(3) + '″' : +(pitch * 25.4).toFixed(2) + ' mm'}{' '}
                  centers
                </small>
              </div>
              <button aria-pressed={!!run.toPort} onClick={togglePort}>
                {run.toPort ? 'Use center' : 'Route to port ' + port}
              </button>
            </div>
          )}
          {m && (
            <label className="portSelect">
              Loop port
              <select
                aria-label="Assign loop port"
                value={port}
                onChange={(e) => assign(+e.currentTarget.value)}
              >
                {Array.from({ length: m.ports }, (_, i) => i + 1).map((n) => {
                  const slot = bank.get(n)
                  return (
                    <option key={n} value={n} disabled={slot?.reserved}>
                      {n === port
                        ? 'Port ' + n + ' · Current'
                        : slot?.reserved
                          ? 'Port ' + n + ' · Reserved'
                          : slot
                            ? 'Swap with ' + n + ' · ' + slot.route.row.group.name
                            : 'Move to ' + n + ' · Free'}
                    </option>
                  )
                })}
              </select>
            </label>
          )}
          {m && (circle > 0 || !!run.connectionOverride) && (
            <div className="circleOverride">
              <label>
                <input
                  type="checkbox"
                  checked={!!run.connectionOverride}
                  onChange={(e) => {
                    record(run)
                    setRun({ ...run, connectionOverride: e.target.checked ? radius : undefined })
                  }}
                />
                Override inside circle
              </label>
              <button
                aria-label="Zoom to connection circle"
                title="Zoom to connection circle"
                onClick={() =>
                  map.fit([
                    { x: m.x - circle, y: m.y - circle },
                    { x: m.x + circle, y: m.y + circle },
                  ])
                }
              >
                <LocateFixed size={15} />
                {digits(circle)}
              </button>
              <small>
                Inside the dashed circle, this loop can leave the grid and cross other {refName} feeds.
                Verify separation on site.
              </small>
            </div>
          )}
          {m && (m.feeds?.integrated || run.diagonalOverride) && (
            <div
              className="diagonalOverride"
              role="group"
              aria-label="Allow diagonals beyond transition"
            >
              <strong>Allow diagonals beyond transition</strong>
              {(['supply', 'return'] as const).map((side) => (
                <label key={side}>
                  <input
                    type="checkbox"
                    aria-label={'Allow ' + side + ' diagonals beyond transition'}
                    checked={allowsDiagonal(run.diagonalOverride, side)}
                    onChange={() => toggleDiagonal(side)}
                  />
                  {side === 'supply' ? 'Supply' : 'Return'}
                </label>
              ))}
              <small>Applies to this loop. Other checks stay on.</small>
            </div>
          )}
          <p>
            {m && 'Tap a numbered port or drag a connection to it. Occupied ports swap both loops. '}
            {part
              ? 'Pull on a straight line to add a bend. Select a point to round it. Dashed guides meet at the draggable corner.'
              : 'Drag a square along the pipe to change its length. Drag the circle to slide a pass. Trim removes the first or last pass and reconnects its lead.'}{' '}
            Pinch or scroll to zoom.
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
            <button
              aria-label="Next section"
              disabled={active >= last}
              onClick={() => select(active + 1)}
            >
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
          {part ? (
            <CornerTools
              key={g.id + '-' + index + '-' + part + '-' + active}
              run={run}
              lead={part - 1}
              index={active}
              units={units}
              minimum={row.pex.radius ?? 0}
              apply={(next) => {
                record(run)
                setRun(next)
                // Return points are stored floor first, so a removed overlap
                // shifts the remaining handles back toward index one.
                if (part === 2 && next.leads[1].length < path.length)
                  select(Math.max(1, active + next.leads[1].length - path.length))
              }}
            />
          ) : (
            <div className="editTools floorEnds">
              {ends.map(({ label, ink, point, pass }) => (
                <button
                  key={label}
                  aria-pressed={active === pass}
                  title={'Zoom to floor ' + label.toLowerCase()}
                  onClick={() => {
                    select(pass)
                    const d = base.spacing * 2
                    map.fit([
                      { x: point.x - d, y: point.y - d },
                      { x: point.x + d, y: point.y + d },
                    ])
                  }}
                >
                  <i style={{ background: ink }} />
                  {label}
                </button>
              ))}
              <button
                disabled={!last || (active !== 0 && active !== last)}
                onClick={trim}
                title={
                  !last ? 'Keep at least one floor pass' : 'Select the first or last pass to remove it'
                }
              >
                <Scissors size={15} /> Trim floor pass
              </button>
            </div>
          )}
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
                disabled={
                  active < first || (!part && Math.abs(x * (a.y - b.y) + y * (b.x - a.x)) < 1e-6)
                }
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
          {issue ? (
            <div className="issue feedGap">
              {!related && (
                <strong>
                  {partialOnly
                    ? 'You can lock your edits. Other feeds need review.'
                    : 'Another port needs attention before saving.'}
                </strong>
              )}
              <div className="gapActions">
                {endsInIssue.map((end) => (
                  <button key={feedName(end)} disabled={!canEdit(end)} onClick={() => locate(end)}>
                    {canEdit(end) ? 'Edit ' : 'Reserved '}
                    {feedName(end)}
                  </button>
                ))}
                {issues.length > 1 && (
                  <button
                    onClick={() =>
                      setSelectedIssue(issueKey(issues[(currentIssue + 1) % issues.length]))
                    }
                  >
                    Next {currentIssue + 1}/{issues.length}
                  </button>
                )}
              </div>
              <div role="status">{detail}</div>
              {endsInIssue.some((e) => !canEdit(e)) && (
                <small>
                  Reserved feeds belong to an incomplete group. Review its connections in Routes.
                </small>
              )}
              {related && failedFit && (
                <small>No fit found. Move the marked leads or undo the edit.</small>
              )}
              {related && (
                <div className="gapActions">
                  <button onClick={() => map.fit(issue.points)}>
                    <LocateFixed size={15} />
                    Zoom to gap
                  </button>
                  {flaggedSide && (
                    <button className="allowDiagonal" onClick={() => toggleDiagonal(flaggedSide)}>
                      Override {flaggedSide}
                    </button>
                  )}
                  <button onClick={repair} className="fitFeeds" disabled={failedFit}>
                    Fit feeds · P{port}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <p role="status" className={error || overrideNotice ? 'issue' : 'editOk'}>
              {partialOnly
                ? 'You can lock your edits. Other feeds need review. ' + error
                : editError ||
                  error ||
                  overrideNotice || (
                    <>
                      <Check size={16} /> No crossings detected. Check spacing and feed bends.
                    </>
                  )}
            </p>
          )}
        </div>
        <div className="groupActions">
          <button onClick={cancel}>Back</button>
          {canLockEdits && (
            <button
              disabled={!!editError}
              className={partialOnly ? 'primary' : undefined}
              onClick={() => saveEdits(true)}
            >
              Lock edits
            </button>
          )}
          <button className="primary" disabled={!!error} onClick={() => saveEdits(false)}>
            <Lock size={16} />
            Keep &amp; lock {touched.length > 1 ? 'groups' : 'group'}
          </button>
        </div>
      </div>
    </div>
  )
}
