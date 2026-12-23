import { useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  ChevronDown,
  Download,
  Droplets,
  Flame,
  Gauge,
  Printer,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import {
  heatFields,
  heatUnits,
  heatingCSV,
  method,
  scope,
  tubesUsed,
  type Dimension,
} from './heatDisplay.ts'
import { initialHeat, ranges, type HeatSettings, type RoomInput } from './heatSettings.ts'
import { measureFloor } from './heatFloor.ts'
import { heating } from './hydronics.ts'
import type { Plan, Units } from './model.ts'
import type { Route } from './routes.ts'
import './heat.css'

type Props = {
  plan: Plan
  routes?: Route[]
  units: Units
  save: (h: HeatSettings) => void
  close: () => void
  download: (name: string, data: string, type: string) => void
}

function Field({
  label,
  u,
  bounds,
  value,
  defaultValue,
  change,
}: {
  label: string
  u: Dimension
  bounds: [number, number]
  value?: number
  defaultValue?: number
  change: (v: number | undefined) => void
}) {
  const [raw, setRaw] = useState<string>()
  const [lo, hi] = bounds
  const display = (v: number) => u.number(v) || +u.convert(v).toPrecision(3)
  const min = Math.ceil(u.convert(lo) * 1e6 - 1e-7) / 1e6,
    max = Math.floor(u.convert(hi) * 1e6 + 1e-7) / 1e6
  return (
    <label>
      {label}
      <span>
        <input
          type="number"
          aria-label={label}
          step="any"
          required={defaultValue === undefined}
          min={min}
          max={max}
          placeholder={defaultValue === undefined ? undefined : String(u.number(defaultValue))}
          value={raw ?? (value === undefined ? '' : Math.min(max, Math.max(min, display(value))))}
          onChange={(e) => {
            const el = e.currentTarget
            setRaw(el.value)
            if (el.validity.valid)
              change(el.value === '' ? undefined : Math.min(hi, Math.max(lo, u.read(el.valueAsNumber))))
          }}
          onBlur={(e) => {
            if (e.currentTarget.validity.valid) setRaw(undefined)
          }}
        />
        <small>{u.unit}</small>
      </span>
      <em>
        Enter a value from {min} to {max}
      </em>
      <b className="hdPrint">{u.show(value ?? defaultValue!)}</b>
    </label>
  )
}
const tabs = ['Room loads', 'Flow & pump', 'Settings']
function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="hdFacts">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
export function HeatDesign({ plan, routes, units, close, download, save }: Props) {
  const [h, setHeat] = useState<HeatSettings>(() =>
    plan.heat
      ? { ...plan.heat, rooms: plan.heat.rooms.filter((i) => plan.rooms.some((r) => r.id === i.id)) }
      : initialHeat(),
  )
  const [tab, setTab] = useState(0)
  const [expanded, expand] = useState<string>()
  const form = useRef<HTMLFormElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const floor = useMemo(() => measureFloor(plan, routes), [plan, routes])
  const d = useMemo(() => heating(plan, routes, h, units, floor), [plan, routes, h, units, floor])
  const { area, flow, temp, load, pressure, speed, pitch, r, length, bore, flux } = heatUnits(units)
  const dirty = JSON.stringify(h) !== JSON.stringify(plan.heat ?? initialHeat())
  function valid() {
    return form.current!.reportValidity()
  }
  function cancel() {
    if (
      (!dirty && !form.current?.querySelector('input:invalid')) ||
      confirm('Discard your heating input changes?')
    )
      close()
  }
  function select(n: number) {
    if (!valid()) return
    setTab(n)
    scroll.current!.scrollTop = 0
  }
  const critical = d.loops.find((l) => l.path === d.worst)
  return createPortal(
    <div
      className="heatDesign"
      role="dialog"
      aria-modal="true"
      aria-label="Heat & flow"
      onKeyDown={(e) => {
        if (e.key === 'Escape') cancel()
      }}
    >
      <div className="hdTop">
        <button autoFocus aria-label="Close heat and flow" onClick={cancel}>
          <X />
        </button>
        <div>
          <strong>Heat &amp; flow</strong>
          <span>{plan.name}</span>
        </div>
        <button
          aria-label="Download heating CSV"
          title="Download heating CSV"
          onClick={() => {
            if (valid())
              download(plan.name + ' - heating.csv', heatingCSV(plan, h, d, units), 'text/csv')
          }}
        >
          <Download />
          <span>CSV</span>
        </button>
        <button
          aria-label="Print heating report"
          title="Print heating report"
          onClick={() => {
            if (valid()) window.print()
          }}
        >
          <Printer />
          <span>Print / PDF</span>
        </button>
        <button
          className="hdSave"
          onClick={() => {
            if (valid()) {
              if (dirty) save(h)
              close()
            }
          }}
        >
          <Check />
          {dirty ? 'Save & close' : 'Done'}
        </button>
      </div>
      <div className="hdTabs">
        {tabs.map((name, i) => (
          <button key={name} aria-pressed={tab === i} onClick={() => select(i)}>
            {i === 2 && <SlidersHorizontal size={16} />}
            {name}
          </button>
        ))}
      </div>
      <div className="hdScroll" ref={scroll}>
        <form
          ref={form}
          onSubmit={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
              e.preventDefault()
              e.target.blur()
            }
          }}
        >
          <h2 className="hdPrint">{plan.name} · Heat &amp; flow</h2>
          <div className="hdMetrics">
            <div>
              <Flame />
              Room demand<strong>{load.show(d.total)}</strong>
              <span>
                {d.rooms.length} room{d.rooms.length === 1 ? '' : 's'} · {temp.show(h.outdoor)} outside
              </span>
            </div>
            <div>
              <Droplets />
              Required flow<strong>{d.temperatureOK ? flow.show(d.flow) : '—'}</strong>
              <span>
                {temp.show(h.supply)} → {temp.show(h.back)}
              </span>
            </div>
            <div>
              <Gauge />
              Pump head<strong>{d.ready ? length.show(d.duty) : '—'}</strong>
              <span>
                {d.ready
                  ? pressure.show(d.pressure) + (h.extra ? ' differential' : ' · pipe only')
                  : 'Check inputs & routes'}
              </span>
            </div>
          </div>
          <div className="hdIntro">
            <span>
              {!plan.heat && !dirty ? 'Example inputs. ' : ''}Review the design temperatures, insulation
              and pipe sizes before using these estimates.
            </span>
            {tab !== 2 && (
              <button type="button" onClick={() => select(2)}>
                Review settings
              </button>
            )}
          </div>
          {d.issues.length > 0 && (
            <div className="hdWarn">
              <strong>Pump estimate unavailable</strong>
              {d.issues.map((s) => (
                <div key={s}>{s}</div>
              ))}
            </div>
          )}
          <div className="hdPane" data-active={tab === 0}>
            <h2>Room heat loss</h2>
            <p>
              Suggested spacing is the widest tested pitch that meets the load at these water
              temperatures. Adjust spacing in Piping and regenerate routes to compare.
            </p>
            {d.rooms.map((a) => {
              const id = a.room.id,
                open = id === expanded
              const input = h.rooms.find((i) => i.id === id) ?? { id }
              function field(
                k: Exclude<keyof RoomInput, 'id'>,
                label: string,
                u: Dimension,
                fallback: number,
              ) {
                return (
                  <Field
                    key={k}
                    label={label}
                    value={input[k]}
                    defaultValue={fallback}
                    u={u}
                    bounds={ranges[k]}
                    change={(v) => {
                      const room = { ...input, [k]: v }
                      const rest = h.rooms.filter((i) => i.id !== id)
                      setHeat({
                        ...h,
                        rooms: Object.entries(room).some(
                          ([key, val]) => key !== 'id' && val !== undefined,
                        )
                          ? [...rest, room]
                          : rest,
                      })
                    }}
                  />
                )
              }
              const parts: [string, number][] = [
                ['Walls', a.envelope],
                ['Openings', a.openings],
                ['Ceiling', a.roof],
                ['Slab edge', a.edge],
                ['Air exchange', a.airLoss],
              ]
              return (
                <article key={id}>
                  <div className="hdHeading">
                    <h3>{a.room.name}</h3>
                    <strong>{load.show(a.load)}</strong>
                    <small>{a.manual ? 'Entered' : 'Calculated'}</small>
                  </div>
                  <Facts
                    items={[
                      [a.active ? 'Grouped area' : 'Available area', area.show(a.area)],
                      ['Heat needed', a.area ? flux.show(a.flux) : '—'],
                      ['Surface needed', a.area ? temp.show(a.surface) : '—'],
                      ['Current pitch', a.actual.map(pitch.show).join(' / ') || '—'],
                      ['Suggested', a.suggested ? <strong>{pitch.show(a.suggested)}</strong> : '—'],
                      ['Potential output', a.active && d.temperatureOK ? load.show(a.capacity) : '—'],
                    ]}
                  />
                  {a.warnings.map((w) => (
                    <div className="hdWarn" key={w}>
                      {w}
                    </div>
                  ))}
                  <button
                    type="button"
                    className="hdMore"
                    aria-expanded={open}
                    onClick={() => {
                      if (valid()) expand(open ? undefined : id)
                    }}
                  >
                    Loss breakdown &amp; room inputs <ChevronDown size={16} />
                  </button>
                  <div className="hdDetail" data-active={open}>
                    <p>
                      {area.show(a.floor)} floor · {length.show(a.outside)} exposed perimeter ·{' '}
                      {area.show(a.net)} usable floor · {load.show(a.computed)} calculated
                    </p>
                    <div className="hdBar">
                      {parts.map(([name, v], i) => (
                        <i key={name} style={{ flex: v, background: colors[i] }} />
                      ))}
                    </div>
                    <div className="hdLegend">
                      {parts.map(([name, v], i) => (
                        <span key={name}>
                          <i style={{ background: colors[i] }} />
                          {name} <b>{load.show(v)}</b>
                        </span>
                      ))}
                    </div>
                    <p className="hdHelp">
                      Leave fields empty to use project values and measured openings. Enter a known room
                      load to replace the estimate.
                    </p>
                    <div className="hdFields">
                      {field('load', 'Design load', load, a.computed)}
                      {field('indoor', 'Indoors', temp, h.indoor)}
                      {field('height', 'Room height', length, h.height)}
                      {field('cover', 'Floor resistance', r, h.cover)}
                      {field('glassArea', 'Window area', area, a.glazing)}
                      {field('doorArea', 'Door area', area, a.doorArea)}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
          <div className="hdPane" data-active={tab === 1}>
            <h2>Circulator duty point</h2>
            {d.rooms.some((a) => a.warnings.length > 0) && (
              <div className="hdWarn">
                Review the room warnings. Flow targets use the full demand even when the floor may be
                unable to deliver it.
              </div>
            )}
            {d.ready && critical && (
              <article>
                <h3>
                  {flow.show(d.flow)} at {length.show(d.duty)} of head
                </h3>
                <p>
                  Choose a circulator whose curve covers this point with all circuits open. Loop{' '}
                  {critical.port || critical.label} on {critical.ref} has the highest loss.
                </p>
                <Facts
                  items={[
                    ['Critical loop', length.show(critical.head)],
                    ['Branch pair', length.show(d.worst - critical.head)],
                    ['Common pipe', length.show(d.shared)],
                    ['Equipment', length.show(h.extra)],
                  ]}
                />
              </article>
            )}
            <p>
              {plan.boiler
                ? 'Branch pairs include both drawn boiler lines.'
                : 'No boiler branches drawn. Include undrawn supply and return piping in Settings.'}
            </p>
            {d.notes.map((n) => (
              <div className="hdWarn" key={n}>
                {n}
              </div>
            ))}
            {d.loops.length > 0 && (
              <>
                <h2>Manifold balancing</h2>
                <p>
                  Set each flow meter to its target, then recheck all ports. Balance head is the extra
                  resistance needed to match the highest-loss path. Use the valve chart to convert it to
                  a setting.
                </p>
                {d.banks.map((b) => (
                  <article key={b.id}>
                    <div className="hdHeading">
                      <h3>
                        {b.ref}
                        {b.name !== b.ref && ' · ' + b.name}
                      </h3>
                      <strong>{d.ready ? flow.show(b.flow) : '—'}</strong>
                    </div>
                    <p>
                      {length.show(b.metres)} branch pair{' '}
                      {d.ready && ' · ' + length.show(b.branch) + ' branch head'}
                    </p>
                    <table>
                      <thead>
                        <tr>
                          {columns.map((c) => (
                            <th key={c}>{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {d.loops
                          .filter((l) => l.bank === b.id)
                          .sort((a, b) => (a.port ?? 0) - (b.port ?? 0))
                          .map((l) => (
                            <tr key={l.number}>
                              {[
                                l.port ?? '—',
                                <>
                                  {l.port || l.label} · {l.group}
                                  <small>
                                    {l.size} · {length.show(l.metres)}
                                  </small>
                                </>,
                                load.show(l.load),
                                d.ready ? <strong>{flow.show(l.flow)}</strong> : '—',
                                d.ready ? speed.show(l.velocity) : '—',
                                d.ready ? pressure.show(l.pressure) : '—',
                                d.ready ? length.show(l.head) : '—',
                                d.ready && l.flow ? length.show(l.trim) : '—',
                              ].map((v, i) => (
                                <td key={i} data-label={columns[i]}>
                                  {v}
                                </td>
                              ))}
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </article>
                ))}
                <p>
                  Room loads are split by grouped area, then by floor tubing length within each room.
                  Both leads and end allowances count toward pressure loss.
                </p>
              </>
            )}
          </div>
          <div className="hdPane" data-active={tab === 2}>
            <h2>Project settings</h2>
            {heatFields(units).map((s) => (
              <article key={s.title}>
                <h3>{s.title}</h3>
                <p>{s.hint}</p>
                <div className="hdFields">
                  {s.fields.map(([key, label, u]) => (
                    <Field
                      key={key}
                      label={label}
                      u={u}
                      value={h[key]}
                      bounds={ranges[key]}
                      change={(v) => setHeat({ ...h, [key]: v! })}
                    />
                  ))}
                </div>
              </article>
            ))}
            <article>
              <h3>PEX inside diameters</h3>
              <p>Check the bore against the tubing data sheet. Smaller bores increase pressure loss.</p>
              <div className="hdFields">
                {tubesUsed(plan, h).map((t) => (
                  <Field
                    key={t.size}
                    label={t.size + ' PEX'}
                    u={bore}
                    value={t.id}
                    bounds={[3, t.od - 0.001]}
                    change={(v) =>
                      setHeat({
                        ...h,
                        bores: [...h.bores.filter((b) => b.size !== t.size), { size: t.size, id: v! }],
                      })
                    }
                  />
                ))}
              </div>
            </article>
          </div>
          <div className="hdFoot">
            {scope} {method}
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}
const colors = ['#15756b', '#e36531', '#4c7abc', '#c99735', '#8162a8']
const columns = [
  'Port',
  'Loop · group',
  'Load',
  'Target',
  'Velocity',
  'Drop',
  'Loop head',
  'Balance head',
]
