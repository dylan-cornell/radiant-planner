import { BoilerLayer } from './BoilerLayer.tsx'
import { boilerLines } from './boiler.ts'
import { pipeLength } from './piping.ts'
import { generateRoutes } from './routes.ts'
import type { Route } from './routes.ts'
import { RouteLayer } from './RouteLayer.tsx'
import { useMemo, useState } from 'react'
import { Check, TriangleAlert } from 'lucide-react'
import { area, bounds } from './model.ts'
import type { Plan, Room, Units, Point } from './model.ts'
import { color, vertices, labelPoint, clearancePaths } from './geometry.ts'
import { suggestGroups } from './grouping.ts'

export function Diagram({
  plan,
  added,
  routes,
  focus,
  gaps,
}: {
  plan: Plan
  added: Room[]
  routes?: Route[]
  focus?: string
  gaps?: Point[][]
}) {
  const ms = plan.manifolds ?? []
  const focusRoute = routes?.find((r) => r.row.group.id === focus)
  const markers = ms.map((m) => ({ ...m, openings: [], w: 0, h: 0 }))
  const b = focusRoute
    ? bounds([
        focusRoute.row.group,
        ...markers.filter((m) => m.id === focusRoute.row.manifold?.id),
        ...focusRoute.loops.flatMap((l) =>
          l.leads.flat().map((p) => ({ ...p, id: '', name: '', w: 0, h: 0, openings: [] })),
        ),
      ])
    : bounds([...plan.rooms, ...markers])
  const zones = plan.zones ?? []
  const exclusions = zones.filter((g) => g.kind === 'keepout')
  const scale = Math.min(452 / b.w, 180 / b.h)
  const x = (n: number) => (n - b.x - b.w / 2) * scale + 238
  const y = (n: number) => (n - b.y - b.h / 2) * scale + 102
  const points = (room: Room) =>
    vertices(room)
      .map((p) => x(p.x) + ',' + y(p.y))
      .join(' ')
  return (
    <svg
      className="groupDiagram"
      viewBox="0 0 476 204"
      role="img"
      aria-label={routes ? 'Preview of floor routes' : 'Proposed groups numbered on the floor plan'}
    >
      <defs>
        <pattern id="previewHatch" width="6" height="6" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill="#ffe7e7" />
          <path d="M0 6L6 0" stroke="#bb3344" strokeWidth="1.5" />
        </pattern>
      </defs>
      {plan.rooms.map((r) => (
        <polygon key={r.id} points={points(r)} stroke="#283548" strokeWidth="3" fill="white" />
      ))}
      {zones
        .filter((g) => g.kind === 'group')
        .map((g) => {
          const isNew = (!!routes && !added.length) || added.includes(g)
          return (
            <polygon
              key={g.id}
              points={points(g)}
              strokeWidth="1.8"
              stroke={isNew ? color(g) : '#748295'}
              fill={isNew ? color(g) : '#748295'}
              fillOpacity={routes?.length && !added.length ? 0.05 : isNew ? 0.24 : 0.14}
              strokeDasharray={isNew ? undefined : '4 3'}
            />
          )
        })}
      {exclusions.map((r) => (
        <g key={r.id}>
          {r.clearance
            ? clearancePaths(r).map((pts, i) => (
                <polygon
                  key={i}
                  points={pts.map((p) => x(p.x) + ',' + y(p.y)).join(' ')}
                  fill="#c83b491f"
                  stroke="#c83b49"
                  strokeDasharray="3 3"
                />
              ))
            : null}
          <polygon points={points(r)} fill="url(#previewHatch)" stroke="#c83b49" />
        </g>
      ))}
      {gaps?.length ? (
        <path
          data-gaps=""
          fill="#f5a312"
          fillOpacity=".9"
          fillRule="evenodd"
          d={gaps.map((ring) => 'M' + ring.map((p) => x(p.x) + ',' + y(p.y)).join(' ') + 'Z').join(' ')}
        />
      ) : null}
      {routes && (
        <RouteLayer
          routes={routes}
          c={{ x: x(0), y: y(0), s: scale }}
          focus={focus}
          numbered={false}
          leadsOnly={!!added.length}
        />
      )}
      <BoilerLayer mains={boilerLines(plan)} c={{ x: x(0), y: y(0), s: scale }} compact />
      {added.map((g, i) => {
        const p = labelPoint(g, exclusions)
        if (!p || Math.min(g.w, g.h) * scale < 19) return null
        return (
          <g key={g.id} transform={'translate(' + x(p.x) + ' ' + y(p.y) + ')'}>
            <circle r="10" fill={color(g)} />
            <text textAnchor="middle" y="4" fontSize="11" fontWeight="600" fill="white">
              {i + 1}
            </text>
          </g>
        )
      })}
      {ms.map((m, i) => (
        <g key={m.id} transform={'translate(' + x(m.x) + ' ' + y(m.y) + ')'}>
          <rect x="-12" y="-8" width="24" height="16" rx="4" fill="#192c47" stroke="white" />
          <text textAnchor="middle" y="3.5" fill="white" fontSize="10" fontWeight="600">
            M{i + 1}
          </text>
        </g>
      ))}
    </svg>
  )
}

