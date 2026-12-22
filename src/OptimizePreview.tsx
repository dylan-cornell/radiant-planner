import { reserved } from './boiler.ts'
import { useEffect, useState, useMemo } from 'react'
import { ArrowLeft, Check, ZoomIn, ZoomOut } from 'lucide-react'
import { Diagram } from './GroupPreview.tsx'
import { allShapes, area, length } from './model.ts'
import type { Plan, Units } from './model.ts'
import { touches } from './connections.ts'
import { coverage } from './geometry.ts'
import { pipeLength } from './piping.ts'
import type { compare, Layout } from './optimize.ts'
import './optimize.css'

type Props = { plan: Plan; units: Units; choose: (plan: Plan) => void; back: () => void }
type Comparison = ReturnType<typeof compare>
const percent = (n: number) => Math.ceil(n * 10 - 1e-7) / 10 + '%'
const pattern = (l: Layout) =>
  l.routes.every((r) => r.loops.every((loop) => (loop.pattern ?? r.pattern) === 'spiral'))
    ? 'Spiral'
    : l.routes.every((r) => r.loops.every((loop) => (loop.pattern ?? r.pattern) === 'serpentine'))
      ? 'Serpentine'
      : 'Mixed'
function changes(plan: Plan, next: Plan, units: Units) {
  const changes: string[] = []
  for (const [i, m] of (next.manifolds ?? []).entries()) {
    const old = plan.manifolds?.find((v) => v.id === m.id)
    if (old && (old.x !== m.x || old.y !== m.y)) {
      const move = (d: number, a: string, b: string) =>
        d ? length(Math.abs(d), units) + ' ' + (d < 0 ? a : b) : ''
      changes.push(
        'Move M' +
          (i + 1) +
          ' ' +
          [move(m.x - old.x, 'left', 'right'), move(m.y - old.y, 'up', 'down')]
            .filter(Boolean)
            .join(' and '),
      )
    }
  }
  for (const g of next.zones ?? []) {
    if (g.kind !== 'group') continue
    const old = plan.zones?.find((r) => r.id === g.id)
    if (!old) changes.push(g.name + ' added')
    else if (g.w !== old.w || g.h !== old.h) {
      const dimension = g.w !== old.w ? 'w' : 'h'
      changes.push(
        g.name +
          ' ' +
          (dimension === 'w' ? 'width' : 'height') +
          ' ' +
          length(old[dimension], units) +
          ' → ' +
          length(g[dimension], units),
      )
    }
  }
  return changes.join(' · ')
}

