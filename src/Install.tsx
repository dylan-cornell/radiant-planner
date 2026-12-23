import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  Gauge,
  Maximize2,
  Minimize2,
  Printer,
  Route as RouteIcon,
  Spool,
  Trash2,
} from 'lucide-react'
import type { Plan, Units } from './model.ts'
import type { Schedule } from './piping.ts'
import type { Route } from './routes.ts'
import { pipeLength } from './piping.ts'
import { unitLength } from './report.ts'
import { extraCoil, fieldCSV, installation, passes, recordRun, validLog } from './installation.ts'
import type { Job, Installation, Run, PressureTest } from './installation.ts'
import { ViewerGridButton } from './Grid.tsx'
import { FieldDrawing, LoopSheets, offsetText } from './FieldDrawing.tsx'
import './install.css'

type Props = {
  plan: Plan
  units: Units
  schedule: Schedule
  routes?: Route[]
  saved: boolean
  close: () => void
  openRoutes: () => void
  save: (next: Plan) => void
  download: (name: string, data: string, type: string) => void
}
type Tools = { job: Job; units: Units; update: (log: Installation) => void }
function today() {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
const decimal = (s: string) => (s.trim() ? Number(s.replace(',', '.')) : NaN)
const qty = (n: number, units: Units) => +unitLength(n, units).toFixed(2) + ' ' + units
const port = (run: Run) =>
  run.bank ? run.bank.ref + ' / ' + (run.port ? 'Port ' + run.port : 'No port') : 'No manifold'
function removeRun({ job, update }: Tools, id: string) {
  if (window.confirm('Remove this installation record and return its tubing to the tracked balance?'))
    update({ ...job.log, done: job.log.done.filter((d) => d.key !== id) })
}

function Completion(props: Tools & { run: Run; stock: () => void }) {
  const { job, units, run, update } = props
  const [used, setUsed] = useState('')
  const [coil, setCoil] = useState(run.coil ?? '')
  const reels = job.coils.filter((c) => c.size === run.pex.size)
  const extra = extraCoil(job)
  const reel = coil === extra.ref ? extra : reels.find((c) => c.ref === coil)
  const amount = used.trim() ? decimal(used) / unitLength(1, units) : (run.total ?? 0)
  const valid = Number.isFinite(amount) && amount > 0
  const short = reel && amount > reel.remaining + 1e-6
  if (run.installed)
    return (
      <div className="doneRecord">
        <CheckCircle2 size={20} />
        <div>
          <strong>Installed · {run.installed.date}</strong>
          <div>
            {run.installed.coil} · {qty(run.installed.used, units)} used
          </div>
        </div>
        <button onClick={() => removeRun(props, run.key)}>Undo</button>
      </div>
    )
  if (run.blocked)
    return (
      <div className="fieldAlert">
        {run.status} · Resolve the route in the editor before marking this loop installed.
      </div>
    )
  if (!run.allocation || !reel)
    return (
      <div className="fieldAlert">
        This run needs a longer coil. <button onClick={props.stock}>Review coils</button>
      </div>
    )
  return (
    <div className="recordBox">
      <div className="recordForm">
        <label>
          Coil
          <select value={coil} onChange={(e) => setCoil(e.target.value)}>
            {reels.map((c) => (
              <option key={c.ref}>{c.ref}</option>
            ))}
            <option value={extra.ref}>New coil · {extra.ref}</option>
          </select>
        </label>
        <label>
          Tubing used ({units})
          <input
            inputMode="decimal"
            value={used}
            onChange={(e) => setUsed(e.target.value)}
            placeholder={String(+unitLength(run.total!, units).toFixed(2))}
          />
        </label>
      </div>
      <div className="fieldHint">
        {qty(reel.remaining, units)} left on {coil}. Leave blank to use the planned length.
      </div>
      {(!valid || short) && (
        <div className="fieldAlert" role="alert">
          {short ? 'Not enough tubing on this coil. Choose another coil.' : 'Enter a positive length.'}
        </div>
      )}
      {valid &&
        !short &&
        amount + reel.pending - (run.coil === coil ? run.allocation : 0) > reel.remaining + 1e-6 && (
          <div className="fieldAlert">
            This leaves too little stock for the remaining allocations. Review coils.
          </div>
        )}
      <button
        className="completeRun"
        disabled={!valid || short}
        onClick={() => update(recordRun(job, run, coil, amount, today()))}
      >
        <Check size={18} />
        Mark installed
      </button>
    </div>
  )
}

function Guide(props: Tools & { run: Run; plan: Plan; stock: () => void }) {
  const { plan, units, job, run } = props
  const lines = useMemo(() => passes(run.loop, job.walls), [run, job])
  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState(1)
  const [focus, setFocus] = useState(false)
  const [zoom, setZoom] = useState(false)
  const active = phase === 1 ? lines[index] : undefined
  function pick(i: number) {
    setPhase(1)
    setIndex(i)
  }
  return (
    <div className="guide">
      <div className="workCard mapCard">
        <div className="fieldMapBar">
          <strong>{run.group.name}</strong>
          <button
            aria-pressed={focus}
            onClick={() => {
              setFocus(!focus)
              setPhase(1)
            }}
          >
            {focus ? 'Full floor' : 'Focus loop'}
          </button>
          <ViewerGridButton />
          <button onClick={() => setZoom(!zoom)} aria-label={zoom ? 'Fit drawing' : 'Enlarge drawing'}>
            {zoom ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          </button>
        </div>
        <div className={'fieldViewport' + (zoom ? ' wide' : '')} key={focus ? 'focus' : 'plan'}>
          <FieldDrawing
            plan={plan}
            job={job}
            run={run}
            view={focus ? 'loop' : 'plan'}
            lines={lines}
            active={active}
            phase={phase}
            pick={pick}
          />
        </div>
        <div className="flowSteps">
          {['Supply', 'Floor', 'Return'].map((label, i) => {
            const n = [run.supply, run.floor, run.back][i]
            return (
              <button
                key={label}
                aria-pressed={phase === i}
                disabled={n === null}
                onClick={() => {
                  setPhase(i)
                  if (i !== 1) setFocus(false)
                }}
              >
                <strong>
                  {i + 1} · {label}
                </strong>
                {n === null ? '—' : pipeLength(n, units)}
              </button>
            )
          })}
        </div>
        {active ? (
          <div className="passReadout">
            <div className="stepControls">
              <button aria-label="Previous pass" disabled={!index} onClick={() => pick(index - 1)}>
                <ChevronLeft />
              </button>
              <select aria-label="Straight pass" value={index} onChange={(e) => pick(+e.target.value)}>
                {lines.map((p, i) => (
                  <option key={i} value={i}>
                    Pass {p.number} of {lines.length}
                  </option>
                ))}
              </select>
              <button
                aria-label="Next pass"
                disabled={index === lines.length - 1}
                onClick={() => pick(index + 1)}
              >
                <ChevronRight />
              </button>
            </div>
            <div className="passValues" aria-live="polite">
              <div>
                From left<strong>{offsetText(active.left, units)}</strong>
              </div>
              <div>
                From top<strong>{offsetText(active.top, units)}</strong>
              </div>
              <div>
                Straight length<strong>{offsetText(active.length, units)}</strong>
              </div>
            </div>
            <p>
              Tap a straight pass. Measure to the orange midpoint from the first slab edge to its left
              and above. Straight lengths exclude bends.
            </p>
          </div>
        ) : (
          <p className="phaseHint">
            {phase === 0
              ? 'Follow the orange supply from ' + port(run) + ' to the orange floor start.'
              : phase === 2
                ? 'Follow the dashed blue return from the end of the floor loop to ' + port(run) + '.'
                : 'No straight sections to measure.'}
          </p>
        )}
      </div>
      <div className="jobSide">
        <section className="workCard">
          <div className="workTitle">
            <strong>{port(run)}</strong>
            <span>{run.pattern === 'spiral' ? 'Spiral' : 'Serpentine'}</span>
          </div>
          <h2>{run.total !== null ? qty(run.total, units) : 'Incomplete run'}</h2>
          <div className="fieldHint">
            {run.bank?.name} · {run.pex.size} PEX · {offsetText(run.spacing, units)} spacing
          </div>
          <div className="fieldHint">
            Includes {qty(run.extra, units)} extra at both ends combined. Limit{' '}
            {pipeLength(run.pex.limit, units)}.
          </div>
          {run.issues.length > 0 && <div className="fieldAlert">{run.issues.join(' ')}</div>}
          <Completion {...props} key={run.installed ? 'done' : 'new'} />
        </section>
        <section className="workCard sequence">
          <strong>Installation order</strong>
          <p>1. Label both ends with the loop and port numbers. Verify the coil and end allowances.</p>
          <p>
            2. Follow the supply and floor arrows in pass order. Check spacing, bends, clearances and
            marked dimensions on site.
          </p>
          <p>
            3. Return to the paired port. Record tubing used, then log the pressure test when performed.
          </p>
        </section>
      </div>
    </div>
  )
}

function StockPanel(props: Tools & { jump: (n: number) => void }) {
  const { job, units, update, jump } = props
  const { stock, done } = job.log
  const [length, setLength] = useState(String(stock.length))
  const [reserve, setReserve] = useState(String(stock.reserve))
  const next = { ...stock, length: decimal(length), reserve: decimal(reserve) }
  const valid = validLog({ ...job.log, stock: next })
  return (
    <div className="fieldNarrow">
      <section className="workCard">
        <div className="workTitle">
          <strong>Coil settings</strong>
          <span>{job.coils.length} coils</span>
        </div>
        <div className="recordForm">
          <label>
            Length ({stock.units})
            <input
              disabled={!!done.length}
              inputMode="decimal"
              value={length}
              onChange={(e) => setLength(e.target.value)}
            />
          </label>
          <label>
            Reserve (%)
            <input
              disabled={!!done.length}
              inputMode="decimal"
              value={reserve}
              onChange={(e) => setReserve(e.target.value)}
            />
          </label>
          <button
            className="applyStock"
            disabled={!!done.length || !valid}
            onClick={() => update({ ...job.log, stock: next })}
          >
            Apply
          </button>
        </div>
        {!valid && (
          <p className="fieldAlert">
            Use a positive coil length up to 100,000 and a reserve from 0 to 100%.
          </p>
        )}
        <p>
          {done.length
            ? 'Settings are fixed while installation records exist. '
            : 'Set stock before marking a loop installed. '}
          Remaining stock subtracts recorded usage. Planned allocations include reserve. Choose New coil
          on a loop to start an extra coil of the same length.
        </p>
        {job.report.oversized && (
          <div className="fieldAlert">
            Longer coils required for loops{' '}
            {job.report.materials.flatMap((m) => m.oversize.map((c) => c.label)).join(', ')}.
          </div>
        )}
      </section>
      {job.coils.map((c) => (
        <section key={c.ref + c.size} className="workCard">
          <div className="workTitle">
            <strong>
              {c.ref} · {c.size} PEX
            </strong>
            <b>{qty(c.remaining, units)} left</b>
          </div>
          <progress value={c.used} max={job.capacity} aria-label={c.ref + ' used'} />
          <div className="fieldHint">
            {qty(c.used, units)} used · {qty(c.pending, units)} allocated to uninstalled loops
          </div>
          {c.pending > c.remaining + 1e-6 && (
            <div className="fieldAlert">
              Short by {qty(c.pending - c.remaining, units)}. Check actual stock before the next run.
            </div>
          )}
          <div className="coilLinks">
            {c.assigned.map((r) => (
              <button key={r.key} onClick={() => jump(r.number)}>
                {r.installed && <Check size={14} />}Loop {r.port || r.label} ·{' '}
                {qty(r.installed?.used ?? r.allocation!, units)}
              </button>
            ))}
          </div>
        </section>
      ))}
      {job.stale.length > 0 && (
        <section className="workCard">
          <strong>Previous layouts</strong>
          <p>
            These records still count against stock. Remove a record only if the tubing is available
            again.
          </p>
          {job.stale.map((d) => (
            <div className="storedRow" key={d.key}>
              <span>
                {d.date} · {d.bank} / {d.port} · {d.group} · {d.coil} · {qty(d.used, units)}
              </span>
              <button
                aria-label={'Remove previous loop ' + d.number}
                onClick={() => removeRun(props, d.key)}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}

function Tests({ job, units, update }: Tools) {
  const [scope, setScope] = useState('')
  const [notice, setNotice] = useState('')
  const target = job.scopes.find((s) => s.id === scope)!
  function submit(form: HTMLFormElement) {
    const data = new FormData(form)
    const value = (k: string) => String(data.get(k) ?? '').trim()
    const test: PressureTest = {
      scope,
      label: target.label,
      key: target.key,
      date: value('date'),
      unit: value('unit') as PressureTest['unit'],
      start: decimal(value('start')),
      end: decimal(value('end')),
      minutes: decimal(value('minutes')),
      operator: value('operator'),
      result: value('result') as PressureTest['result'],
      notes: value('notes'),
    }
    const log = { ...job.log, tests: [test, ...job.log.tests] }
    if (!target.count || !validLog(log))
      return setNotice('Check the date, pressures and positive duration.')
    update(log)
    form.reset()
    setScope('')
    setNotice('Pressure test recorded.')
  }
  return (
    <div className="fieldNarrow">
      <form
        className="workCard"
        onSubmit={(e) => {
          e.preventDefault()
          submit(e.currentTarget)
        }}
      >
        <div className="workTitle">
          <strong>Record pressure test</strong>
          <span>{target.count} connected loops</span>
        </div>
        <p>
          Record observed readings and the tester’s assessment. Follow the manufacturer’s procedure and
          local requirements.
        </p>
        <div className="testFields">
          <label>
            Scope
            <select value={scope} onChange={(e) => setScope(e.target.value)}>
              {job.scopes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Date
            <input required name="date" type="date" defaultValue={today()} />
          </label>
          <label>
            Pressure unit
            <select name="unit" defaultValue={units === 'ft' ? 'psi' : 'bar'}>
              <option>psi</option>
              <option>bar</option>
              <option>kPa</option>
            </select>
          </label>
          <label>
            Duration (min)
            <input required inputMode="decimal" name="minutes" />
          </label>
          <label>
            Start pressure
            <input required inputMode="decimal" name="start" />
          </label>
          <label>
            End pressure
            <input required inputMode="decimal" name="end" />
          </label>
          <label>
            Tested by
            <input name="operator" maxLength={100} />
          </label>
          <label>
            Result
            <select name="result">
              <option>Recorded</option>
              <option>Pass</option>
              <option>Fail</option>
            </select>
          </label>
        </div>
        <label>
          Notes
          <textarea name="notes" maxLength={1500} rows={2} />
        </label>
        <button className="completeRun" disabled={!target.count}>
          Save test
        </button>
        {notice && <p role="status">{notice}</p>}
      </form>
      <strong>Test history · {job.tests.length}</strong>
      {job.tests.map((t, i) => (
        <section key={i} className="workCard">
          <div className="workTitle">
            <strong>
              {t.label} · {t.result}
            </strong>
            <button
              aria-label={'Delete test ' + (i + 1)}
              onClick={() => {
                if (window.confirm('Delete this pressure test record?')) {
                  update({ ...job.log, tests: job.log.tests.filter((_, j) => i !== j) })
                  setNotice('')
                }
              }}
            >
              <Trash2 size={16} />
            </button>
          </div>
          <h2>
            {t.start} → {t.end} {t.unit}
          </h2>
          <div className="fieldHint">
            {t.date} · {t.minutes} min · {t.operator || 'No operator recorded'}
          </div>
          {t.previous && <div className="fieldAlert">Previous layout · Connections have changed.</div>}
          {t.notes && <p>{t.notes}</p>}
        </section>
      ))}
    </div>
  )
}

function FieldLog({ job, units, plan }: { job: Job; units: Units; plan: Plan }) {
  return (
    <article className="reportSheet fieldLog">
      <div className="sheetTitle">
        <div>
          <small>Radiant Planner · {today()}</small>
          <h2>{plan.name}</h2>
        </div>
        <div className="sheetLabel">
          <strong>Installation log</strong>
          <small>
            {job.completed} of {job.runs.length} installed
          </small>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            {['Loop', 'Group', 'Port', 'PEX', 'Planned', 'Coil', 'Used', 'Installed', 'Route'].map(
              (h) => (
                <th key={h}>{h}</th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {job.runs.map((r) => (
            <tr key={r.number}>
              <td>{r.port || r.label}</td>
              <td>{r.group.name}</td>
              <td>{port(r)}</td>
              <td>{r.pex.size}</td>
              <td>{r.total ? qty(r.total, units) : '—'}</td>
              <td>{r.coil ?? '—'}</td>
              <td>{r.installed ? qty(r.installed.used, units) : '________'}</td>
              <td>{r.installed?.date ?? '___________'}</td>
              <td>{r.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {job.stale.map((d) => (
        <p key={d.key}>
          Previous layout · {d.date} · Loop {d.number} · {d.bank} / {d.port} · {d.coil} ·{' '}
          {qty(d.used, units)} used
        </p>
      ))}
      <h3>Coil balances</h3>
      {job.coils.map((c) => (
        <p key={c.ref + c.size}>
          {c.ref} · {c.size} PEX · {qty(c.used, units)} used · {qty(c.remaining, units)} remaining ·{' '}
          {qty(c.pending, units)} allocated to pending runs
        </p>
      ))}
      <h3>Pressure tests</h3>
      {job.tests.map((t, i) => (
        <p key={i}>
          {t.date} · {t.label}
          {t.previous ? ' · Previous layout' : ''} · {t.start} → {t.end} {t.unit} · {t.minutes} min ·{' '}
          {t.operator} · {t.result} · {t.notes}
        </p>
      ))}
      <p>
        Date __________ Scope ______________ Start ______ End ______ Unit ______ Minutes ______ Tested
        by ______________ Result __________
      </p>
    </article>
  )
}

export function Install({
  plan,
  schedule,
  routes,
  units,
  saved,
  close,
  openRoutes,
  save,
  download,
}: Props) {
  const job = useMemo(
    () => installation(plan, schedule, routes, units),
    [plan, schedule, routes, units],
  )
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      job.runs.findIndex((r) => !r.installed && !r.blocked),
    ),
  )
  const [tab, setTab] = useState(0)
  const [range, setRange] = useState('loop')
  const back = useRef<HTMLButtonElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const run = job.runs[index]
  const tools = { job, units, update: (installation: Installation) => save({ ...plan, installation }) }
  useEffect(() => {
    const title = document.title
    document.title = plan.name + ' · Installation'
    back.current?.focus()
    return () => {
      document.title = title
    }
  }, [plan.name])
  function change(n: number) {
    setTab(n)
    setRange(n === 0 ? 'loop' : 'log')
    scroll.current?.scrollTo(0, 0)
  }
  function jump(number: number) {
    setIndex(number - 1)
    change(0)
  }
  const pending = [...job.runs.slice(index + 1), ...job.runs.slice(0, index)].find(
    (r) => !r.installed && !r.blocked,
  )
  return createPortal(
    <div
      className="report install"
      role="dialog"
      aria-modal="true"
      aria-label="Installation mode"
      onKeyDown={(e) => {
        if (e.key === 'Escape') close()
      }}
    >
      <div className="reportBar screenOnly">
        <button aria-label="Back to editor" ref={back} onClick={close}>
          <ArrowLeft />
          <span>Editor</span>
        </button>
        <i />
        <ClipboardCheck className="reportFlame" />
        <strong>Installation mode</strong>
        <div className="spacer" />
        <select aria-label="Print range" value={range} onChange={(e) => setRange(e.target.value)}>
          <option value="loop">Loop sheet</option>
          <option value="all">All loops</option>
          <option value="log">Field log</option>
        </select>
        <button disabled={!run && range !== 'log'} className="primary" onClick={() => window.print()}>
          <Printer size={16} />
          Print / PDF
        </button>
      </div>
      <div className="reportTabs screenOnly">
        {['Loops', 'Coils', 'Pressure tests'].map((label, i) => {
          const Icon = [RouteIcon, Spool, Gauge][i]
          return (
            <button key={label} aria-pressed={tab === i} onClick={() => change(i)}>
              <Icon size={16} />
              {label}
            </button>
          )
        })}
      </div>
      <div className="reportScroll screenOnly" ref={scroll}>
        <div className="reportBody">
          <div className="jobHeader">
            <div>
              <strong>{plan.name}</strong>
              <span>
                {job.completed} of {job.runs.length} installed
              </span>
            </div>
            <button
              onClick={() =>
                download(plan.name + ' - Field log.csv', fieldCSV(job, units), 'text/csv;charset=utf-8')
              }
            >
              <Download size={15} />
              Log CSV
            </button>
          </div>
          <progress
            aria-label="Installation progress"
            max={job.runs.length || 1}
            value={job.completed}
          />
          {!saved && (
            <div className="fieldAlert">
              Browser storage unavailable. Export the project file to keep your records.
            </div>
          )}
          {job.stale.length > 0 && (
            <div className="fieldAlert">
              {job.stale.length} installation records belong to previous layouts.{' '}
              <button onClick={() => change(1)}>Review stock</button>
            </div>
          )}
          {job.report.warnings.length > 0 && (
            <details className="fieldAlert">
              <summary>Review layout · {job.report.warnings.length} warnings</summary>
              {job.report.warnings.map((w, i) => (
                <p key={i}>{w}</p>
              ))}
            </details>
          )}
          {tab === 0 ? (
            run ? (
              <>
                <div className="loopPicker">
                  <button aria-label="Previous loop" disabled={!index} onClick={() => jump(index)}>
                    <ChevronLeft />
                  </button>
                  <select
                    aria-label="Installation loop"
                    value={run.number}
                    onChange={(e) => jump(+e.target.value)}
                  >
                    {job.runs.map((r) => (
                      <option key={r.number} value={r.number}>
                        {r.installed ? '✓ ' : r.blocked ? '! ' : ''}Loop {r.port || r.label} · {port(r)}
                      </option>
                    ))}
                  </select>
                  <button
                    aria-label="Next loop"
                    disabled={index === job.runs.length - 1}
                    onClick={() => jump(index + 2)}
                  >
                    <ChevronRight />
                  </button>
                  {pending && (
                    <button className="nextPending" onClick={() => jump(pending.number)}>
                      Next pending →
                    </button>
                  )}
                </div>
                <Guide key={run.key} {...tools} run={run} plan={plan} stock={() => change(1)} />
              </>
            ) : (
              <div className="workCard">
                <strong>No floor runs to install</strong>
                <p>Apply routes to start the installation guide.</p>
                {!!schedule.groups.length && (
                  <button className="applyStock" onClick={openRoutes}>
                    Open Routes
                  </button>
                )}
              </div>
            )
          ) : tab === 1 ? (
            <StockPanel {...tools} jump={jump} />
          ) : (
            <Tests {...tools} />
          )}
        </div>
      </div>
      <div className="fieldPrint">
        {range === 'log' ? (
          <FieldLog plan={plan} job={job} units={units} />
        ) : (
          job.runs
            .filter((r) => range === 'all' || r === run)
            .map((r) => <LoopSheets key={r.number} run={r} units={units} plan={plan} job={job} />)
        )}
      </div>
    </div>,
    document.body,
  )
}
