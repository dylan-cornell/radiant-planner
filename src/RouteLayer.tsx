import { gridEntry } from './feeds.ts'
import { loopLabel } from './ports.ts'
import { leadPath } from './leadBends.ts'
import { color, loopInk } from './geometry.ts'
import type { Route } from './routes.ts'
import type { Point } from './model.ts'

export function RouteLayer({
  routes,
  c,
  focus,
  sheet = false,
  numbered = true,
  leadsOnly = false,
}: {
  routes: Route[]
  c: Point & { s: number }
  focus?: string
  sheet?: boolean
  numbered?: boolean
  leadsOnly?: boolean
}) {
  let index = 0
  const highlight =
    !!focus && routes.some((r) => r.row.group.id === focus || r.row.manifold?.id === focus)
  return (
    <g pointerEvents="none">
      {routes.map(({ row, loops, congested }) => {
        const { group, pex } = row
        const dim = highlight && group.id !== focus && row.manifold?.id !== focus
        if (sheet && dim) {
          index += loops.length
          return null
        }
        const pitch = (group.lock?.spacing ?? pex.spacing) * c.s
        const stroke = Math.min(pitch * 0.45, Math.max(1.15, Math.min(4, pitch * 0.19)))
        const radius = Math.min(pitch * 0.34, 4)
        return (
          <g key={group.id} opacity={dim ? 0.23 : 1}>
            {row.manifold?.feeds?.axis &&
              !!row.manifold.feeds.width &&
              (() => {
                const m = row.manifold,
                  r = m.feeds!,
                  horizontal = r.axis === 'x'
                const edge = (horizontal ? m.y : m.x) + (r.offset ?? 0) - r.width! / 2
                const a = Math.max(horizontal ? group.y : group.x, edge)
                const b = Math.min(horizontal ? group.y + group.h : group.x + group.w, edge + r.width!)
                return b > a ? (
                  <rect
                    data-corridor=""
                    x={c.x + (horizontal ? group.x : a) * c.s}
                    y={c.y + (horizontal ? a : group.y) * c.s}
                    width={(horizontal ? group.w : b - a) * c.s}
                    height={(horizontal ? b - a : group.h) * c.s}
                    fill="#4678cd14"
                    stroke="#436aa5"
                    strokeDasharray="5 3"
                  />
                ) : null
              })()}
            {loops.map((l, i) => {
              const n = ++index
              const label = loopLabel(row, l.port, n)
              const width = Math.max(18, label.length * 6 + 7)
              const ink = sheet
                ? loopInk(n)
                : l.over || l.tight
                  ? '#bd2936'
                  : row.colorLoops
                    ? loopInk(n)
                    : color(group)
              // A partial row can start with a very short jog behind the manifold.
              // Center sheet labels on a long pass, preferring the middle of the run.
              let x = c.x + c.s * l.start.x + l.direction.x * 14
              let y = c.y + c.s * l.start.y + l.direction.y * 14
              const m = row.manifold
              const nearMarker = (px: number, py: number) =>
                m && Math.abs(px - c.x - m.x * c.s) < 60 && Math.abs(py - c.y - m.y * c.s) < 56
              if (sheet || nearMarker(x, y)) {
                let best = -Infinity
                for (let j = 1; j < l.points.length; j++) {
                  const a = l.points[j - 1],
                    b = l.points[j]
                  const px = c.x + (c.s * (a.x + b.x)) / 2,
                    py = c.y + (c.s * (a.y + b.y)) / 2
                  const span = Math.hypot(a.x - b.x, a.y - b.y) * c.s
                  const score =
                    Math.min(span, 120) -
                    Math.abs(j / l.points.length - 0.5) * 20 -
                    (nearMarker(px, py) ? 150 : 0)
                  if (score > best) {
                    best = score
                    x = px
                    y = py
                  }
                }
              }
              return (
                <g key={i} data-loop={n} data-loop-label={label}>
                  {!leadsOnly && (
                    <>
                      <title>
                        {group.name} · Loop {label}
                        {l.over ? ' · Over limit' : ''}
                        {l.tight ? ' · Bend radius too small' : ''}
                      </title>
                      <path
                        d={l.d}
                        transform={`translate(${c.x} ${c.y}) scale(${c.s})`}
                        stroke={ink}
                        strokeWidth={stroke / c.s}
                        strokeLinecap="round"
                        fill="none"
                      />
                      {[l.start, l.end].map((p, j) => (
                        <circle
                          key={j}
                          cx={c.x + c.s * p.x}
                          cy={c.y + c.s * p.y}
                          r={radius}
                          fill={j ? '#2465d0' : '#e64d1d'}
                          stroke="white"
                          strokeWidth={radius * 0.36}
                        />
                      ))}
                      {numbered && (sheet || pitch > 4) && (
                        <g transform={`translate(${x} ${y}) scale(${sheet ? 1.45 : 1})`}>
                          <rect
                            x={-width / 2}
                            y="-9"
                            width={width}
                            height="18"
                            rx="9"
                            fill={ink}
                            stroke="white"
                            strokeWidth="1.6"
                          />
                          <text textAnchor="middle" y="3.5" fontWeight="650" fontSize="10" fill="white">
                            {label}
                          </text>
                        </g>
                      )}
                    </>
                  )}
                  {l.leads.map((path, j) => {
                    const d = l.curves
                      ? leadPath(l.curves[j])
                      : 'M' + path.map((p) => p.x + ',' + p.y).join(' ')
                    const entry =
                      m?.feeds?.integrated && focus === m.id && !sheet
                        ? gridEntry(path, !!j, m)
                        : undefined
                    const weight = Math.min(3.2, Math.max(0.8, Math.min(1.6, c.s * 1.45), pitch * 0.17))
                    return (
                      <g
                        key={j}
                        fill="none"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        transform={'translate(' + c.x + ' ' + c.y + ') scale(' + c.s + ')'}
                      >
                        {m?.feeds?.highlight !== false && congested?.has(path) && (
                          <path
                            data-congested=""
                            d={d}
                            vectorEffect="non-scaling-stroke"
                            stroke="#ff9d12"
                            strokeOpacity={0.68}
                            strokeWidth={weight + 5}
                          />
                        )}
                        <path
                          d={d}
                          vectorEffect="non-scaling-stroke"
                          stroke="white"
                          strokeWidth={weight + Math.min(1.1, c.s * 0.6)}
                          strokeDasharray={j ? '5 7' : undefined}
                        />
                        <path
                          data-lead={j ? 'return' : 'supply'}
                          d={d}
                          vectorEffect="non-scaling-stroke"
                          stroke={j ? '#175ac3' : '#dc410c'}
                          strokeWidth={weight}
                          strokeDasharray={j ? '5 7' : undefined}
                        />
                        {entry && (
                          <circle
                            data-transition=""
                            cx={entry.x}
                            cy={entry.y}
                            r={Math.min(3.5, pitch / 4) / c.s}
                            fill="white"
                            stroke="#107765"
                            strokeWidth={1.4 / c.s}
                          />
                        )}
                      </g>
                    )
                  })}
                </g>
              )
            })}
          </g>
        )
      })}
    </g>
  )
}