export function OptimizePreview({ plan, units, choose, back }: Props) {
  const [target, setTarget] = useState(plan.optimization?.tolerance ?? 10)
  const [reshape, setReshape] = useState(true)
  const [relocate, allowMoves] = useState(false)
  const [fill, setFill] = useState(false)
  const [result, setResult] = useState<Comparison>()
  const [error, setError] = useState('')
  const [selected, select] = useState(0)
  const [highlight, setHighlight] = useState(true)
  const [zoom, setZoom] = useState(false)
  const free = useMemo(() => coverage([...allShapes(plan), ...reserved(plan)]).remaining, [plan])
  const canSplit = plan.zones?.some(
    (g) =>
      g.kind === 'group' &&
      !g.lock &&
      g.assignment?.target === undefined &&
      (plan.manifolds ?? []).filter((m) => touches(g, m, plan.zones ?? [])).length > 1,
  )
  const canAdjust =
    canSplit || (plan.zones ?? []).filter((g) => g.kind === 'group' && !g.points && !g.lock).length >= 2
  useEffect(() => {
    setResult(undefined)
    setError('')
    select(0)
    const worker = new Worker(new URL('./optimize.worker.ts', import.meta.url), { type: 'module' })
    worker.onerror = () => setError('Could not calculate layouts. Try again or simplify the plan.')
    worker.onmessage = ({ data }) => {
      if (data.error) setError(data.error)
      else {
        setResult(data)
        select(data.select)
      }
      worker.terminate()
    }
    worker.postMessage({ plan, tolerance: target, reshape: reshape && canAdjust, fill, relocate })
    return () => worker.terminate()
  }, [plan, target, reshape, canAdjust, fill, relocate])
  const rows = result ? [result.current, ...result.alternatives] : []
  const active = rows[selected]
  const pickups = active?.routes.flatMap((r) => r.loops).reduce((n, l) => n + (l.pickups ?? 0), 0)
  const metric = units === 'ft' ? 'ft²' : 'm²'
  const gap = (layout: Layout) => area(layout.gaps.area, units).split(' ')[0]
  return (
    <div className="groupPreview routePreview optimizer">
      <div className="optHeading">
        <strong>Compare layouts</strong>
        <label>
          Target spread
          <select value={target} onChange={(e) => setTarget(+e.target.value)}>
            {[5, 10, 15, 20, 25, 30].map((n) => (
              <option key={n} value={n}>
                {n}%
              </option>
            ))}
          </select>
        </label>
      </div>
      {plan.manifolds?.some((m) => !plan.zones?.some((g) => g.lock?.manifold === m.id)) && (
        <label className="groupChoice">
          <input type="checkbox" checked={relocate} onChange={(e) => allowMoves(e.target.checked)} />
          Suggest manifold positions
        </label>
      )}
      {canAdjust && (
        <label className="groupChoice">
          <input type="checkbox" checked={reshape} onChange={(e) => setReshape(e.target.checked)} />
          {canSplit ? 'Allow group splits and edge changes' : 'Allow shared group edges to move'}
        </label>
      )}
      {free > 0.01 && (
        <label className="groupChoice">
          <input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} />
          Fill ungrouped floor ({area(free, units)})
        </label>
      )}
      {error ? (
        <p className="issue" role="alert">
          {error}
        </p>
      ) : !active ? (
        <div className="optBusy" role="status">
          Checking routes, spacing and connections…
        </div>
      ) : (
        <>
          <div className={'gapDiagram' + (zoom ? ' enlarged' : '')} key={selected}>
            <Diagram
              plan={active.plan}
              added={[]}
              routes={active.routes}
              gaps={highlight ? active.gaps.rings : undefined}
            />
          </div>
          <div className="mapControls">
            <label className="groupChoice">
              <input
                type="checkbox"
                checked={highlight}
                onChange={(e) => setHighlight(e.target.checked)}
              />
              <i />
              Show gaps
            </label>
            <button onClick={() => setZoom(!zoom)}>
              {zoom ? <ZoomOut size={15} /> : <ZoomIn size={15} />}
              {zoom ? 'Fit' : 'Enlarge'}
            </button>
          </div>
          <div className="optGrid optHead">
            <span>Layout</span>
            <span>Spread</span>
            <span>Gap ({metric})</span>
            <span>Feeds ({units})</span>
          </div>
          {rows.map((layout, i) => (
            <button
              key={i}
              className="optGrid optRow"
              aria-pressed={i === selected}
              onClick={() => select(i)}
            >
              <span>{i ? String.fromCharCode(64 + i) + ' · ' + pattern(layout) : 'Current'}</span>
              <span className={layout.issues.length || layout.spread > target ? 'missed' : ''}>
                {layout.issues.length ? 'Review' : percent(layout.spread)}
              </span>
              <span>{gap(layout)}</span>
              <span>{pipeLength(layout.travel, units).split(' ')[0]}</span>
            </button>
          ))}
          <div className="optDetails" aria-live="polite">
            <strong>
              {active.count} runs · {pattern(active)}
            </strong>
            {!!active.banks.length && !active.issues.length && (
              <span>{active.spread <= target ? 'Within target' : 'Above target'}</span>
            )}
            {active.banks.map((b) => (
              <div key={b.name}>
                {b.name} · {b.count} loops · {pipeLength(b.min, units)} – {pipeLength(b.max, units)} ·{' '}
                {percent(b.spread)}
              </div>
            ))}
            {!!pickups && (
              <div className="adjustments">
                {pickups === 1 ? '1 early turn' : pickups + ' early turns'} · Adjacent loops cover the
                remaining passes.
              </div>
            )}
            {active.adjusted && <div className="adjustments">{changes(plan, active.plan, units)}</div>}
          </div>
          {!!active.issues.length && <p className="issue">{active.issues.join(' ')}</p>}
          {rows.length === 1 && (
            <p className="issue">
              {!plan.manifolds?.length
                ? 'Place a manifold to compare connected layouts.'
                : active.issues.length
                  ? 'No complete alternative passed the routing checks. Review the issues above.'
                  : 'No different valid layout found. Locked groups stay fixed.'}
            </p>
          )}
          <p>
            Spread is the longest minus shortest loop divided by the average, shown for the worst
            manifold. Lengths include both feeds and end allowances.
          </p>
          <p>
            Orange marks usable floor farther than 60% of the spacing from drawn tubing, including
            feeds. This estimates pipe spacing only. Verify heat output separately.
          </p>
        </>
      )}
      <div className="groupActions">
        <button onClick={back}>
          <ArrowLeft size={16} />
          Back
        </button>
        <button className="primary" disabled={!active || !selected} onClick={() => choose(active.plan)}>
          <Check size={16} />
          Use layout
        </button>
      </div>
    </div>
  )
}
