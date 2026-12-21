import { useMemo, useState } from 'react'
import { Check, TriangleAlert } from 'lucide-react'
import { Diagram } from './GroupPreview.tsx'
import { color } from './geometry.ts'
import { generateRoutes } from './routes.ts'
import { pipeLength } from './piping.ts'
import type { Schedule } from './piping.ts'
import type { Pattern, Plan, Units } from './model.ts'

export function RoutePreview({
  plan,
  schedule,
  units,
  apply,
  cancel,
}: {
  plan: Plan
  schedule: Schedule
  units: Units
  apply: (pattern?: Pattern) => void
  cancel: () => void
}) {
  const [pattern, setPattern] = useState<Pattern>(plan.routing ?? 'spiral')
  const [focus, setFocus] = useState('')
  const routes = useMemo(
    () => generateRoutes(schedule, plan.zones ?? [], pattern),
    [schedule, plan, pattern],
  )
  const loops = routes.flatMap((r) => r.loops)
  const floor = loops.reduce((sum, l) => sum + l.floor, 0)
  const over = loops.filter((l) => l.over).length
  const missing = routes.filter((r) => !r.loops.length).length
  let index = 0
  return (
    <div className="groupPreview routePreview">
      <div className="patterns">
        {(['spiral', 'serpentine'] as const).map((p) => (
          <button key={p} aria-pressed={pattern === p} onClick={() => setPattern(p)}>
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
      <p>
        Totals include extra per end and estimated straight-line travel to assigned manifolds. Check
        coverage and bend radii before installation.
      </p>
      {(over > 0 || missing > 0) && (
        <p role="alert" className="issue">
          {[
            over ? over + ' over limit' : '',
            missing
              ? missing + (missing === 1 ? ' group without routes' : ' groups without routes')
              : '',
          ]
            .filter(Boolean)
            .join(' · ')}
          . Review the marked groups below.
        </p>
      )}
      <div className="runHeading">
        <span>Tap a group to zoom</span>
        <span>Total / limit</span>
      </div>
      <div className="routeList">
        {routes.map(({ row, issues, loops, pattern: actual }) => {
          const bank = plan.manifolds?.findIndex((m) => m.id === row.manifold?.id) ?? -1
          const g = row.group
          return (
            <div key={g.id} className="routeItem">
              <button aria-pressed={focus === g.id} onClick={() => setFocus(focus === g.id ? '' : g.id)}>
                <span className="zoneDot" style={{ background: color(g) }} />
                <strong>{g.name}</strong>
                <small>{actual === 'spiral' ? 'Spiral' : 'Serpentine'}</small>
              </button>
              {loops.map((l, i) => (
                <div key={i} className={'runRow' + (l.over ? ' over' : '')}>
                  <b style={{ background: l.over ? '#bd2936' : color(g) }}>{++index}</b>
                  <span>
                    {bank < 0
                      ? 'Unassigned'
                      : 'M' + (bank + 1) + (l.port ? ' · Port ' + l.port : ' · No port')}
                  </span>
                  <span>
                    {l.over && <TriangleAlert size={14} />} {pipeLength(l.total, units)} /{' '}
                    {pipeLength(row.pex.limit, units)}
                  </span>
                </div>
              ))}
              {issues.length > 0 && <p className="issue">{issues.join(' ')}</p>}
            </div>
          )
        })}
      </div>
      <div className="groupActions">
        {plan.routing && <button onClick={() => apply()}>Clear routes</button>}
        <button onClick={cancel}>Cancel</button>
        <button className="primary" disabled={!loops.length} onClick={() => apply(pattern)}>
          <Check size={16} />
          Show on plan
        </button>
      </div>
    </div>
  )
}
