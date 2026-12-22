import type { PointerEvent } from 'react'
import type { Mains } from './boiler.ts'
import type { Point } from './model.ts'

type Props = {
  mains?: Mains
  c: Point & { s: number }
  down?: (e: PointerEvent) => void
  preview?: Point
  only?: string
  compact?: boolean
  active?: boolean
}
export function BoilerLayer({ mains, c, down, preview, only, compact, active }: Props) {
  if (!mains) return null
  const b = preview ?? mains.boiler
  const project = (p: Point) => [c.x + p.x * c.s, c.y + p.y * c.s].join(',')
  const width = Math.min(compact ? 1.6 : 3.6, Math.max(0.8, mains.boiler.spacing * c.s * 0.65))
  return (
    <>
      <g pointerEvents="none" opacity={preview ? 0.35 : 1}>
        {mains.branches.map(({ id, ref, pair }) =>
          !pair || (only && only !== id) ? null : (
            <g key={id} data-main={ref}>
              {pair.masks.map((q, i) => (
                <rect
                  key={i}
                  x={q.x * c.s + c.x}
                  y={q.y * c.s + c.y}
                  width={q.w * c.s}
                  height={q.h * c.s}
                  fill="#f7b236"
                  fillOpacity=".27"
                  stroke="#a56609"
                  strokeWidth=".8"
                  strokeDasharray="3 3"
                />
              ))}
              {[pair.supply[0], pair.back.at(-1)!].map((p, i) => (
                <polyline
                  key={'tap' + i}
                  points={[mains.boiler, p].map(project).join(' ')}
                  stroke="#893810"
                  strokeWidth={width + 1}
                />
              ))}
              {[pair.supply, pair.back].map((ps, i) => (
                <polyline
                  key={i}
                  data-main-flow={i ? 'return' : 'supply'}
                  points={ps.map(project).join(' ')}
                  fill="none"
                  strokeWidth={width}
                  stroke={i ? '#144fbd' : '#c22f12'}
                  strokeLinejoin="round"
                />
              ))}
            </g>
          ),
        )}
      </g>
      <g
        data-boiler=""
        transform={'translate(' + project(b) + ') scale(' + (compact ? 0.64 : 1) + ')'}
        pointerEvents={down ? 'auto' : 'none'}
        onPointerDown={down}
        style={{ cursor: down ? 'move' : 'inherit' }}
      >
        <title>
          Boiler · {mains.branches.filter((t) => t.pair).length} of {mains.branches.length} manifolds
          connected
        </title>
        <rect x="-20" y="-20" width="40" height="40" fill="transparent" />
        <rect
          x="-16"
          y="-16"
          width="32"
          height="32"
          rx="8"
          fill="#893810"
          stroke={active ? '#ff922b' : 'white'}
          strokeWidth={active ? 3 : 2}
        />
        <text x="0" y="5.5" fontSize="16" fontWeight="750" textAnchor="middle" fill="white">
          B
        </text>
        {mains.warnings.length > 0 && (
          <g>
            <circle cx="14" cy="-14" r="9" fill="#ba263a" stroke="white" strokeWidth="1.5" />
            <text x="14" y="-10" fill="white" textAnchor="middle" fontWeight="700" fontSize="12">
              !
            </text>
          </g>
        )}
      </g>
    </>
  )
}
