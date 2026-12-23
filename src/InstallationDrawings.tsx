import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  Printer,
  TriangleAlert,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { ViewerGrid, ViewerGridButton } from './Grid.tsx'
import { ManifoldMark } from './ManifoldBody.tsx'
import { manifoldBounds } from './ports.ts'
import { SheetDrawing } from './Canvas.tsx'
import { FieldDrawing, direction, offsetText } from './FieldDrawing.tsx'
import { drawingSet, selectedSheets, type DrawingSet, type PortPair, type Sheet } from './drawingSet.ts'
import { loopInk, vertices } from './geometry.ts'
import type { Run } from './installation.ts'
import { allShapes, type Point, type Plan, type Units } from './model.ts'
import { pipeLength, type Schedule } from './piping.ts'
import { smallLength, smallUnit } from './report.ts'
import type { Route } from './routes.ts'
import { setbackSummary } from './setbacks.ts'
import './drawingSet.css'

type Layout = { plan: Plan; schedule: Schedule; routes?: Route[]; units: Units }
type PageProps = Layout & {
  sheet: Sheet
  data: DrawingSet
  revision: string
  date: string
  index: number
  total: number
  pass?: number
  pick?: (pass: number) => void
}
function badge(r: Run) {
  return (
    <span className="dsBadge" style={{ background: loopInk(r.number) }}>
      {r.port || r.label}
    </span>
  )
}
const len = (v: number | null, u: Units) => (v === null ? '—' : pipeLength(v, u))
const port = (r: Run) =>
  r.bank ? r.bank.ref + ' / ' + (r.port ? 'Port ' + r.port : 'No port') : 'Unassigned'
