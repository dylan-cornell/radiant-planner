import { validBoiler, type Boiler } from './boiler.ts'
import type { Route } from './routes.ts'
import { useEffect, useRef } from 'react'
import {
  ArrowRightLeft,
  ChevronDown,
  Plus,
  Printer,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { requiresContact, touches } from './connections.ts'
import { color } from './geometry.ts'
import { defaults, pipeLength, sizes, validPex, maxPorts } from './piping.ts'
import type { Assignment, CircuitPlan, Manifold, Pex, Schedule } from './piping.ts'
import type { Plan, Room, Units } from './model.ts'

type PanelProps = {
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
  setContact: (v: boolean) => void
  setDefaults: (p: Pex) => void
  change: (m: Manifold) => void
  assign: (group: Room, data: Assignment) => void
}

function Value({
  value,
  label,
  apply,
  numeric = false,
}: {
  value: string
  label: string
  apply: (s: string) => void
  numeric?: boolean
}) {
  return (
    <label>
      {label}
      <input
        key={value}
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
      {number('radius', 'Min. floor bend radius')}
      <small>Use the PEX manufacturer’s minimum. Zero disables the check.</small>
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
          {group.lock && 'Locked · '}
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
                    Loop {i + 1}
                    <select
                      aria-label={'Loop ' + (i + 1) + ' port'}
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
                  change({ ...m, ports })
                }}
              />
            </div>
            <div className="bank">
              {bank.map((p, i) => (
                <button
                  key={i}
                  title={p ? p.group.name + ' · Loop ' + (p.loop + 1) : 'Available port ' + (i + 1)}
                  disabled={!p}
                  onClick={() => p && pick(p.group.id)}
                  style={p ? { background: color(p.group), color: 'white' } : {}}
                >
                  {i + 1}
                </button>
              ))}
            </div>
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
