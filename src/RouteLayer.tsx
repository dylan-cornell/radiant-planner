import { color, palette } from './geometry.ts'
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
      {routes.map(({ row, loops }) => {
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
              const ink =
                l.over || l.tight
                  ? '#bd2936'
                  : row.colorLoops
                    ? palette[(n - 1) % palette.length]
                    : color(group)
              const offset = sheet
                ? (Math.hypot(l.points[1].x - l.start.x, l.points[1].y - l.start.y) * c.s) / 2
                : 14
              const x = c.x + c.s * l.start.x + l.direction.x * offset,
                y = c.y + c.s * l.start.y + l.direction.y * offset
              return (
                <g key={i} data-loop={n}>
                  {!leadsOnly && (
                    <>
                      <title>
                        {group.name} · Loop {sheet ? n : i + 1}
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
                          <circle r="9" fill={ink} stroke="white" strokeWidth="1.6" />
                          <text
                            textAnchor="middle"
                            y="3.5"
                            fontWeight="650"
                            fontSize={n > 99 ? 8 : 10}
                            fill="white"
                          >
                            {n}
                          </text>
                        </g>
                      )}
                    </>
                  )}
                  {l.leads.map((path, j) => {
                    const points = path.map((p) => c.x + c.s * p.x + ',' + (c.y + c.s * p.y)).join(' ')
                    const weight = Math.min(3.2, Math.max(0.8, Math.min(1.6, c.s * 1.45), pitch * 0.17))
                    return (
                      <g key={j} fill="none" strokeLinejoin="round" strokeLinecap="round">
                        <polyline
                          points={points}
                          stroke="white"
                          strokeWidth={weight + Math.min(1.1, c.s * 0.6)}
                          strokeDasharray={j ? '5 7' : undefined}
                        />
                        <polyline
                          data-lead={j ? 'return' : 'supply'}
                          points={points}
                          stroke={j ? '#175ac3' : '#dc410c'}
                          strokeWidth={weight}
                          strokeDasharray={j ? '5 7' : undefined}
                        />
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
