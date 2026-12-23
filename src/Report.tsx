import { setbackSummary } from './setbacks.ts'
import { stockLength } from './installation.ts'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  ClipboardList,
  Download,
  Flame,
  Layers,
  Lock,
  Map,
  Printer,
  TriangleAlert,
} from 'lucide-react'
import { ViewerGridButton } from './Grid.tsx'
import { SheetDrawing } from './Canvas.tsx'
import { allShapes, area, bounds, length } from './model.ts'
import type { Plan, Units } from './model.ts'
import { loopInk } from './geometry.ts'
import type { Route } from './routes.ts'
import { pipeLength } from './piping.ts'
import type { Schedule } from './piping.ts'
import { materialCSV, scheduleCSV, smallLength, smallUnit, takeoff, unitLength } from './report.ts'
import type { Takeoff } from './report.ts'
import './report.css'

const Drawing = memo(SheetDrawing)

type Props = {
  plan: Plan
  units: Units
  schedule: Schedule
  routes?: Route[]
  close: () => void
  drawings: () => void
  openRoutes: () => void
  download: (name: string, content: string, type: string) => void
}

function LoopTable({ data }: { data: Takeoff }) {
  const { runs, units, assignments } = data
  const value = (n: number | null) => (n === null ? '—' : unitLength(n, units).toFixed(1))
  return (
    <>
      <p>
        Lengths in {units}. Extra includes both ends. Loop numbers match the drawing. Coil assignments
        are estimates.
      </p>
      <table className="loopSchedule">
        <thead>
          <tr>
            {[
              'Loop',
              'Heating group',
              'Port',
              'PEX / spacing',
              'Floor',
              'Supply',
              'Return',
              'Extra',
              'Total',
              'Limit',
              'Coil',
              'Status',
            ].map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.number}>
              <td>
                <span className="runBadge" style={{ background: loopInk(r.number) }}>
                  {r.port || r.label}
                </span>
              </td>
              <td>
                {r.group.lock && <Lock size={12} />} {r.group.name}
                <small>
                  {r.pattern === 'spiral' ? 'Spiral' : 'Serpentine'}
                  {r.group.lock ? ' · Locked' : ''}
                </small>
              </td>
              <td data-col="Port">{r.bank && r.port ? r.bank.ref + ' / ' + r.port : '—'}</td>
              <td data-col="PEX / spacing">
                {r.pex.size}
                <small>
                  {smallLength(r.spacing, units)} {smallUnit(units)}
                </small>
              </td>
              <td data-col="Floor">{value(r.floor)}</td>
              <td data-col="Supply">{value(r.supply)}</td>
              <td data-col="Return">{value(r.back)}</td>
              <td data-col="Extra">{value(r.extra)}</td>
              <td data-col="Total">
                <strong>{value(r.total)}</strong>
              </td>
              <td data-col="Limit">{value(r.pex.limit)}</td>
              <td data-col="Coil">{assignments.get(r.number) ?? (r.connected ? 'Too long' : '—')}</td>
              <td data-col="Status" className={r.status === 'Connected' ? 'good' : 'attention'}>
                {r.status}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="sheetSum">
        <span>
          {data.connected} of {runs.length} loops connected
        </span>
        <strong>Connected tubing · {pipeLength(data.total, units)}</strong>
      </div>
      <p>
        Totals use unrounded lengths. A dash means no connection or no measurement. Check flagged loops
        before cutting tubing.
      </p>
    </>
  )
}

