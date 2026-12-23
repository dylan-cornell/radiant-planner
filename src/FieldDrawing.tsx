import { ViewerGrid } from './Grid.tsx'
import { BoilerLayer } from './BoilerLayer.tsx'
import { useId } from 'react'
import { clearancePaths, vertices, loopInk } from './geometry.ts'
import type { Plan, Point, Units } from './model.ts'
import type { Run, Job, Pass } from './installation.ts'
import { passes } from './installation.ts'
import { pipeLength } from './piping.ts'
import { smallLength, smallUnit } from './report.ts'

type DrawingProps = {
  plan: Plan
  job: Job
  run: Run
  lines: Pass[]
  active?: Pass
  pick?: (index: number) => void
  view: 'plan' | 'loop' | 'numbered'
  phase?: number
  locator?: boolean
  ink?: string
}
const colors = ['#df4817', '#08796c', '#245bc8']
export const direction = (p: Pass) =>
  ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'][
    (Math.round((Math.atan2(p.b.y - p.a.y, p.b.x - p.a.x) * 4) / Math.PI) + 8) % 8
  ]
const angle = (a: Point, b: Point) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)
export function FieldDrawing({
  plan,
  job,
  run,
  lines,
  active,
  pick,
  view,
  phase,
  locator,
  ink,
}: DrawingProps) {
  const id = useId()
  const { loop, bank } = run
  const floorInk = ink ?? (run.blocked ? '#b23931' : colors[1])
  const numbered = view === 'numbered'
  const context = view === 'plan'
  const height = numbered ? 500 : 570
  const width = numbered ? 760 : 960
  const region = context ? [...plan.rooms.flatMap(vertices), ...loop.leads.flat()] : loop.points
  const xs = region.map((p) => p.x),
    ys = region.map((p) => p.y)
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y
  const s = Math.min((width - 88) / (w || 1), (height - 82) / (h || 1))
  const tx = (width - w * s) / 2 - x * s,
    ty = (height - h * s) / 2 - y * s
  const at = (p: Point) => [tx + p.x * s, ty + p.y * s].join(',')
  const points = (ps: Point[]) => ps.map(at).join(' ')
  const transform = 'translate(' + tx + ' ' + ty + ') scale(' + s + ')'
  const pitch = s * run.spacing
  const stroke = Math.min(5, Math.max(1.8, pitch * 0.22))
  // Stagger numbered badges on adjacent passes, keeping them on the straight.
  const badges: Point[] = []
  if (numbered)
    for (const p of lines) {
      const length = distance(p.a, p.b) * s
      const options = [0.5, 0.32, 0.68, 0.18, 0.82].filter(
        (t) => t === 0.5 || Math.min(t, 1 - t) * length >= 14,
      )
      const candidates = options.map((t) => ({
        x: p.a.x + t * (p.b.x - p.a.x),
        y: p.a.y + t * (p.b.y - p.a.y),
      }))
      const space = (q: Point) => Math.min(28, ...badges.map((b) => distance(q, b) * s))
      badges.push(candidates.reduce((best, q) => (space(q) > space(best) ? q : best)))
    }
  const radii = badges.map((p, i) =>
    Math.min(12, ...badges.filter((_, j) => i !== j).map((q) => distance(p, q) * s * 0.48)),
  )
  const arrow = (a: Point, b: Point, ink: string, key: string, ratio = 0.5) => {
    const pos = { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio }
    const scale = Math.min(1.45, pitch / 14, (distance(a, b) * s) / 18)
    return (
      <path
        key={key}
        d="M-6 -5L6 0L-6 5L-3 0Z"
        fill={ink}
        stroke="white"
        strokeWidth="1.3"
        paintOrder="stroke"
        transform={'translate(' + at(pos) + ') rotate(' + angle(a, b) + ') scale(' + scale + ')'}
      />
    )
  }
  return (
    <svg
      className="fieldDrawing"
      viewBox={'0 0 ' + width + ' ' + height}
      role="img"
      aria-label={'Loop ' + run.number + ' flow and wall offsets'}
    >
      <defs>
        <pattern id={id} patternUnits="userSpaceOnUse" width="8" height="8">
          <rect width="8" height="8" fill="#ffe9e8" />
          <path d="M0 8L8 0" stroke="#d16b64" strokeWidth="2" />
        </pattern>
      </defs>
      {plan.rooms.map((r) => (
        <polygon
          key={r.id}
          points={points(vertices(r))}
          fill="white"
          stroke="#8795a4"
          strokeWidth="1.4"
        />
      ))}
      {!locator && <ViewerGrid view={{ x: tx, y: ty, s }} />}
      {job.walls.map((ring, i) => (
        <polygon key={i} points={points(ring)} fill="none" stroke="#25374a" strokeWidth="3" />
      ))}
      {plan.zones
        ?.filter((g) => g.kind === 'keepout')
        .map((g) => (
          <g key={g.id}>
            {g.clearance
              ? clearancePaths(g).map((ring, i) => (
                  <polygon
                    key={i}
                    points={points(ring)}
                    fill="#fdf0f0"
                    stroke="#bd4752"
                    strokeDasharray="5 5"
                  />
                ))
              : null}
            <polygon
              points={points(vertices(g))}
              fill={'url(#' + id + ')'}
              stroke="#b53943"
              strokeWidth="2"
            />
          </g>
        ))}
      <BoilerLayer mains={job.report.mains} c={{ x: tx, y: ty, s }} compact />
      {context &&
        job.runs.map((r) =>
          r === run ? null : (
            <path
              key={r.number}
              transform={transform}
              d={r.loop.d}
              fill="none"
              stroke={r.installed ? '#94c9ba' : '#d2dbe4'}
              strokeWidth={Math.min(2, r.spacing * s * 0.24) / s}
            />
          ),
        )}
      <path
        d={loop.d}
        transform={transform}
        fill="none"
        stroke={floorInk}
        strokeWidth={stroke / s}
        opacity={phase === undefined || phase === 1 ? 1 : 0.38}
      />
      {loop.leads.map((ps, i) => {
        const ink = colors[i * 2]
        const end = ps
          .slice(1)
          .reduce(
            (best, p, j) => (distance(p, ps[j]) > distance(ps[best], ps[best - 1]) ? j + 1 : best),
            1,
          )
        return (
          <g key={i} opacity={phase === undefined || phase === i * 2 || phase === 1 ? 1 : 0.42}>
            <polyline points={points(ps)} stroke="white" strokeWidth={stroke + 2} fill="none" />
            <polyline
              data-flow={i ? 'return' : 'supply'}
              points={points(ps)}
              stroke={ink}
              strokeWidth={stroke}
              strokeDasharray={i ? '10 5' : undefined}
              fill="none"
              strokeLinejoin="round"
            />
            {ps.length > 1 && arrow(ps[end - 1], ps[end], ink, 'lead')}
          </g>
        )
      })}
      {lines.map((p, i) => (
        <g
          key={i}
          data-pass={p.number}
          onClick={pick ? () => pick(p.number - 1) : undefined}
          style={{ cursor: pick ? 'pointer' : undefined }}
        >
          {active === p && (
            <polyline
              points={points([p.a, p.b])}
              stroke="#e2600c"
              strokeWidth={stroke + 2}
              strokeLinecap="round"
            />
          )}
          {distance(p.a, p.b) * s > (numbered ? 76 : 20) &&
            arrow(
              p.a,
              p.b,
              active === p ? '#a7340a' : floorInk,
              'floor',
              numbered && distance(badges[i], p.b) < distance(badges[i], p.a) ? 0.2 : 0.8,
            )}
          {numbered && (
            <g transform={'translate(' + at(badges[i]) + ')'}>
              <circle r={radii[i]} stroke="white" fill="#163b4d" />
              <text
                y=".34em"
                textAnchor="middle"
                fontSize={radii[i] * (p.number > 99 ? 1 : 1.25)}
                fontWeight="700"
                fill="white"
              >
                {p.number}
              </text>
            </g>
          )}
          {pick && (
            <polyline
              points={points([p.a, p.b])}
              stroke="transparent"
              strokeWidth={Math.min(30, pitch * 0.95)}
              strokeLinecap="round"
            />
          )}
        </g>
      ))}
      {active && (
        <g pointerEvents="none">
          {[active.left, active.top].map((d, i) => {
            if (d === null) return null
            const wall = { x: active.mid.x - (i ? 0 : d), y: active.mid.y - (i ? d : 0) }
            const ps = points([wall, active.mid])
            return (
              <g key={i}>
                <polyline points={ps} stroke="#fff" strokeWidth={locator ? 11 : 4} />
                <polyline
                  points={ps}
                  stroke="#aa4608"
                  strokeWidth={locator ? 6 : 2}
                  strokeDasharray={locator ? '12 7' : '5 4'}
                />
                <circle
                  transform={'translate(' + at(wall) + ')'}
                  r={locator ? 10 : 4}
                  fill="#aa4608"
                  stroke="white"
                />
              </g>
            )
          })}
          <g transform={'translate(' + at(active.mid) + (locator ? ') scale(1.9)' : ')')}>
            <circle r="15" fill="#c84911" stroke="white" strokeWidth="2" />
            <text fill="white" y="5" fontSize="14" fontWeight="700" textAnchor="middle">
              {active.number}
            </text>
          </g>
        </g>
      )}
      {!locator &&
        [loop.start, loop.end].map((p, i) => (
          <circle
            key={i}
            transform={'translate(' + at(p) + ')'}
            r={Math.min(6, pitch * 0.39)}
            fill={colors[i * 2]}
            stroke="white"
            strokeWidth="1.5"
            pointerEvents="none"
          />
        ))}
      {context && bank && !locator && (
        <g transform={'translate(' + at(bank) + ')'}>
          <rect
            width="46"
            height="28"
            x="-23"
            y="-14"
            rx="5"
            fill="#202d40"
            stroke="white"
            strokeWidth="2"
          />
          <text y="5" textAnchor="middle" fill="#fff" fontWeight="700" fontSize="15">
            {bank.ref}
          </text>
        </g>
      )}
    </svg>
  )
}

