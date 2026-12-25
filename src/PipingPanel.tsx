import { defaultPitch, validPitch, manifoldSize, validBody } from './ports.ts'
import { TransitionFinder } from './TransitionFinder.tsx'
import {
  automaticTransition,
  preferredTransition,
  automaticLimit,
  connectionRadius,
  innerPitch,
  transitionLength,
  validFeeds,
  type FeedRules,
} from './feeds.ts'
import type { useTransitions } from './useTransitions.ts'
import { validBoiler, type Boiler } from './boiler.ts'
import type { Route } from './routes.ts'
import { nearWall, validDistance, wallRules, setbackSummary, type Setbacks } from './setbacks.ts'
import { length } from './model.ts'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowRightLeft,
  ChevronDown,
  Plus,
  Printer,
  RotateCw,
  RotateCcw,
  Ruler,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { requiresContact, touches } from './connections.ts'
import { color, vertices } from './geometry.ts'
import { defaults, pipeLength, sizes, validPex, maxPorts } from './piping.ts'
import type { Assignment, CircuitPlan, Manifold, Pex, Schedule } from './piping.ts'
import type { Plan, Room, Units } from './model.ts'

type PanelProps = {
  sizing: ReturnType<typeof useTransitions>
  plan: Plan
  units: Units
  routes?: Route[]
  report: () => void
  schedule: Schedule
  id: string
  pick: (id: string) => void
  placeBoiler: () => void
  changeBoiler: (b?: Boiler) => void
  add: () => void
  remove: () => void
  notify: (message: string) => void
  setColors: (v: boolean) => void
  setContact: (v: boolean) => void
  setWalls: (wallSetbacks: Setbacks | undefined, rooms: Room[]) => void
  setDefaults: (p: Pex) => void
  change: (m: Manifold) => void
  assign: (group: Room, data: Assignment) => void
}

function Value({
  value,
  label,
  apply,
  numeric = false,
  placeholder,
}: {
  value: string
  label: string
  apply: (s: string) => void
  numeric?: boolean
  placeholder?: string
}) {
  return (
    <label>
      {label}
      <input
        key={value}
        placeholder={placeholder}
        maxLength={48}
        inputMode={numeric ? 'decimal' : 'text'}
        defaultValue={value}
        onFocus={(e) => e.target.select()}
        onBlur={(e) => {
          const s = e.currentTarget.value.trim()
          if (s !== value) apply(s)
          e.currentTarget.value = value
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') e.currentTarget.value = value
          if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
        }}
      />
    </label>
  )
}