function MaterialTable({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return (
    <table className="materialTable">
      <thead>
        <tr>
          {headers.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {row.map((value, j) => (
              <td key={headers[j]} data-col={headers[j]}>
                {value}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Materials({ data, routed }: { data: Takeoff; routed: boolean }) {
  const { materials, units, manifolds, reserve, coilLength } = data
  const fmt = (v: number) => pipeLength(v, units)
  const quantity = (v: number) => +unitLength(v, units).toFixed(2)
  const stock = (v: number) => quantity(v) + ' ' + units
  return (
    <>
      <div className="billStats">
        <div>
          <small>{routed ? 'Connected tubing' : 'Preliminary tubing'}</small>
          <strong>{stock(data.total)}</strong>
        </div>
        <div>
          <small>{routed ? 'Stock · ' + reserve + '% reserve' : 'Manifolds'}</small>
          <strong>{routed ? stock(data.required) : manifolds.length}</strong>
        </div>
        {routed && (
          <>
            <div>
              <small>Manifold ends</small>
              <strong>{data.connected * 2}</strong>
            </div>
            <div>
              <small>
                Coils · {coilLength} {units}
              </small>
              <strong>{data.oversized ? 'Review' : data.coilCount}</strong>
            </div>
          </>
        )}
      </div>
      {data.incomplete && (
        <p className="attention">
          Partial estimate. Unconnected runs and groups without routes are excluded.
        </p>
      )}
      {!routed && (
        <p>
          Estimates use the current group settings and available connection lengths. Unassigned groups
          omit travel. Apply routes to calculate cuts and coil quantities.
        </p>
      )}
      {materials.length > 0 && (
        <>
          <h3>Tubing by size</h3>
          <MaterialTable
            headers={
              routed
                ? ['PEX', 'Runs', 'Floor', 'Feeds', 'Extra', 'Total', 'With reserve', 'Coils']
                : ['PEX', 'Total']
            }
            rows={materials.map((m) =>
              routed
                ? [
                    m.size,
                    m.cuts.length,
                    fmt(m.floor),
                    fmt(m.travel),
                    fmt(m.extra),
                    <strong>{stock(m.estimate)}</strong>,
                    stock(m.required),
                    m.oversize.length ? 'Review' : m.reels.length,
                  ]
                : [m.size, stock(m.estimate)],
            )}
          />
        </>
      )}
      {data.mains && (
        <>
          <h3>Boiler supply and return</h3>
          <MaterialTable
            headers={['Manifold', 'Supply', 'Return', 'Total']}
            rows={data.mains.branches.map(({ ref, name, pair }) => [
              ref + ' · ' + name,
              pair ? stock(pair.supplyLength) : 'Unrouted',
              pair ? stock(pair.returnLength) : '—',
              pair ? stock(pair.supplyLength + pair.returnLength) : '—',
            ])}
          />
          <p>
            {smallLength(data.mains.boiler.spacing, units)} {smallUnit(units)} centers ·{' '}
            {smallLength(data.mains.boiler.clearance, units)} {smallUnit(units)} side clearance. Plan
            lengths exclude risers and fittings. Order separately from floor coils.
          </p>
        </>
      )}
      {!!manifolds.length && (
        <>
          <h3>Manifolds &amp; connections</h3>
          <MaterialTable
            headers={[
              'Ref',
              'Manifold',
              'Assigned ports',
              'Free',
              ...(routed ? ['Connected ends'] : []),
            ]}
            rows={manifolds.map((m) => [
              m.ref,
              m.name,
              m.used + ' / ' + m.ports,
              m.ports - m.used,
              ...(routed ? [m.connected * 2] : []),
            ])}
          />
        </>
      )}
      {data.connected > 0 && (
        <>
          <h3>Coil plan</h3>
          <p>
            Each loop uses one continuous piece. Stock includes {reserve}% reserve per loop, rounded up
            to 0.01 {data.stockUnits}. Keep the reserve off the installed loop.
          </p>
          {data.oversized && (
            <p className="attention">
              Longer coils required for loops{' '}
              {materials
                .flatMap((m) => m.oversize)
                .map((c) => c.label + ' (' + stock(c.length) + ')')
                .join(', ')}
              . These loops are missing from the coil table.
            </p>
          )}
          {data.coilCount > 0 && (
            <MaterialTable
              headers={['Coil', 'PEX', 'Allocated', 'Left over', 'Loop allocations (' + units + ')']}
              rows={materials.flatMap((m) =>
                m.reels.map((c) => [
                  c.ref,
                  m.size,
                  stock(c.used),
                  stock(c.remaining),
                  c.cuts.map((cut) => (
                    <span className="coilCut" key={cut.number}>
                      <strong>#{cut.label}</strong> {quantity(cut.length)}
                    </span>
                  )),
                ]),
              )}
            />
          )}
        </>
      )}
      <p>
        Allow two manifold connections per connected loop. Confirm compatible connectors, fasteners,
        controls, insulation and other hardware separately. Check actual lengths before ordering or
        cutting.
      </p>
    </>
  )
}

export function Report({
  plan,
  units,
  schedule,
  routes,
  close,
  drawings: openDrawings,
  openRoutes,
  download,
}: Props) {
  const wallSummary = setbackSummary(plan, units)
  const [tab, setTab] = useState(0)
  const [details, setDetails] = useState(false)
  const [only, setOnly] = useState(false)
  const [zoom, setZoom] = useState(false)
  const stock = plan.installation?.stock
  const savedLength = stock ? stockLength(stock, units) : undefined
  const [lengthText, setLength] = useState(
    savedLength !== undefined ? String(+savedLength.toFixed(6)) : units === 'ft' ? '1000' : '300',
  )
  const [reserveText, setReserve] = useState(String(stock?.reserve ?? 0))
  const coil = Number(lengthText.replace(',', '.')),
    reserve = Number(reserveText.replace(',', '.'))
  const useStock = savedLength !== undefined && coil === +savedLength.toFixed(6)
  const invalid = !(coil > 0 && coil <= 100000 && reserveText.trim() && reserve >= 0 && reserve <= 100)
  const data = useMemo(
    () =>
      takeoff(
        plan,
        schedule,
        routes,
        units,
        invalid ? (units === 'ft' ? 1000 : 300) : useStock ? savedLength : coil,
        invalid ? 0 : reserve,
        !invalid && stock && useStock ? stock.units : units,
      ),
    [plan, schedule, routes, units, invalid, coil, reserve],
  )
  const scroller = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const active = document.activeElement,
      title = document.title
    document.title = plan.name + ' · Radiant Planner'
    back.current?.focus()
    return () => {
      document.title = title
      if (active instanceof HTMLElement) active.focus()
    }
  }, [plan.name])
  const rooms = useMemo(() => allShapes(plan), [plan])
  const ms = plan.manifolds ?? []
  const b = bounds(plan.rooms)
  const draft = !routes
  const canExport = !!schedule.groups.length || !!schedule.mains
  const date = new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date())
  const save = (name: string, csv: string) =>
    download(plan.name + ' - ' + name + '.csv', csv, 'text/csv;charset=utf-8')
  const title = (label: string, tag: string) => (
    <div className="sheetTitle">
      <div>
        <small>Radiant Planner · {date}</small>
        <h2>{plan.name}</h2>
      </div>
      <div className="sheetLabel">
        <strong>{label}</strong>
        <small>{tag}</small>
      </div>
    </div>
  )
  const review = canExport && data.warnings.length > 0
  const tabs = ['Drawing', 'Loop schedule', 'Materials']
  const drawings = [undefined, ...(details ? data.manifolds.filter((m) => m.connected) : [])]
  const section = (id: number) =>
    'reportSection' + (tab === id ? ' active' : '') + (only && tab !== id ? ' skipPrint' : '')
  return createPortal(
    <div
      className="report"
      role="dialog"
      aria-modal="true"
      aria-label="Print & materials"
      onKeyDown={(e) => {
        if (e.key === 'Escape') close()
      }}
    >
      <div className="reportBar screenOnly">
        <button ref={back} onClick={close} aria-label="Back to editor">
          <ArrowLeft />
          <span>Editor</span>
        </button>
        <i />
        <Flame className="reportFlame" />
        <strong>Print &amp; materials</strong>
        <div className="spacer" />
        <select
          aria-label="Print range"
          value={only ? 'one' : 'all'}
          onChange={(e) => setOnly(e.target.value === 'one')}
        >
          <option value="all">All sheets</option>
          <option value="one">Current tab</option>
        </select>
        <button
          className="primary"
          disabled={
            invalid || (only && ((tab === 1 && !data.runs.length) || (tab === 2 && !canExport)))
          }
          onClick={() => window.print()}
        >
          <Printer size={17} />
          Print / PDF
        </button>
      </div>
      <div className="reportTabs screenOnly">
        {tabs.map((t, i) => {
          const Icon = [Map, ClipboardList, Layers][i]
          return (
            <button
              key={t}
              aria-pressed={tab === i}
              onClick={() => {
                setTab(i)
                scroller.current?.scrollTo(0, 0)
              }}
            >
              <Icon size={16} />
              {t}
            </button>
          )
        })}
      </div>
      <div className="reportScroll" ref={scroller}>
        <div className="reportBody">
          <button className="setLink screenOnly" onClick={openDrawings}>
            <Layers size={16} /> Installation drawings <span>Choose sheets for one PDF</span>
          </button>
          {(!schedule.groups.length || draft) && (
            <div className="reportNote screenOnly">
              <span>
                {schedule.groups.length > 0
                  ? 'Choose Routes → Show on plan for numbered loops and a coil plan.'
                  : 'Create heating groups to estimate tubing and generate a loop schedule.'}
              </span>
              {schedule.groups.length > 0 && <button onClick={openRoutes}>Open Routes</button>}
            </div>
          )}
          {tab === 2 && routes && (
            <div className="reportNote screenOnly">
              These estimates are temporary. In Installation mode, set stock under Coils and record
              actual use under Loops.
            </div>
          )}
          {invalid && (
            <p className="reportNote" role="alert">
              In Materials, enter a positive coil length up to 100,000 {units} and a reserve from 0 to
              100%.
            </p>
          )}
          {tab === 0 ? (
            <div className="reportTools screenOnly">
              {routes && data.manifolds.some((m) => m.connected) && (
                <label>
                  <input
                    type="checkbox"
                    checked={details}
                    onChange={(e) => setDetails(e.target.checked)}
                  />
                  Add manifold detail sheets
                </label>
              )}
              <div className="spacer" />
              <ViewerGridButton />
              <button onClick={() => setZoom(!zoom)}>{zoom ? 'Fit drawing' : 'Enlarge drawing'}</button>
            </div>
          ) : (
            <div className="reportTools screenOnly">
              {tab === 2 && routes && (
                <>
                  <label>
                    Coil length ({units})
                    <input
                      inputMode="decimal"
                      value={lengthText}
                      onChange={(e) => setLength(e.target.value)}
                    />
                  </label>
                  <label>
                    Reserve (%)
                    <input
                      inputMode="decimal"
                      value={reserveText}
                      onChange={(e) => setReserve(e.target.value)}
                    />
                  </label>
                </>
              )}
              {tab === 1 && <strong>{data.runs.length} floor runs</strong>}
              <div className="spacer" />
              <button
                disabled={invalid || (tab === 1 ? !data.runs.length : !canExport)}
                onClick={() =>
                  tab === 1
                    ? save('Loop schedule', scheduleCSV(data))
                    : save('Materials', materialCSV(data))
                }
              >
                <Download size={16} />
                CSV
              </button>
            </div>
          )}
          {!invalid && (
            <>
              <div className={section(0)}>
                {drawings.map((detail) => (
                  <article key={detail?.id ?? 'full'} className="reportSheet drawingSheet">
                    {title(
                      detail
                        ? detail.ref + ' · ' + detail.name
                        : routes
                          ? 'Tubing layout'
                          : 'Floor plan',
                      detail
                        ? 'Heating group dimensions'
                        : length(b.w, units) + ' × ' + length(b.h, units),
                    )}
                    <div className={'sheetViewport' + (zoom ? ' zoomDrawing' : '')}>
                      <Drawing
                        rooms={rooms}
                        manifolds={ms}
                        units={units}
                        schedule={schedule}
                        routes={routes}
                        detail={detail ? ms.find((m) => m.id === detail.id) : undefined}
                      />
                    </div>
                    <div className="drawingKey">
                      {data.mains && <span>B · Boiler pair in amber</span>}
                      {routes && (
                        <>
                          <span className="supplyKey">Supply</span>
                          <span className="returnKey">Return</span>
                          <span>
                            {detail ? detail.connected : data.connected} connected ·{' '}
                            {detail ? detail.ports + ' ports' : data.runs.length + ' runs'}
                          </span>
                        </>
                      )}
                      <span>{area(detail ? detail.area : data.stats.assigned, units)} grouped</span>
                      {review && <strong className="attention">Review required</strong>}
                    </div>
                    <p>
                      {wallSummary && <>Wall minimums · {wallSummary}. </>}
                      Use labeled dimensions. Drawing fits the sheet. Verify spacing, bends, connections
                      and limits before installation.
                    </p>
                  </article>
                ))}
              </div>
              <div className={section(1) + (data.runs.length ? '' : ' skipPrint')}>
                <article className="reportSheet">
                  {title('Loop schedule', data.runs.length + ' runs · ' + units)}
                  {data.runs.length ? (
                    <LoopTable data={data} />
                  ) : (
                    <p>No floor runs to schedule. Review your groups and choose Routes.</p>
                  )}
                </article>
              </div>
              <div className={section(2) + (!canExport ? ' skipPrint' : '')}>
                <article className="reportSheet">
                  {title('Materials', routes ? 'Tubing estimate' : 'Preliminary estimate')}
                  {canExport ? (
                    <Materials data={data} routed={!!routes} />
                  ) : (
                    <p>No heating groups to estimate.</p>
                  )}
                </article>
              </div>
              {review && (
                <div className="reportWarnings">
                  <h3>
                    <TriangleAlert size={16} />
                    Review before installation
                  </h3>
                  <ul>
                    {data.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
