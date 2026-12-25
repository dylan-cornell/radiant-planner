import { loopLabel } from './ports.ts'
import { automaticTransition, automaticLimit, preferredTransition } from './feeds.ts'
import { useTransitions } from './useTransitions.ts'
import { length } from './model.ts'
import { BoundaryEditor } from './BoundaryEditor.tsx'
import { divisionsOf, seams } from './divisions.ts'
import { Columns2 } from 'lucide-react'
import { setbackSummary } from './setbacks.ts'
import { useMemo, useState } from 'react'
import { OptimizePreview } from './OptimizePreview.tsx'
import { WandSparkles } from 'lucide-react'
import { LoopEditor } from './LoopEditor.tsx'
import { snapshot, withLock, review } from './manual.ts'
import type { RouteLock } from './manual.ts'
import { Check, TriangleAlert, Lock, LockOpen, Pencil } from 'lucide-react'
import { Diagram } from './GroupPreview.tsx'
import { color, loopInk } from './geometry.ts'
import { generateRoutes } from './routes.ts'
import { coverage } from './geometry.ts'
import { pipeLength, schedule as allocate } from './piping.ts'
import type { Schedule } from './piping.ts'
import type { Pattern, Plan, Units } from './model.ts'

export function RoutePreview({
  plan: original,
  schedule,
  units,
  apply,
  cancel,
}: {
  plan: Plan
  schedule: Schedule
  units: Units
  apply: (plan: Plan) => void
  cancel: () => void
}) {
  const [draft, setPlan] = useState(original)
  const [pattern, setPattern] = useState<Pattern>(original.routing ?? 'spiral')
  const { plan, pending, progress, sizes, error } = useTransitions(draft, pattern)
  const wallSummary = setbackSummary(plan, units)
  const [optimizing, setOptimizing] = useState(false)
  const [divide, setDivide] = useState<{ group: number; start: number }>()
  const [edit, setEdit] = useState<{ group: number; index: number; number: number }>()
  const [notice, warn] = useState('')
  const [focus, setFocus] = useState('')
  const routes = useMemo(() => {
    if (pending) return []
    const zones = plan.zones ?? []
    const selected =
      plan === original && pattern === (plan.routing ?? 'spiral')
        ? schedule
        : allocate({ ...plan, routing: pattern }, coverage(zones).usable)
    return generateRoutes(selected, zones, pattern)
  }, [schedule, plan, original, pattern, pending])
  const loops = routes.flatMap((r) => r.loops)
  const floor = loops.reduce((sum, l) => sum + l.floor, 0)
  const travel = loops.reduce((sum, l) => sum + l.travel, 0)
  const incomplete = routes.some((r) => !r.row.manifold || r.loops.some((l) => l.blocked || !l.port))
  const blocked = loops.filter((l) => l.blocked).length
  const over = loops.filter((l) => l.over).length
  const missing = routes.filter((r) => !r.loops.length).length
  const tight = routes.reduce((sum, r) => sum + r.loops.filter((l) => l.tight).length, 0)
  const crowded = routes.some((r) => r.crowded)
  const conflicts = routes.filter((r) => r.feedConflict).length
  const changed = draft !== original
  function update(id: string, lock?: RouteLock) {
    setPlan(withLock(plan, id, lock))
    setDivide(undefined)
    setEdit(undefined)
    warn('')
  }
  if (optimizing)
    return (
      <OptimizePreview
        plan={{ ...plan, routing: pattern }}
        units={units}
        back={() => setOptimizing(false)}
        choose={(next) => {
          setPlan(next)
          setPattern(next.routing ?? 'spiral')
          setFocus('')
          warn('')
          setOptimizing(false)
        }}
      />
    )
  if (divide) {
    const route = routes[divide.group]
    return (
      <BoundaryEditor
        plan={plan}
        routes={routes}
        route={route}
        initial={divisionsOf(route)!}
        start={divide.start}
        units={units}
        cancel={() => setDivide(undefined)}
        save={(lock) => update(route.row.group.id, lock)}
      />
    )
  }
  if (edit) {
    const route = routes[edit.group]
    return (
      <LoopEditor
        plan={plan}
        routes={routes}
        route={route}
        index={edit.index}
        number={edit.number}
        units={units}
        cancel={() => setEdit(undefined)}
        save={(next) => {
          setPlan(next)
          setEdit(undefined)
          warn('')
        }}
      />
    )
  }
  const patterns = (
    <div className="patterns">
      {(['spiral', 'serpentine'] as const).map((p) => (
        <button
          key={p}
          aria-pressed={pattern === p}
          onClick={() => {
            setPattern(p)
            warn('')
          }}
        >
          <svg
            width="32"
            height="28"
            viewBox="0 0 32 28"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path
              d={
                p === 'spiral'
                  ? 'M2 2H30V26H2V12H20V16H7V21H25V7H2'
                  : 'M2 2H27a3 3 0 0 1 0 6H5a3 3 0 0 0 0 6H27a3 3 0 0 1 0 6H5a3 3 0 0 0 0 6H30'
              }
            />
          </svg>
          {p === 'spiral' ? 'Spiral' : 'Serpentine'}
        </button>
      ))}
    </div>
  )
  const actions = (
    <div className="groupActions">
      {plan.routing && !changed && (
        <button onClick={() => apply({ ...plan, routing: undefined })}>
          {plan.zones?.some((g) => g.lock) ? 'Hide routes' : 'Clear routes'}
        </button>
      )}
      <button onClick={cancel}>Cancel</button>
      <button
        className="primary"
        disabled={pending || !!error || (!loops.length && !changed)}
        onClick={() => {
          let next = plan
          for (const { row } of routes)
            if (row.refreshed) next = withLock(next, row.group.id, row.refreshed)
          apply({ ...next, routing: pattern })
        }}
      >
        <Check size={16} />
        Show on plan
      </button>
    </div>
  )
  if (pending)
    return (
      <div className="groupPreview routePreview">
        {patterns}
        <div className="autoSizing" role="status">
          <strong>Finding shortest transition{progress ? ' · M' + progress.bank : '…'}</strong>
          <progress
            aria-label="Automatic transition search"
            value={progress?.checking ?? 0}
            max={automaticLimit}
          />
          {progress && (
            <span>
              Checking {length(progress.checking, units)} of {length(automaticLimit, units)}
            </span>
          )}
        </div>
        {actions}
      </div>
    )
  let index = 0
  return (
    <div className="groupPreview routePreview">
      {patterns}
      {error && (
        <p role="alert" className="issue">
          {error}
        </p>
      )}
      {!!sizes?.length && (
        <div className="autoSizing" role="status">
          <strong>Automatic transitions</strong>
          {sizes.map((s) => {
            const bank = 'M' + (1 + plan.manifolds!.findIndex((m) => m.id === s.id))
            return s.length === null ? (
              <p key={s.id} className="issue">
                {bank} · No fit through {length(automaticLimit, units)}. Move the manifold or split the
                group.
              </p>
            ) : (
              <div key={s.id}>
                {bank} · {length(s.length, units)}
                {s.length > preferredTransition &&
                  ' · Above ' + length(preferredTransition, units) + ' preference'}
              </div>
            )
          })}
        </div>
      )}
      <button className="optimizeButton" onClick={() => setOptimizing(true)}>
        <WandSparkles size={16} />
        Optimize routes
      </button>
      {plan.optimization && (
        <div className="tuned">
          Optimized · {plan.optimization.tolerance}% target
          <button onClick={() => setPlan({ ...plan, optimization: undefined })}>
            Standard routing
          </button>
        </div>
      )}
      {schedule.mains?.warnings.map((w) => (
        <p key={w} className="issue">
          {w}
        </p>
      ))}
      <Diagram plan={plan} added={[]} routes={routes} focus={focus} />
      <div className="routeLegend">
        <span>Supply</span>
        <span>Return</span>
        <button onClick={() => setFocus('')} disabled={!focus}>
          All groups
        </button>
      </div>
      <div className="routeSummary">
        <strong>
          {loops.length} floor {loops.length === 1 ? 'run' : 'runs'}
        </strong>
        <strong>{pipeLength(floor, units)} on floor</strong>
      </div>
      {travel > 0 && (
        <div className="routeSummary">
          <span>Supply + return</span>
          <strong>{pipeLength(travel, units)}</strong>
        </div>
      )}
      <p>
        {wallSummary && (
          <>
            Wall minimums · {wallSummary}.<br />
          </>
        )}
        {loops.length > 1 && (
          <>Use the padlock beside a loop to hold it while the other loops regenerate. </>
        )}
        Connected totals include both leads and extra per end. Check feed separation, walls and bend
        radii.
        {incomplete && ' Runs without a connection show floor length only.'}
      </p>
      {notice && (
        <p role="alert" className="issue">
          {notice}
        </p>
      )}
      {(over > 0 || missing > 0 || blocked > 0 || tight > 0 || conflicts > 0 || crowded) && (
        <p role="alert" className="issue">
          {[
            crowded ? 'Feed spacing conflict · review before installation' : '',
            conflicts
              ? conflicts +
                (conflicts === 1 ? ' group with crossing feeds' : ' groups with crossing feeds')
              : '',
            tight ? tight + ' below bend radius' : '',
            blocked ? blocked + (blocked === 1 ? ' blocked connection' : ' blocked connections') : '',
            over ? over + ' over limit' : '',
            missing
              ? missing + (missing === 1 ? ' group without routes' : ' groups without routes')
              : '',
          ]
            .filter(Boolean)
            .join(' · ')}
          . Review the marked groups below.
          {routes.some(
            (r) =>
              r.crowded && r.row.manifold?.feeds?.integrated && !automaticTransition(r.row.manifold),
          ) &&
            ' To find the shortest transition, select the manifold in Piping and open Feed spacing & corridor.'}
        </p>
      )}
      <div className="runHeading">
        <span>Tap a group to zoom</span>
        <span>Total / limit</span>
      </div>
      <div className="routeList">
        {routes.map(({ row, issues, loops, pattern: actual }, group) => {
          const bank = plan.manifolds?.findIndex((m) => m.id === row.manifold?.id) ?? -1
          const g = row.group
          const editable =
            loops.length > 0 && loops.every((l) => !l.blocked && (!row.manifold || l.port))
          const bands = divisionsOf(routes[group])
          const start = index
          index += loops.length
          const fixed = g.lock?.fixed ?? (g.lock ? g.lock.runs.map((_, i) => i) : [])
          function toggle(i: number) {
            const route = routes[group]
            const next = fixed.includes(i) ? fixed.filter((n) => n !== i) : [...fixed, i]
            if (!next.length) return update(g.id)
            const lock = snapshot(route)
            const { error } = review(plan, routes, route, lock)
            if (error) return warn(g.name + ' · ' + error)
            update(g.id, next.length === loops.length ? lock : { ...lock, fixed: next })
          }
          return (
            <div key={g.id} className="routeItem">
              <div className="lockBar">
                <button
                  aria-pressed={focus === g.id}
                  onClick={() => setFocus(focus === g.id ? '' : g.id)}
                >
                  <span className="zoneDot" style={{ background: color(g) }} />
                  <strong>{g.name}</strong>
                  <small>
                    {loops.some((l) => l.pattern && l.pattern !== actual)
                      ? 'Mixed'
                      : actual === 'spiral'
                        ? 'Spiral'
                        : 'Serpentine'}
                  </small>
                </button>
                <button
                  className="lockButton"
                  disabled={!g.lock && !editable}
                  aria-label={(g.lock ? 'Unlock ' : 'Lock ') + g.name}
                  onClick={() => {
                    if (g.lock) return update(g.id)
                    const route = routes[group],
                      lock = snapshot(route)
                    const { error } = review(plan, routes, route, lock)
                    if (error) return warn(g.name + ' · ' + error)
                    update(g.id, lock)
                  }}
                >
                  {g.lock ? <Lock size={14} /> : <LockOpen size={14} />}
                  {g.lock?.fixed ? 'Unlock ' + fixed.length : g.lock ? 'Unlock' : 'Lock'}
                </button>
              </div>
              {bands && seams(bands, !row.manifold?.feeds?.axis).length > 0 && (
                <button className="divideButton" onClick={() => setDivide({ group, start })}>
                  <Columns2 size={16} />
                  {g.lock?.divisions ? 'Edit boundaries' : 'Loop boundaries'}
                </button>
              )}
              {editable && loops.length > 1 && !bands && g.lock && !g.lock.divisions && (
                <p>
                  Unlock the group to adjust automatic loop boundaries. Unlocking replaces manual edits.
                </p>
              )}
              {loops.map((l, i) => (
                <div key={i} className={'runRow' + (l.over || l.tight ? ' over' : '')}>
                  <b
                    style={{
                      background: l.over
                        ? '#bd2936'
                        : row.colorLoops
                          ? loopInk(start + i + 1)
                          : color(g),
                    }}
                  >
                    {l.port || 'U' + (start + i + 1)}
                  </b>
                  <span>
                    {bank < 0
                      ? 'Unassigned'
                      : 'M' + (bank + 1) + (l.port ? ' · Port ' + l.port : ' · No port')}
                  </span>
                  <span className="runLength">
                    {(l.over || l.tight) && <TriangleAlert size={14} />}{' '}
                    {l.blocked || bank < 0 || !l.port
                      ? pipeLength(l.floor, units) + ' floor'
                      : pipeLength(l.total, units) + ' / ' + pipeLength(row.pex.limit, units)}
                    {l.leads.length > 0 && (
                      <small className="leadLength">{pipeLength(l.travel, units)} leads</small>
                    )}
                  </span>
                  {loops.length > 1 && (
                    <button
                      type="button"
                      className="fixRun"
                      disabled={!editable}
                      aria-pressed={fixed.includes(i)}
                      aria-label={
                        (fixed.includes(i) ? 'Unlock loop ' : 'Lock loop ') +
                        loopLabel(row, l.port, start + i + 1)
                      }
                      title={fixed.includes(i) ? 'Unlock this loop' : 'Lock this loop'}
                      onClick={() => toggle(i)}
                    >
                      {fixed.includes(i) ? <Lock size={14} /> : <LockOpen size={14} />}
                    </button>
                  )}
                  <button
                    className="editRun"
                    aria-label={'Edit loop ' + loopLabel(row, l.port, start + i + 1)}
                    disabled={!editable}
                    onClick={() => {
                      warn('')
                      setEdit({ group, index: i, number: start + i + 1 })
                    }}
                  >
                    <Pencil size={14} />
                    Edit
                  </button>
                </div>
              ))}
              {issues.length > 0 && <p className="issue">{issues.join(' ')}</p>}
            </div>
          )
        })}
      </div>
      {changed && (
        <p className="pending" role="status">
          Use Show on plan to save changes. Unlocked groups regenerate automatically.
        </p>
      )}
      {actions}
    </div>
  )
}