export function GroupPreview({
  plan,
  units,
  apply,
  cancel,
}: {
  plan: Plan
  units: Units
  apply: (next: Plan, firstId: string) => void
  cancel: () => void
}) {
  const [contact, setContact] = useState(plan.requireContact !== false)
  const strict = contact && !!plan.manifolds?.length
  const [replace, setReplace] = useState(false)
  const [split, setSplit] = useState(!!plan.manifolds?.length)
  const count = plan.zones?.filter((r) => r.kind === 'group' && !r.lock).length ?? 0
  const result = useMemo(() => {
    try {
      return suggestGroups({ ...plan, requireContact: contact }, { replace, split })
    } catch (error) {
      return error instanceof Error ? error : new Error('Could not generate these groups.')
    }
  }, [plan, replace, split, contact])
  const preview = result instanceof Error ? undefined : result
  const routes = useMemo(
    () =>
      preview && plan.manifolds?.length && preview.added.length
        ? generateRoutes(preview.circuits, preview.proposed.zones ?? [], plan.routing ?? 'spiral')
        : undefined,
    [preview, plan],
  )
  const added = preview?.added ?? []
  const rows = preview?.circuits.groups.filter((row) => added.includes(row.group)) ?? []
  const warnings =
    plan.manifolds?.length &&
    (preview?.circuits.groups.some((r) => r.warning) ||
      routes?.some((r) => r.loops.some((l) => l.blocked)))
  const contactFailure =
    strict &&
    preview?.circuits.groups.find((r) => r.contactError || (!r.manifold && added.includes(r.group)))
  const multi = split && rows.some((row) => row.count !== 1)
  const remaining = preview?.stats.remaining ?? 0
  return (
    <div className="groupPreview">
      {plan.manifolds?.length ? (
        <label className="groupChoice">
          <input type="checkbox" checked={contact} onChange={(e) => setContact(e.target.checked)} />
          Groups must touch their manifold
        </label>
      ) : null}
      <p>
        {strict
          ? 'Each group must include its manifold center, on the boundary or inside. Groups may span adjacent rooms.'
          : plan.manifolds?.length
            ? 'Follow room outlines and allow connections across groups.'
            : 'Place a manifold first to generate groups around it. Without one, groups are drafts by room.'}
      </p>
      <label className="groupChoice">
        <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} />
        Split large areas by estimated loop length
      </label>
      {split && (
        <p>
          Targets one loop per group using PEX defaults
          {plan.manifolds?.length
            ? ' and both paths to the manifold.'
            : '. Add a manifold to include travel.'}
        </p>
      )}
      {plan.zones?.some((r) => r.lock) && (
        <p>Locked groups and their routes stay in place. Unlock in Routes to replace them.</p>
      )}
      {count > 0 && (
        <>
          <label className="groupChoice">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
            Replace existing groups ({count})
          </label>
          <p className={replace ? 'issue' : ''}>
            {replace
              ? 'Applying removes unlocked groups, their PEX overrides and port assignments.'
              : 'Existing groups stay in place, shown in gray. Only uncovered areas will be filled.'}
          </p>
        </>
      )}
      {result instanceof Error && <p className="issue">{result.message}</p>}
      {preview && (
        <>
          <Diagram plan={preview.proposed} added={added} routes={routes} />
          {added.length > 0 ? (
            <>
              <div className="groupTable">
                {rows.map(({ group, count, manifold }, i) => {
                  const route = routes?.find((r) => r.row.group === group)
                  const travel = route?.loops.reduce((sum, l) => sum + l.travel, 0)
                  return (
                    <div className="proposal" key={group.id}>
                      <b style={{ background: color(group) }}>{i + 1}</b>
                      <span title={group.name}>
                        {group.name}
                        {routes && (
                          <small className="groupTravel">
                            {manifold && travel !== undefined && !route?.loops.some((l) => l.blocked)
                              ? 'M' +
                                (plan.manifolds!.indexOf(manifold) + 1) +
                                ' · ' +
                                pipeLength(travel, units) +
                                ' leads'
                              : 'Check connection'}
                          </small>
                        )}
                      </span>
                      <small>{area(preview.stats.usable.get(group.id) ?? 0, units)}</small>
                      <small>
                        {count ? '~' + count + (count === 1 ? ' loop' : ' loops') : 'Check limit'}
                      </small>
                    </div>
                  )
                })}
              </div>
              {multi && (
                <p className="issue">
                  Some areas could not be split into single-loop groups. Review them in Piping.
                </p>
              )}
              {warnings && !contactFailure ? (
                <p className="issue">
                  <TriangleAlert size={15} /> Check paths, available ports and assignments in Piping.
                </p>
              ) : null}
            </>
          ) : (
            !remaining && (
              <p>
                {preview.stats.available < 0.001
                  ? 'No usable floor remains after keep-outs.'
                  : 'All available floor area already belongs to groups.'}
              </p>
            )
          )}
          {contactFailure && (
            <p className="issue" role="alert">
              <strong>{contactFailure.group.name}</strong> · {contactFailure.warning}{' '}
              {count && !replace ? 'Select Replace existing groups to redraw their boundaries.' : ''}
            </p>
          )}
          {remaining > 0.01 && (
            <p className="issue">
              {area(remaining, units)} remains uncovered.{' '}
              {strict
                ? 'Place a manifold in each uncovered section, clear of keep-outs, or adjust the existing groups.'
                : 'Review narrow gaps or complex edges on the plan.'}
            </p>
          )}
        </>
      )}
      <div className="groupActions">
        <button onClick={cancel}>Cancel</button>
        <button
          className="primary"
          disabled={!added.length || !!contactFailure}
          onClick={() => preview && added.length && apply(preview.proposed, added[0].id)}
        >
          <Check size={16} />
          {replace ? 'Replace with' : 'Apply'} {added.length} {added.length === 1 ? 'group' : 'groups'}
        </button>
      </div>
    </div>
  )
}