function BodyFields({
  m,
  units,
  change,
  notify,
}: Pick<PanelProps, 'units' | 'change' | 'notify'> & { m: Manifold }) {
  const { length, depth, listed } = manifoldSize(m)
  const unit = units === 'ft' ? 'in' : 'mm'
  const scale = units === 'ft' ? 1 : 25.4
  function field(key: 'bodyLength' | 'bodyDepth', label: string, amount: number) {
    return (
      <Value
        numeric
        label={label + ' (' + unit + ')'}
        value={String(+(amount * scale).toFixed(4))}
        apply={(value) => {
          const next = { ...m, [key]: value ? Number(value.replace(',', '.')) / scale : undefined }
          if (!validBody(next))
            return notify(
              key === 'bodyLength'
                ? 'Enter a positive length longer than the span of the ports.'
                : 'Enter a positive plan depth.',
            )
          change(next)
        }}
      />
    )
  }
  return (
    <div className="pexFields bodyFields">
      {field('bodyLength', 'Body length', length)}
      {field('bodyDepth', 'Plan depth', depth)}
      <div>
        <small>
          {m.bodyLength ? 'Custom length' : listed ? 'Watts D38SS length' : 'Estimated length'} ·{' '}
          {m.bodyDepth ? 'Custom' : 'Estimated'} depth. Drawing only.
        </small>
        {(m.bodyLength || m.bodyDepth) && (
          <button onClick={() => change({ ...m, bodyLength: undefined, bodyDepth: undefined })}>
            Reset size
          </button>
        )}
      </div>
    </div>
  )
}
function PexFields({
  value,
  units,
  change,
  notify,
}: {
  value: Pex
  units: Units
  change: (p: Pex) => void
  notify: PanelProps['notify']
}) {
  const metric = units === 'm'
  function number(key: 'limit' | 'spacing' | 'allowance' | 'radius', label: string) {
    const factor =
      key === 'spacing' || key === 'radius' ? (metric ? 25.4 : 1) : metric ? 0.0254 : 1 / 12
    const unit = key === 'spacing' || key === 'radius' ? (metric ? 'mm' : 'in') : units
    return (
      <Value
        numeric
        label={label + ' (' + unit + ')'}
        value={String(+((value[key] ?? 0) * factor).toFixed(4))}
        apply={(s) => {
          const next = { ...value, [key]: s ? Number(s.replace(',', '.')) / factor : NaN }
          if (validPex(next)) change(next)
          else
            notify(
              key === 'radius'
                ? 'Minimum radius must be between 0 and 48 inches or equivalent.'
                : key === 'spacing'
                  ? 'Spacing must be between 1 and 48 inches or equivalent.'
                  : key === 'limit'
                    ? 'Enter a loop limit between 1 and 1,000 ft or equivalent.'
                    : 'Enter an allowance between 0 and 100 ft or equivalent.',
            )
        }}
      />
    )
  }
  return (
    <div className="pexFields">
      <label>
        PEX size
        <select value={value.size} onChange={(e) => change({ ...value, size: e.target.value })}>
          {sizes.map((size) => (
            <option key={size}>{size}</option>
          ))}
        </select>
      </label>
      {number('spacing', 'Spacing')}
      {number('limit', 'Max loop')}
      {number('allowance', 'Extra per end')}
      {number('radius', 'Min. bend radius')}
      <small>
        Use the PEX manufacturer’s minimum for floor bends and rounded leads. Zero disables the check.
      </small>
    </div>
  )
}
function GroupCard({ row, props }: { row: CircuitPlan; props: PanelProps }) {
  const { plan, units, id, pick, assign, notify, schedule } = props
  const { group, pex, manifold, ports } = row
  const route = props.routes?.find((r) => r.row === row)
  const warning = route ? route.issues.join(' ') : row.warning
  const count = route?.loops.length ?? row.count
  const total = route?.loops.some((l) => l.blocked)
    ? null
    : route
      ? route.loops.reduce((n, l) => n + l.total, 0)
      : row.total
  const ms = plan.manifolds ?? []
  const selected = group.id === id
  const a = group.assignment ?? {}
  const automatic = a.target === undefined
  const bank = manifold && schedule.banks.get(manifold.id)
  const index = ms.findIndex((m) => m.id === (manifold?.id ?? a.target))
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  return (
    <div ref={ref} className={'circuit' + (selected ? ' chosen' : '')}>
      <button
        className="circuitHead"
        aria-expanded={selected}
        onClick={() => pick(selected ? '' : group.id)}
      >
        <span className="zoneDot" style={{ background: color(group) }} />
        <span>
          {group.lock?.fixed ? group.lock.fixed.length + ' locked · ' : group.lock && 'Locked · '}
          {group.name}
          <small>
            {row.contactError ? (
              'Check connection'
            ) : (
              <>
                {index === -1 ? 'Unassigned' : 'M' + (index + 1)} · {count || '–'}{' '}
                {count === 1 ? 'loop' : 'loops'} ·{' '}
                {route && !count
                  ? 'No route'
                  : total === null
                    ? 'Check connection'
                    : pipeLength(total, units) + ' est.'}
              </>
            )}
          </small>
        </span>
        {warning && <TriangleAlert className="warning" size={16} />}
        <ChevronDown size={15} />
      </button>
      {selected && (
        <div className="circuitBody">
          <label>
            {group.lock ? 'Route locked · Unlock in Routes' : 'Manifold assignment'}
            <select
              disabled={!!group.lock}
              value={
                group.lock
                  ? manifold
                    ? String(index)
                    : 'none'
                  : automatic
                    ? 'auto'
                    : a.target === null
                      ? 'none'
                      : String(index)
              }
              onChange={(e) => {
                const v = e.target.value
                assign(group, {
                  pex: a.pex,
                  target: v === 'auto' ? undefined : v === 'none' ? null : ms[+v].id,
                })
              }}
            >
              <option value="auto">Auto{manifold && automatic ? ' · M' + (index + 1) : ''}</option>
              <option value="none">Unassigned</option>
              {ms.map((m, i) => {
                const disabled = requiresContact(plan) && !touches(group, m, plan.zones ?? [])
                return (
                  <option value={i} key={m.id} disabled={disabled}>
                    M{i + 1} · {m.name}
                    {disabled ? ' · No contact' : ''}
                  </option>
                )
              })}
            </select>
          </label>
          {warning && <p className="issue">{warning}</p>}
          {!group.lock && manifold && bank && row.count > 0 && (
            <details className="pins">
              <summary>
                Loop ports{' '}
                <small>
                  {ports.filter(Boolean).slice(0, 5).join(', ')}
                  {ports.length > 5 ? '…' : ''}
                </small>
                <ChevronDown size={15} />
              </summary>
              {automatic && <p>Choosing a port fixes this group to M{index + 1}.</p>}
              {ports.map((port, i) => {
                const pin = a.pins?.[i] ?? 0
                return (
                  <label className="portRow" key={i}>
                    Loop {port || 'U' + (i + 1)}
                    <select
                      aria-label={'Loop ' + (port || 'U' + (i + 1)) + ' port'}
                      value={pin}
                      onChange={(e) => {
                        const pins = [...(a.pins ?? [])]
                        while (pins.length < ports.length) pins.push(0)
                        pins[i] = +e.target.value
                        assign(group, { ...a, target: manifold.id, pins })
                      }}
                    >
                      <option value={0}>Auto{port && !pin ? ' · ' + port : ''}</option>
                      {pin > bank.length && <option value={pin}>Missing port {pin}</option>}
                      {bank.map((entry, n) => {
                        const occupied = entry && (entry.group.id !== group.id || entry.loop !== i)
                        const fixed =
                          occupied &&
                          (entry.group.lock || entry.group.assignment?.pins?.[entry.loop] === n + 1)
                        return (
                          <option key={n} value={n + 1} disabled={!!fixed}>
                            Port {n + 1}
                            {fixed ? ' · reserved' : occupied ? ' · in use' : ''}
                          </option>
                        )
                      })}
                    </select>
                  </label>
                )
              })}
              {row.count > maxPorts && <p className="issue">Split this group to fit the manifold.</p>}
              {a.pins?.some(Boolean) && (
                <button className="add" onClick={() => assign(group, { ...a, pins: undefined })}>
                  Clear pinned ports
                </button>
              )}
            </details>
          )}
          <label className="override">
            <input
              type="checkbox"
              checked={!!a.pex}
              onChange={(e) => assign(group, { ...a, pex: e.target.checked ? { ...pex } : undefined })}
            />
            Custom PEX settings
          </label>
          {a.pex && (
            <PexFields
              value={pex}
              units={units}
              notify={notify}
              change={(next) => assign(group, { ...a, pex: next })}
            />
          )}
          <div className="estimate">
            {route ? (
              <>
                <span>
                  On floor
                  <strong>
                    {pipeLength(
                      route.loops.reduce((n, l) => n + l.floor, 0),
                      units,
                    )}
                  </strong>
                </span>
                {route.loops.some((l) => l.leads.length > 0) && (
                  <span>
                    Supply + return
                    <strong>
                      {pipeLength(
                        route.loops.reduce((n, l) => n + l.travel, 0),
                        units,
                      )}
                    </strong>
                  </span>
                )}
                {route.loops.map((l, i) => (
                  <span key={i} className={l.over || l.tight ? 'warning' : ''}>
                    Run {i + 1}
                    {l.port ? ' · Port ' + l.port : ''}
                    <strong>
                      {l.blocked
                        ? 'No path'
                        : !l.port
                          ? pipeLength(l.floor, units) + ' floor'
                          : pipeLength(l.total, units) + ' est.'}
                    </strong>
                  </span>
                ))}
              </>
            ) : (
              <>
                <span>
                  Floor tubing<strong>{pipeLength(row.floor, units)}</strong>
                </span>
                {count > 0 && total !== null && (
                  <>
                    <span>
                      {manifold ? 'Avg. leads + extra' : 'Extra per loop'}
                      <strong>{pipeLength(row.leads, units)}</strong>
                    </span>
                    <span>
                      Average loop<strong>{pipeLength(total / count, units)}</strong>
                    </span>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
function BoilerPanel({ plan, schedule, placeBoiler, changeBoiler, units, notify }: PanelProps) {
  const b = plan.boiler,
    mains = schedule.mains
  const factor = units === 'ft' ? 1 : 25.4
  const unit = units === 'ft' ? 'in' : 'mm'
  const size = (n: number) => String(+(n * factor).toFixed(2))
  return (
    <section className="boilerSettings">
      <div className="heading">
        <h2>Boiler</h2>
        {mains && (
          <b>
            {mains.branches.filter((t) => t.pair).length}/{mains.branches.length}
          </b>
        )}
        <div className="spacer" />
        <button className="add" onClick={placeBoiler}>
          {b ? 'Move boiler' : '+ Place boiler'}
        </button>
        {b && (
          <button title="Delete boiler" onClick={() => changeBoiler()}>
            <Trash2 size={16} />
          </button>
        )}
      </div>
      {b && mains && (
        <>
          <div className="pexFields">
            {(['spacing', 'clearance'] as const).map((k) => (
              <Value
                key={k}
                label={(k === 'spacing' ? 'Pipe centers' : 'Side clearance') + ' (' + unit + ')'}
                numeric
                value={size(b[k])}
                apply={(v) => {
                  const next = { ...b, [k]: v ? Number(v.replace(',', '.')) / factor : NaN }
                  if (!validBoiler(next))
                    return notify(
                      (k === 'spacing' ? 'Enter ' + size(1) + '–' + size(48) : 'Enter 0–' + size(120)) +
                        ' ' +
                        unit +
                        '.',
                    )
                  changeBoiler(next)
                }}
              />
            ))}
          </div>
          <p>
            <strong>
              {size(b.spacing + 2 * b.clearance)} {unit} reserved per pair.
            </strong>{' '}
            Clearance extends from each outer pipe centerline. Include pipe radius and insulation.
          </p>
          {mains.branches.length > 0 && (
            <div className="mainLengths">
              <div>
                <strong>To</strong>
                <strong>Supply</strong>
                <strong>Return</strong>
              </div>
              {mains.branches.map((t) => (
                <div key={t.id}>
                  <strong>{t.ref}</strong>
                  <span>{t.pair ? pipeLength(t.pair.supplyLength, units) : '—'}</span>
                  <span>{t.pair ? pipeLength(t.pair.returnLength, units) : '—'}</span>
                </div>
              ))}
            </div>
          )}
          {mains.warnings.map((w) => (
            <p className="issue" key={w}>
              {w}
            </p>
          ))}
          {mains.branches.length > 0 && (
            <p>
              Plan lengths exclude risers and fittings. Boiler lines are separate from loop lengths and
              coils.
            </p>
          )}
        </>
      )}
    </section>
  )
}
function FeedSettings({ m, props }: { m: Manifold; props: PanelProps }) {
  const r = m.feeds ?? {}
  const auto = automaticTransition(m)
  const { pending, sizes, error } = props.sizing
  const result = sizes?.find((s) => s.id === m.id)
  const factor = props.units === 'ft' ? 1 : 25.4
  const perUnit = props.units === 'ft' ? 12 : 1 / 0.0254
  const conflict = props.routes?.find((route) => route.row.manifold?.id === m.id && route.crowded)
  function change(next: FeedRules) {
    if (!validFeeds(next))
      return props.notify(
        'Check feed dimensions. Spacing can be up to 48 in, connection radius 120 in and corridor dimensions 1,200 in or equivalent.',
      )
    props.change({ ...m, feeds: next })
  }
  function input(
    key: 'spacing' | 'outerSpacing' | 'radius' | 'width' | 'offset',
    name: string,
    initial = 0,
  ) {
    return (
      <Value
        numeric={key !== 'offset'}
        label={name + (factor === 1 ? ' (in)' : ' (mm)')}
        value={String(+((key === 'spacing' ? innerPitch(m) : (r[key] ?? initial)) * factor).toFixed(3))}
        apply={(s) => {
          const v = s ? +s.replace(',', '.') / factor : undefined
          if (
            r.integrated &&
            (key === 'spacing' || key === 'outerSpacing') &&
            v !== undefined &&
            !(v > 0)
          )
            return props.notify('Enter a positive center spacing.')
          change({ ...r, [key]: v })
        }}
      />
    )
  }
  return (
    <details className="feedSettings">
      <summary>
        Feed spacing &amp; corridor
        <ChevronDown size={16} />
      </summary>
      <label className="groupChoice contactRule">
        <input
          type="checkbox"
          checked={!!r.integrated}
          onChange={(e) => change({ ...r, integrated: e.target.checked })}
        />
        Integrate feeds into floor pattern
      </label>
      {r.integrated && (
        <>
          <label>
            Transition mode
            <select
              value={auto ? 'auto' : 'manual'}
              onChange={(e) => {
                const automatic = e.target.value === 'auto'
                change({ ...r, automatic, transition: automatic ? undefined : transitionLength(m) })
              }}
            >
              <option value="auto">Automatic</option>
              <option value="manual">Manual</option>
            </select>
          </label>
          {auto ? (
            <div className="autoSizing" role="status">
              <strong>
                {pending
                  ? 'Finding shortest transition…'
                  : result?.length
                    ? 'Transition · ' + length(result.length, props.units)
                    : 'Automatic transition'}
              </strong>
              {error || result?.length === null ? (
                <p className="issue">
                  {error ||
                    'No fit through ' +
                      length(automaticLimit, props.units) +
                      '. Move the manifold or split the group.'}
                </p>
              ) : (
                <p>
                  {props.plan.routing ? '' : 'Choose Routes to calculate. '}Prefers{' '}
                  {length(preferredTransition, props.units)} or less. Searches up to{' '}
                  {length(automaticLimit, props.units)} at your chosen spacing.
                </p>
              )}
            </div>
          ) : (
            <Value
              numeric
              label={'Maximum transition (' + props.units + ')'}
              value={String(+(transitionLength(m) / perUnit).toFixed(5))}
              apply={(v) => {
                const transition = v ? +v.replace(',', '.') * perUnit : undefined
                if (transition !== undefined && !(transition > 0 && transition <= 1200))
                  return props.notify('Enter a positive transition up to 100 ft or 30.48 m.')
                change({ ...r, transition })
              }}
            />
          )}
          <p>
            Measured from the manifold along each lead. White dots mark where grid spacing starts on the
            plan.
          </p>
          <label>
            Spacing beyond transition
            <select
              value={r.outerSpacing === undefined ? 'match' : 'custom'}
              onChange={(e) =>
                change({
                  ...r,
                  outerSpacing:
                    e.target.value === 'match' ? undefined : (props.plan.pex ?? defaults).spacing,
                })
              }
            >
              <option value="match">Match floor spacing</option>
              <option value="custom">Custom spacing</option>
            </select>
          </label>
          {r.outerSpacing !== undefined && input('outerSpacing', 'Grid centers')}
        </>
      )}
      <div className="pexFields">
        {input('spacing', 'Min. centers', innerPitch(m))}
        {input('radius', 'Connection radius', connectionRadius(m))}
      </div>
      <p>
        {r.integrated
          ? 'Minimum centers apply outside the dashed connection circle. Allow for port takeoffs inside it. Check spacing and bends against your tubing requirements.'
          : 'Minimum between feeds outside the dashed circle. Zero disables the check. Enable integration to spread long leads onto the floor grid.'}
      </p>
      <label className="groupChoice contactRule">
        <input
          type="checkbox"
          checked={r.highlight !== false}
          onChange={(e) => change({ ...r, highlight: e.target.checked })}
        />
        Highlight congested piping
      </label>
      {conflict && (
        <p className="issue" role="alert">
          {r.highlight !== false ? 'Amber lines need review. ' : ''}
          {conflict.issues.join(' ')}
        </p>
      )}
      {r.integrated && !auto && (
        <TransitionFinder
          plan={props.plan}
          m={m}
          units={props.units}
          apply={(transition) => {
            change({ ...r, transition })
            props.notify('Transition set to ' + length(transition, props.units))
          }}
        />
      )}
      <label>
        Corridor direction
        <select
          value={r.axis ?? ''}
          onChange={(e) => change({ ...r, axis: (e.target.value || undefined) as FeedRules['axis'] })}
        >
          <option value="">Automatic</option>
          <option value="x">Horizontal</option>
          <option value="y">Vertical</option>
        </select>
      </label>
      {r.axis && (
        <>
          <div className="pexFields">
            {input('width', 'Reserved width')}
            {input('offset', 'Center offset')}
          </div>
          <p>
            Keep floor runs out of the blue strip across this group. Positive offsets move the strip{' '}
            {r.axis === 'x' ? 'down' : 'right'} from the manifold. Feeds can extend beyond the strip.
          </p>
        </>
      )}
    </details>
  )
}

function WallSettings({ plan, units, setWalls, notify }: PanelProps) {
  const [id, select] = useState('')
  const [index, choose] = useState(0)
  const room = plan.rooms.find((r) => r.id === id) ?? plan.rooms[0]
  const pts = room ? vertices(room) : []
  const edge = index < pts.length ? index : 0
  const settings = plan.wallSetbacks ?? {}
  const overrides = room?.wallOverrides ?? []
  const selected = overrides.find((o) => o.edge === edge)
  const factor = units === 'ft' ? 1 : 25.4
  const unit = units === 'ft' ? 'in' : 'mm'
  const count = plan.rooms.reduce((n, r) => n + (r.wallOverrides?.length ?? 0), 0)
  const summary = setbackSummary(plan, units)
  const conflict = (plan.manifolds ?? []).filter((m) => nearWall(m, wallRules(plan)))
  function format(n?: number) {
    return n === undefined ? '' : String(+(n * factor).toFixed(4))
  }
  function field(
    label: string,
    n: number | undefined,
    apply: (v: number | undefined) => void,
    placeholder = 'Auto',
  ) {
    return (
      <Value
        label={label + ' (' + unit + ')'}
        numeric
        value={format(n)}
        placeholder={placeholder}
        apply={(s) => {
          const value = s ? Number(s.replace(',', '.')) / factor : undefined
          if (!validDistance(value))
            return notify(
              'Enter 0–' + format(1200) + ' ' + unit + ' or clear the field to restore the default.',
            )
          apply(value)
        }}
      />
    )
  }
  function change(key: keyof Setbacks, value?: number) {
    const next = { ...settings, [key]: value }
    setWalls(Object.values(next).some((v) => v !== undefined) ? next : undefined, plan.rooms)
  }
  function override(key: 'floor' | 'feeds', value?: number) {
    const next = { ...selected, edge, [key]: value }
    const list = overrides.filter((o) => o.edge !== edge)
    if (next.floor !== undefined || next.feeds !== undefined) list.push(next)
    setWalls(
      plan.wallSetbacks,
      plan.rooms.map((r) => (r === room ? { ...r, wallOverrides: list.length ? list : undefined } : r)),
    )
  }
  const padding = room ? Math.max(room.w, room.h) * 0.09 : 0
  const name = (i: number) => (room.points ? 'Edge ' + (i + 1) : ['Top', 'Right', 'Bottom', 'Left'][i])
  return (
    <section className="wallSettings">
      <details className="defaults">
        <summary>
          <Ruler size={16} />
          Wall setbacks
          <ChevronDown size={16} />
        </summary>
        <p>
          Minimum wall-to-centerline distances. Floor loops normally start half a spacing from the edge.
          Interior walls are shared room edges.
        </p>
        <div className="pexFields">
          {field('Exterior walls', settings.exterior, (v) => change('exterior', v))}
          {field('Interior walls', settings.interior, (v) => change('interior', v))}
          {field('Manifold feeds', settings.feeds, (v) => change('feeds', v), 'No minimum')}
        </div>
        <p>
          Feeds include supply, return and the manifold point. Boiler lines use their own clearance.
        </p>
        {room && (
          <details className="individualWalls">
            <summary>
              Individual walls{count > 0 ? ' (' + count + ')' : ''}
              <ChevronDown size={16} />
            </summary>
            <label>
              Room
              <select
                value={room.id}
                onChange={(e) => {
                  select(e.target.value)
                  choose(0)
                }}
              >
                {plan.rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <svg
              className="wallMap"
              viewBox={[
                room.x - padding,
                room.y - padding,
                room.w + 2 * padding,
                room.h + 2 * padding,
              ].join(' ')}
              aria-label={room.name + ' · ' + name(edge) + ' selected'}
            >
              <polygon points={pts.map((p) => p.x + ',' + p.y).join(' ')} fill="#eff8f6" />
              {pts.map((p, i) => {
                const q = pts[(i + 1) % pts.length]
                const marker = overrides.some((o) => o.edge === i)
                return (
                  <g key={i} onClick={() => choose(i)}>
                    <line
                      x1={p.x}
                      x2={q.x}
                      y1={p.y}
                      y2={q.y}
                      stroke={i === edge ? '#db521c' : marker ? '#147c70' : '#647387'}
                      strokeWidth={i === edge ? 5 : marker ? 4 : 2}
                      vectorEffect="non-scaling-stroke"
                    />
                    <line
                      x1={p.x}
                      x2={q.x}
                      y1={p.y}
                      y2={q.y}
                      stroke="transparent"
                      strokeWidth={20}
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                )
              })}
            </svg>
            <label>
              Wall
              <select value={edge} onChange={(e) => choose(+e.target.value)}>
                {pts.map((p, i) => {
                  const q = pts[(i + 1) % pts.length]
                  return (
                    <option key={i} value={i}>
                      {name(i)} · {length(Math.hypot(p.x - q.x, p.y - q.y), units)}
                      {overrides.some((o) => o.edge === i) ? ' · Custom' : ''}
                    </option>
                  )
                })}
              </select>
            </label>
            <div className="pexFields" key={room.id + '-' + edge}>
              {field('Floor override', selected?.floor, (v) => override('floor', v), 'Inherit')}
              {field('Feed override', selected?.feeds, (v) => override('feeds', v), 'Inherit')}
            </div>
            <p>
              Clear an override to inherit the defaults. Shared walls use the larger of two overrides.
            </p>
          </details>
        )}
        {summary && (
          <button
            className="resetWalls"
            onClick={() =>
              setWalls(
                undefined,
                plan.rooms.map((r) => (r.wallOverrides ? { ...r, wallOverrides: undefined } : r)),
              )
            }
          >
            <RotateCcw size={15} />
            Reset all setbacks
          </button>
        )}
      </details>
      <small className="settingsSummary">{summary || 'Auto · Half spacing at floor edges'}</small>
      {!!conflict.length && (
        <p className="issue" role="alert">
          Move {conflict.map((m) => m.name).join(', ')} farther from the wall or reduce the feed
          minimum.
        </p>
      )}
    </section>
  )
}

export function PipingPanel(props: PanelProps) {
  const {
    plan,
    id,
    units,
    schedule: { groups, banks },
    add,
    pick,
    change,
    remove,
    notify,
    setDefaults,
  } = props
  const ms = plan.manifolds ?? []
  const m = ms.find((m) => m.id === id)
  const bank = m && banks.get(m.id)
  const pex = plan.pex ?? defaults
  const incomplete = props.routes?.filter((r) => r.issues.length) ?? groups.filter((g) => g.warning)
  const total =
    props.routes?.flatMap((r) => r.loops).reduce((n, l) => n + l.total, 0) ??
    groups.reduce((n, r) => n + (r.total ?? 0), 0)
  return (
    <div className="pipingPanel">
      <BoilerPanel {...props} />
      <section>
        <div className="heading">
          <h2>Manifolds</h2>
          <b>{ms.length}</b>
          <div className="spacer" />
          <button className="add" onClick={add}>
            <Plus size={16} />
            Place
          </button>
        </div>
        {!ms.length && (
          <p>Choose Place, then tap the plan to position a manifold. Drag it to move it.</p>
        )}
        <label className="groupChoice contactRule">
          <input
            type="checkbox"
            checked={!!plan.colorLoops}
            onChange={(e) => props.setColors(e.target.checked)}
          />
          Color loops individually
        </label>
        {ms.length > 0 && (
          <>
            <label className="groupChoice contactRule">
              <input
                type="checkbox"
                checked={plan.requireContact !== false}
                onChange={(e) => props.setContact(e.target.checked)}
              />
              Groups must touch their manifold
            </label>
            {requiresContact(plan) && (
              <p>Place the marker center on a group edge or inside the group, clear of keep-outs.</p>
            )}
          </>
        )}
        <div className="roomList">
          {ms.map((item, i) => (
            <button
              key={item.id}
              className="row"
              aria-pressed={id === item.id}
              onClick={() => pick(id === item.id ? '' : item.id)}
            >
              <b>M{i + 1}</b>
              <span>{item.name}</span>
              <small>
                {banks.get(item.id)!.filter(Boolean).length}/{item.ports} ports
              </small>
            </button>
          ))}
        </div>
        {m && bank && (
          <div key={m.id} className="manifoldEditor">
            <div className="config">
              <Value
                label="Manifold name"
                value={m.name}
                apply={(name) => name && change({ ...m, name })}
              />
              <Value
                label="Ports"
                numeric
                value={String(m.ports)}
                apply={(v) => {
                  const ports = Number(v)
                  if (!Number.isInteger(ports) || ports < 1 || ports > maxPorts)
                    return notify('Enter 1–' + maxPorts + ' ports.')
                  const next = { ...m, ports }
                  if (!validBody(next)) {
                    next.bodyLength = undefined
                    notify('Body length reset to fit the new ports.')
                  }
                  change(next)
                }}
              />
            </div>
            <div className="bank">
              {bank.map((p, i) => (
                <button
                  key={i}
                  title={p ? p.group.name + ' · Loop ' + (i + 1) : 'Available port ' + (i + 1)}
                  disabled={!p}
                  onClick={() => p && pick(p.group.id)}
                  style={p ? { background: color(p.group), color: 'white' } : {}}
                >
                  {i + 1}
                </button>
              ))}
            </div>
            <div className="pexFields">
              <Value
                label={'Port spacing (' + (units === 'ft' ? 'in' : 'mm') + ')'}
                numeric
                value={String(
                  +((m.portPitch ?? defaultPitch) * (units === 'ft' ? 1 : 25.4)).toFixed(4),
                )}
                apply={(v) => {
                  const portPitch = Number(v.replace(',', '.')) / (units === 'ft' ? 1 : 25.4)
                  if (!validPitch(portPitch))
                    return notify('Enter positive port spacing up to 48 in or 1219.2 mm.')
                  const next = { ...m, portPitch }
                  if (!validBody(next)) {
                    next.bodyLength = undefined
                    notify('Body length reset to fit the new spacing.')
                  }
                  change(next)
                }}
              />
              <small>Center to center for manual port routing. Verify before locking.</small>
            </div>
            <BodyFields m={m} units={units} change={change} notify={notify} />
            <FeedSettings m={m} props={props} />
            <div className="bankActions">
              <button title="Rotate manifold" onClick={() => change({ ...m, vertical: !m.vertical })}>
                <RotateCw size={16} />
                Rotate
              </button>
              <div className="spacer" />
              <button title="Delete manifold" onClick={remove}>
                <Trash2 size={16} />
                Delete
              </button>
            </div>
          </div>
        )}
      </section>
      <section>
        <details className="defaults" open={!ms.length && !groups.length}>
          <summary>
            <SlidersHorizontal size={16} />
            PEX defaults
            <ChevronDown size={16} />
          </summary>
          <PexFields value={pex} units={units} change={setDefaults} notify={notify} />
          <p>
            Use manufacturer limits. Size labels the tubing. Spacing and maximum length drive the
            estimate. Extra per end covers risers and slack.
          </p>
        </details>
        <small className="settingsSummary">
          {pex.size} PEX · {+(pex.spacing * (units === 'ft' ? 1 : 25.4)).toFixed(2)}{' '}
          {units === 'ft' ? 'in' : 'mm'} · {pipeLength(pex.limit, units)} max
        </small>
      </section>
      <WallSettings {...props} />
      <section>
        <div className="heading">
          <ArrowRightLeft />
          <h2>Group assignments</h2>
          <b>{groups.length}</b>
        </div>
        {!groups.length ? (
          <p>Create a heating group with the Group tool or from a room’s properties.</p>
        ) : (
          <>
            <button className="reportLink" onClick={props.report}>
              <Printer size={16} />
              Print &amp; materials
            </button>
            {groups.map((row) => (
              <GroupCard key={row.group.id} row={row} props={props} />
            ))}
            {incomplete.length > 0 ? (
              <p className="issue">
                {incomplete.length} {incomplete.length === 1 ? 'group needs' : 'groups need'} attention.
                Expand to review.
              </p>
            ) : (
              <div className="total">
                Estimated tubing<strong>{pipeLength(total, units)}</strong>
              </div>
            )}
            <p>
              {props.routes
                ? 'Totals use drawn floor runs, extra per end and supply and return paths to assigned manifolds. Open Routes to review the loop limits.'
                : 'Estimates use net area and planned supply and return paths. Open Routes to see the lines. Unassigned groups omit travel.'}
            </p>
          </>
        )}
      </section>
    </div>
  )
}