export const offsetText = (n: number | null, u: Units) =>
  n === null ? '—' : smallLength(n, u) + ' ' + smallUnit(u)
export function LoopSheets({
  plan,
  units,
  run,
  job,
}: {
  plan: Plan
  units: Units
  run: Run
  job: Job
}) {
  const lines = passes(run.loop, job.walls)
  const count = Math.max(1, Math.ceil(lines.length / 32))
  const fmt = (n: number | null) => (n === null ? '—' : pipeLength(n, units))
  return (
    <>
      {Array.from({ length: count }, (_, i) => {
        const page = lines.slice(i * 32, (i + 1) * 32)
        return (
          <article className="reportSheet loopPaper" key={i}>
            <div className="sheetTitle">
              <div>
                <small>Radiant Planner · {plan.name}</small>
                <h2>
                  Loop {run.number} · {run.group.name}
                </h2>
              </div>
              <div className="sheetLabel">
                <strong>
                  {run.bank
                    ? run.bank.ref + ' · ' + run.bank.name + ' / Port ' + (run.port || '—')
                    : 'Unassigned'}
                </strong>
                <small>
                  {run.pex.size} PEX · {offsetText(run.spacing, units)} spacing ·{' '}
                  {run.coil ?? 'No coil'} · {fmt(run.total)}
                </small>
              </div>
            </div>
            <div className="paperGrid">
              <div>
                <FieldDrawing
                  plan={plan}
                  job={job}
                  run={run}
                  lines={page}
                  ink={loopInk(run.number)}
                  view="numbered"
                />
                <div className="paperOverview">
                  <FieldDrawing
                    plan={plan}
                    job={job}
                    run={run}
                    lines={[]}
                    ink={loopInk(run.number)}
                    view="plan"
                  />
                  <div>
                    <b>
                      {run.installed ? 'Installed ' + run.installed.date : '□ Installed'} · {run.status}
                    </b>
                    <div className="drawingKey">
                      <span className="supplyKey">1. Supply {fmt(run.supply)}</span>
                    </div>
                    <div>2. Floor {fmt(run.floor)}</div>
                    <div className="drawingKey">
                      <span className="returnKey">3. Return {fmt(run.back)}</span>
                    </div>
                    <div>Extra both ends {fmt(run.extra)}</div>
                  </div>
                </div>
              </div>
              <div>
                <strong>
                  Pass offsets · {smallUnit(units)} · Sheet {i + 1} of {count}
                </strong>
                <table>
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
                    {page.map((line) => (
                      <tr key={line.number}>
                        <td>{line.number}</td>
                        <td>{direction(line)}</td>
                        {[line.length, line.left, line.top].map((d, j) => (
                          <td key={j}>{d === null ? '—' : smallLength(d, units)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <p>
              Numbers identify passes. Measure to the midpoint between bends from the first slab edge to
              the left and above. Verify on site. Drawing not to scale.
            </p>
            {(run.issues.length > 0 || run.blocked) && (
              <p className="attention">Review required · {run.issues.join(' ') || run.status}</p>
            )}
          </article>
        )
      })}
    </>
  )
}