function TubeTable({ runs, data }: { runs: Run[]; data: DrawingSet }) {
  const u = data.units
  return (
    <table>
      <thead>
        <tr>
          {[
            'Loop',
            'Group',
            'Connection',
            'PEX · spacing',
            'Supply',
            'Floor',
            'Return',
            'Extra',
            'Total',
            'Flow',
            'Status',
          ].map((k) => (
            <th key={k}>{k}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {runs.map((r) => (
          <tr key={r.number}>
            <td>{badge(r)}</td>
            <td>{r.group.name}</td>
            <td>{port(r)}</td>
            <td>
              {r.pex.size} · {offsetText(r.spacing, u)}
            </td>
            {[r.supply, r.floor, r.back, r.extra, r.total].map((n, j) => (
              <td key={j}>{len(n, u)}</td>
            ))}
            <td>{data.targets.get(r.number) ?? '—'}</td>
            <td className={r.status === 'Connected' ? '' : 'dsAlert'}>{r.status}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
function Headers({ pairs }: { pairs: PortPair[] }) {
  const red = '#b93e16',
    blue = '#1e5aaf'
  const cols = Math.max(pairs.length, 5)
  return (
    <svg
      className="dsHeaders"
      viewBox="0 0 1100 210"
      role="img"
      aria-label="Supply and return port pairs"
    >
      {[red, blue].map((color, i) => {
        const y = i ? 178 : 32
        return (
          <g key={color} fill={color}>
            <text x="7" y={y + 5} fontSize={16} fontWeight={700}>
              {i ? 'RETURN' : 'SUPPLY'}
            </text>
            <line
              x1="104"
              x2="1082"
              y1={y}
              y2={y}
              stroke={color}
              strokeWidth="9"
              strokeLinecap="round"
              strokeDasharray={i ? '15 6' : undefined}
            />
            <path
              d="M-10 -10 L11 0 L-10 10Z"
              transform={'translate(138 ' + y + ') rotate(' + (i ? 180 : 0) + ')'}
              stroke="white"
              strokeWidth="1.5"
            />
          </g>
        )
      })}
      {pairs.map(({ port, run, reserved }, i) => {
        const x = 166 + ((i + (cols - pairs.length + 1) / 2) * 900) / cols
        const good = run?.connected
        const ink = run ? loopInk(run.number) : '#506276'
        return (
          <g key={port} data-port={port} textAnchor="middle" transform={'translate(' + x + ' 0)'}>
            {good && (
              <>
                <path d="M0 42V84" stroke={red} strokeWidth="4" />
                <path d="M0 126V168" stroke={blue} strokeWidth="4" strokeDasharray="6 3" />
                <path d="M-7 59H7L0 71Z" fill={red} />
                <path d="M-7 138H7L0 150Z" fill={blue} />
              </>
            )}
            {[32, 178].map((y, j) => (
              <g key={y}>
                <circle cy={y} r="15" stroke={j ? blue : red} strokeWidth="3" fill="white" />
                <text y={y + 5} fontWeight="700" fontSize="15" fill="#203143">
                  {port}
                </text>
              </g>
            ))}
            {run ? (
              <>
                <rect x="-30" y="84" width="60" height="42" rx="8" fill={ink} />
                <text y="112" fill="white" fontSize="21" fontWeight="700">
                  L{run.port || run.label}
                </text>
                {!good && (
                  <text y="147" fill={red} fontSize="13" fontWeight="700">
                    CHECK
                  </text>
                )}
              </>
            ) : (
              <text y="110" fill={ink} fontSize="15">
                {reserved === undefined ? 'Spare' : 'Reserved'}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}
function PortDiagram({
  sheet,
  data,
}: {
  sheet: Extract<Sheet, { kind: 'Manifolds' }>
  data: DrawingSet
}) {
  const { bank, pairs } = sheet
  return (
    <>
      <div className="dsSub">
        <strong>
          {bank.ref} · Ports {pairs[0].port}–{pairs.at(-1)!.port}
        </strong>
        <span>
          {bank.connected} connected · {bank.ports} port pairs
        </span>
        <span>Schematic · Confirm header orientation on site</span>
      </div>
      <Headers pairs={pairs} />
      <table>
        <thead>
          <tr>
            {[
              'Port pair',
              'Loop',
              'Heating group',
              'PEX',
              'Spacing',
              'Total tubing',
              'Target flow',
              'Status',
            ].map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pairs.map(({ port, run: r, reserved }) => (
            <tr key={port}>
              <td>
                {bank.ref} / {port}
              </td>
              <td>{r ? badge(r) : '—'}</td>
              <td>{r?.group.name ?? reserved ?? '—'}</td>
              <td>{r?.pex.size ?? '—'}</td>
              <td>{r ? offsetText(r.spacing, data.units) : '—'}</td>
              <td>{r ? len(r.total, data.units) : '—'}</td>
              <td>{r ? (data.targets.get(r.number) ?? '—') : '—'}</td>
              <td
                className={
                  r
                    ? r.status !== 'Connected'
                      ? 'dsAlert'
                      : ''
                    : reserved !== undefined
                      ? 'dsAlert'
                      : ''
                }
              >
                {r?.status ?? (reserved !== undefined ? 'Reserved' : 'Spare')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="dsNote">Match the same port number on both headers. {data.flowNote}</div>
    </>
  )
}
function FeedPage({
  plan,
  sheet,
  data,
}: {
  plan: Plan
  sheet: Extract<Sheet, { kind: 'Feeds' }>
  data: DrawingSet
}) {
  const { points, bank } = sheet
  const { units: u, datum: o } = data
  const runs = [...new Set(points.map((p) => p.run))]
  const body = manifoldBounds(bank)
  const left = Math.min(o.x, body.x),
    top = Math.min(o.y, body.y)
  const width = Math.max(o.x + o.w, body.x + body.w) - left,
    height = Math.max(o.y + o.h, body.y + body.h) - top
  const scale = Math.min(630 / width, 410 / height)
  const x = (v: number) => 107 + (v - left) * scale + (630 - width * scale) / 2
  const y = (v: number) => 78 + (v - top) * scale + (410 - height * scale) / 2
  const project = (ps: Point[]) => ps.map((p) => x(p.x) + ',' + y(p.y)).join(' ')
  const dx = offsetText(bank.x - o.x, u),
    dy = offsetText(bank.y - o.y, u)
  const unit = smallUnit(u)
  return (
    <>
      <div className="dsSub">
        <strong>{bank.ref} · Manifold center</strong>
        <span>
          X = {dx} · Y = {dy}
        </span>
        <span>Absolute coordinates · {unit === 'in' ? 'inches' : 'millimeters'}</span>
      </div>
      <div className="dsLoop">
        <div>
          <svg
            className="dsFeedMap"
            viewBox="0 0 780 535"
            role="img"
            aria-label={bank.ref + ' feed positions from the slab datum'}
          >
            {plan.rooms.map((r) => (
              <polygon
                key={r.id}
                points={project(vertices(r))}
                stroke="#8e9eaf"
                strokeWidth={2}
                fill="#fff"
              />
            ))}
            <ViewerGrid view={{ x: x(0), y: y(0), s: scale }} />
            {data.job.walls.map((w, i) => (
              <polygon key={i} points={project(w)} stroke="#1e3042" strokeWidth={3} fill="none" />
            ))}
            {plan.zones
              ?.filter((r) => r.kind === 'keepout')
              .map((r) => (
                <polygon key={r.id} points={project(vertices(r))} fill="#f9dcd7" stroke="#bd6460" />
              ))}
            {runs.map((r) => (
              <path
                key={r.number}
                d={r.loop.d}
                transform={'translate(' + x(0) + ' ' + y(0) + ') scale(' + scale + ')'}
                fill="none"
                stroke={loopInk(r.number)}
                strokeWidth={1.8 / scale}
                opacity=".42"
              />
            ))}
            {runs.map((r) =>
              r.loop.leads.map((ps, i) => (
                <polyline
                  key={r.number + '-' + i}
                  points={project(ps)}
                  stroke={i ? '#175ac3' : '#dc410c'}
                  strokeWidth="3"
                  strokeDasharray={i ? '6 3' : undefined}
                  fill="none"
                />
              )),
            )}
            {points.map((p, i) => (
              <circle
                key={i}
                cx={x(p.point.x)}
                cy={y(p.point.y)}
                r={p.end ? 4.5 : 2.7}
                fill={p.path === 'Supply' ? '#dc410c' : '#175ac3'}
                stroke="white"
                strokeWidth=".8"
              />
            ))}
            <g fill="none" stroke="#324862" strokeWidth="1.6">
              <path
                d={`M${x(o.x)} 32 V${y(o.y)}H47 M${x(bank.x)} 32V${y(bank.y)}H47`}
                strokeDasharray="5 4"
              />
              <path d={`M${x(o.x)} 43H${x(bank.x)} M56 ${y(o.y)}V${y(bank.y)}`} />
              {[x(o.x), x(bank.x)].map((v, i) => (
                <path key={i} d={`M${v - 6} 49 l12 -12`} />
              ))}
              {[y(o.y), y(bank.y)].map((v, i) => (
                <path key={i} d={`M50 ${v + 6} l12 -12`} />
              ))}
            </g>
            <g fontSize="17" fontWeight="650" textAnchor="middle" fill="#233b52">
              <text x={(x(o.x) + x(bank.x)) / 2} y={25}>
                X · {dx}
              </text>
              <text transform={`translate(33 ${Math.max(110, (y(o.y) + y(bank.y)) / 2)}) rotate(-90)`}>
                Y · {dy}
              </text>
              <g transform={`translate(${x(bank.x)} ${y(bank.y)})`}>
                <ManifoldMark m={bank} scale={scale} caption={bank.ref} />
              </g>
            </g>
          </svg>
          <div className="dsKey">
            <span className="supplyKey">Supply</span>
            <span className="returnKey">Return</span>
            <strong>Datum · X right / Y down</strong>
          </div>
          <div className="dsNote">
            Measure X from the leftmost slab edge and Y from the topmost slab edge of the entire plan.
            Use the same reference lines for every point, including across rooms.
          </div>
          <div className="dsNote">
            Start at point 0 when listed, otherwise at the center of {bank.ref}. Follow the points to
            the floor connection (●). R starts a tangent arc to the next point. The return list runs
            against water flow. Verify spacing and bends on site.
          </div>
        </div>
        <div>
          <table className="dsPasses">
            <thead>
              <tr>
                {['Port', 'Loop', 'Path', 'Point', 'X (' + unit + ')', 'Y (' + unit + ')'].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {points.map(({ run, path, point, step, end, radius }, i) => (
                <tr key={i} className={i && points[i - 1].run !== run ? 'dsPortBreak' : ''}>
                  <td>{run.port}</td>
                  <td style={{ color: loopInk(run.number) }}>L{run.port || run.label}</td>
                  <td style={{ color: path === 'Supply' ? '#af390b' : '#175ac3' }}>{path}</td>
                  <td>
                    {step}
                    {radius ? ' R' + smallLength(radius, u) : ''}
                    {end ? ' ●' : ''}
                  </td>
                  <td>{smallLength(point.x - o.x, u)}</td>
                  <td>{smallLength(point.y - o.y, u)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
function LoopPage({
  plan,
  sheet,
  data,
  pass,
  pick,
}: {
  plan: Plan
  sheet: Extract<Sheet, { kind: 'Loops' }>
  data: DrawingSet
  pass?: number
  pick?: PageProps['pick']
}) {
  const { run, lines } = sheet
  const { job, units: u } = data
  const active = lines.find((l) => l.number === pass) ?? lines[0]
  const ink = loopInk(run.number)
  return (
    <>
      <div className="dsSub">
        <strong>{port(run)}</strong>
        <span>
          {run.pex.size} PEX · {offsetText(run.spacing, u)} centers
        </span>
        <span>{len(run.total, u)} total</span>
        <span>{data.targets.get(run.number) ?? 'Flow —'}</span>
        <span className={run.status === 'Connected' ? '' : 'dsAlert'}>{run.status}</span>
      </div>
      <div className="dsLoop">
        <div>
          <FieldDrawing
            plan={plan}
            job={job}
            run={run}
            lines={lines}
            view="numbered"
            ink={ink}
            pick={pick}
          />
          <div className="dsLocator">
            <FieldDrawing
              plan={plan}
              job={job}
              run={run}
              lines={[]}
              active={active}
              view="plan"
              ink={ink}
              locator
            />
            <div>
              {active && (
                <>
                  <strong>Pass {active.number} · Centerline</strong>
                  <div>
                    From left <b>{offsetText(active.left, u)}</b>
                  </div>
                  <div>
                    From top <b>{offsetText(active.top, u)}</b>
                  </div>
                </>
              )}
              <div className="dsKey">
                <span className="supplyKey">Supply {len(run.supply, u)}</span>
                <span className="returnKey">Return {len(run.back, u)}</span>
              </div>
              <div>
                Floor {len(run.floor, u)} · Extra {len(run.extra, u)}
              </div>
            </div>
          </div>
        </div>
        <div>
          <table className="dsPasses">
            <thead>
              <tr>
                <th>Pass</th>
                <th>Flow</th>
                <th>Straight</th>
                <th>From left</th>
                <th>From top</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((p) => (
                <tr
                  key={p.number}
                  className={p === active ? 'dsCurrent' : ''}
                  onClick={() => pick?.(p.number - 1)}
                >
                  <td>
                    <button aria-label={'Locate pass ' + p.number} aria-pressed={active === p}>
                      {p.number}
                    </button>
                  </td>
                  <td>{direction(p)}</td>
                  {[p.length, p.left, p.top].map((v, i) => (
                    <td key={i}>{v === null ? '—' : smallLength(v, u)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="dsNote">
            Dimensions in <strong>{u === 'ft' ? 'inches' : 'millimeters'}</strong>. Measure to each
            straight pass midpoint from the first slab edges to its left and above. Ignore interior
            walls. Straight lengths exclude bends.
          </div>
        </div>
      </div>
    </>
  )
}
function Page(props: PageProps) {
  const { plan, schedule, routes, units, sheet, data, revision, date, index, total } = props
  const { job, warnings } = data
  const wall = setbackSummary(plan, units)
  const alert = warnings.length > 0
  const title = sheet.kind === 'Manifolds' ? sheet.bank.ref + ' · ' + sheet.title : sheet.title
  return (
    <article className={'dsPage ds' + sheet.kind} data-sheet={sheet.id}>
      <div className="dsTitle">
        <strong style={{ background: sheet.kind === 'Loops' ? loopInk(sheet.run.number) : undefined }}>
          {sheet.id}
        </strong>
        <div>
          <small>{plan.name}</small>
          <h2>{title}</h2>
        </div>
        <div>
          <small>Radiant Planner · Installation drawings</small>
          <span>
            {revision && 'Rev ' + revision + ' · '}
            {date}
          </span>
        </div>
      </div>
      <div className="dsContent">
        {sheet.kind === 'Layout' && (
          <>
            <SheetDrawing
              rooms={allShapes(plan)}
              manifolds={plan.manifolds ?? []}
              schedule={schedule}
              routes={routes}
              units={units}
            />
            <div className="dsKey">
              <strong>
                {job.report.connected} / {job.runs.length} connected
              </strong>
              <span className="supplyKey">Supply</span>
              <span className="returnKey">Return</span>
              {job.report.mains && <span>B · Boiler</span>}
              <span>Numbers identify loops</span>
              <span>{len(job.report.total, units)} connected tubing</span>
            </div>
            <div className="dsNote">
              {wall && 'Wall minimums · ' + wall + '. '}See the loop sheets for centerline offsets and
              feed sheets for manifold locations.
            </div>
          </>
        )}
        {sheet.kind === 'Schedule' && (
          <>
            <div className="dsSub">
              <strong>
                {sheet.runs.length} {sheet.runs.length === 1 ? 'loop' : 'loops'}
              </strong>
              <span>Project total · {len(job.report.total, units)} connected</span>
              <span>Extra includes both ends</span>
            </div>
            <TubeTable runs={sheet.runs} data={data} />
            <div className="dsNote">
              Totals use unrounded lengths. A dash indicates missing data. {data.flowNote}
            </div>
          </>
        )}
        {sheet.kind === 'Manifolds' && <PortDiagram data={data} sheet={sheet} />}
        {sheet.kind === 'Feeds' && <FeedPage sheet={sheet} data={data} plan={plan} />}
        {sheet.kind === 'Loops' && (
          <LoopPage plan={plan} sheet={sheet} data={data} pass={props.pass} pick={props.pick} />
        )}
        {sheet.kind === 'Review' && (
          <>
            <div className="dsSub">
              <strong className="dsAlert">
                Check these items before cutting tubing or connecting ports.
              </strong>
            </div>
            <ul>
              {sheet.messages.map((msg, i) => (
                <li key={i}>{msg}</li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className="dsFoot">
        {alert && <strong className="dsAlert">REVIEW REQUIRED · R1</strong>}
        <span>Use labeled dimensions. Verify routing, bends and clearances on site. Do not scale.</span>
        <strong>
          {sheet.id} · {index > 0 ? index + ' / ' + total : 'Excluded'}
        </strong>
      </div>
    </article>
  )
}

export function InstallationDrawings(props: Layout & { close: () => void; openRoutes: () => void }) {
  const { plan, schedule, routes, units, close, openRoutes } = props
  const data = useMemo(() => drawingSet(plan, schedule, routes, units), [plan, schedule, routes, units])
  const [current, show] = useState(0)
  const [excluded, setExcluded] = useState(new Set<string>())
  const [revision, revise] = useState('')
  const [zoom, enlarge] = useState(false)
  const [list, toggle] = useState(false)
  const [printing, print] = useState(false)
  const [passes, locate] = useState<Record<string, number>>({})
  const scroll = useRef<HTMLDivElement>(null)
  const { sheets, warnings } = data
  const selected = selectedSheets(sheets, excluded)
  const sheet = sheets[current]
  const date = useMemo(
    () =>
      new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', day: 'numeric' }).format(
        new Date(),
      ),
    [],
  )
  useEffect(() => {
    const title = document.title
    document.title = plan.name + ' · Installation drawings'
    // Mount just the preview while editing. Include the whole selection for the
    // print dialog, browser shortcut and print-to-PDF on mobile.
    const before = () => flushSync(() => print(true))
    const after = () => print(false)
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      document.title = title
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
    }
  }, [plan.name])
  const go = (n: number) => {
    show(n)
    toggle(false)
    scroll.current?.scrollTo(0, 0)
  }
  const change = (pages: Sheet[], include: boolean) => {
    const next = new Set(excluded)
    for (const p of pages)
      if (p.kind !== 'Review') {
        if (include) next.delete(p.id)
        else next.add(p.id)
      }
    setExcluded(next)
  }
  const options = sheets.filter((s) => s.kind !== 'Review')
  return createPortal(
    <div
      className="drawingSet"
      role="dialog"
      aria-modal="true"
      aria-label="Installation drawings"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          if (list) toggle(false)
          else close()
        }
      }}
    >
      <div className="dsBar">
        <button autoFocus onClick={close} aria-label="Back to editor">
          <ArrowLeft />
        </button>
        <div>
          <strong>Installation drawings</strong>
          <span>{plan.name}</span>
        </div>
        <label>
          Revision
          <input
            placeholder="Optional"
            maxLength={18}
            value={revision}
            onChange={(e) => revise(e.target.value)}
          />
        </label>
        <button className="primary" disabled={!selected.length} onClick={() => window.print()}>
          <Printer size={16} />
          Print / PDF ({selected.length})
        </button>
      </div>
      <div className="dsWorkspace">
        <div className={'dsList' + (list ? ' shown' : '')}>
          <div className="dsChoose">
            <strong>Include sheets</strong>
            <button onClick={() => change(options, true)}>All</button>
            <button onClick={() => change(options, false)}>None</button>
          </div>
          {[...new Set(sheets.map((p) => p.kind))].map((kind) => {
            const group = sheets.filter((p) => p.kind === kind)
            const count = group.filter((p) => !excluded.has(p.id)).length
            return (
              <div key={kind}>
                <label className="dsKind">
                  <input
                    type="checkbox"
                    disabled={kind === 'Review'}
                    checked={count === group.length}
                    ref={(el) => {
                      if (el) el.indeterminate = count > 0 && count < group.length
                    }}
                    onChange={(e) => change(group, e.target.checked)}
                  />
                  {kind}
                  <span>{kind === 'Review' ? 'Always included' : count + ' / ' + group.length}</span>
                </label>
                {group.map((p) => (
                  <div className={'dsItem' + (sheet === p ? ' viewing' : '')} key={p.id}>
                    <input
                      type="checkbox"
                      aria-label={'Include ' + p.id}
                      disabled={kind === 'Review'}
                      checked={!excluded.has(p.id)}
                      onChange={(e) => change([p], e.target.checked)}
                    />
                    <button
                      aria-current={p === sheet ? 'page' : undefined}
                      onClick={() => go(sheets.indexOf(p))}
                    >
                      <b style={{ color: p.kind === 'Loops' ? loopInk(p.run.number) : undefined }}>
                        {p.id}
                      </b>
                      <span>{p.title}</span>
                    </button>
                  </div>
                ))}
              </div>
            )
          })}
        </div>
        <div className="dsViewer">
          <div className="dsNav">
            <button className="dsToggle" onClick={() => toggle(!list)} aria-expanded={list}>
              <ListChecks size={16} />
              {list ? 'Preview' : 'Sheets'}
            </button>
            <button
              disabled={current === 0}
              aria-label="Previous sheet"
              onClick={() => go(current - 1)}
            >
              <ChevronLeft />
            </button>
            <span aria-live="polite">
              {sheet.id} · {current + 1} of {sheets.length}
            </span>
            <button
              disabled={current === sheets.length - 1}
              aria-label="Next sheet"
              onClick={() => go(current + 1)}
            >
              <ChevronRight />
            </button>
            {['Layout', 'Feeds', 'Loops'].includes(sheet.kind) && <ViewerGridButton />}
            <button aria-label={zoom ? 'Fit sheet' : 'Enlarge sheet'} onClick={() => enlarge(!zoom)}>
              {zoom ? <ZoomOut /> : <ZoomIn />}
            </button>
          </div>
          {!!warnings.length && (
            <div className="dsWarning">
              <TriangleAlert size={16} />
              <button onClick={() => go(sheets.findIndex((s) => s.kind === 'Review'))}>
                Review {warnings.length} item{warnings.length === 1 ? '' : 's'}
              </button>
              {!data.job.runs.length && schedule.groups.length > 0 && (
                <button onClick={openRoutes}>Open routes</button>
              )}
            </div>
          )}
          {sheet.kind === 'Loops' && !!sheet.lines.length && (
            <label className="dsPick">
              Locate on plan
              <select
                value={passes[sheet.id] ?? sheet.lines[0].number}
                onChange={(e) => locate({ ...passes, [sheet.id]: Number(e.target.value) })}
              >
                {sheet.lines.map((l) => (
                  <option key={l.number} value={l.number}>
                    Pass {l.number} · {direction(l)} {offsetText(l.length, units)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="dsScroll" ref={scroll}>
            <div className={'dsFrame' + (zoom ? ' zoomed' : '')}>
              {(printing ? selected : [sheet]).map((s, i) => (
                <Page
                  key={s.id}
                  {...props}
                  data={data}
                  sheet={s}
                  revision={revision.trim()}
                  date={date}
                  index={printing ? i + 1 : selected.indexOf(s) + 1}
                  total={selected.length}
                  pass={passes[s.id]}
                  pick={(n) => locate({ ...passes, [s.id]: n + 1 })}
                />
              ))}
            </div>
            <div className="dsHint">
              {sheet.kind === 'Loops'
                ? 'Tap a pass number to choose the wall offsets shown in the locator. '
                : ''}
              Print in landscape. Use the sheet list to choose what goes into the PDF.
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
