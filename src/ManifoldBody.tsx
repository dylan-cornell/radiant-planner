import type { ReactNode } from 'react'
import type { Manifold } from './piping.ts'
import { manifoldSize, portOffset } from './ports.ts'

// Draw the header in inches around the existing bank center. Only the parent
// view converts inches to screen units. Labels and hit areas live outside it.
export function ManifoldBody({
  m,
  scale = 1,
  focus,
  children,
  fillPort,
  name,
}: {
  m: Manifold
  scale?: number
  focus?: boolean
  children?: ReactNode
  fillPort?: (port: number) => string
  name?: string
}) {
  const { length, depth, radius } = manifoldSize(m)
  const inset = Math.min(length, depth) * 0.08
  return (
    <g data-manifold={name} transform={'scale(' + scale + ')' + (m.vertical ? ' rotate(90)' : '')}>
      <rect
        data-manifold-body=""
        x={-length / 2}
        y={-depth / 2}
        width={length}
        height={depth}
        rx={inset * 1.65}
        fill={focus ? '#ed581f' : '#1d3047'}
      />
      {focus && (
        <rect
          x={-length / 2 + inset}
          y={-depth / 2 + inset}
          width={length - 2 * inset}
          height={depth - 2 * inset}
          rx={inset}
          fill="#1d3047"
        />
      )}
      {[-1, 1].map((sign) => (
        <line
          key={sign}
          x1={-length / 2 + 2.2 * inset}
          x2={length / 2 - 2.2 * inset}
          y1={sign * depth * 0.325}
          y2={sign * depth * 0.325}
          stroke={sign < 0 ? '#ff805e' : '#6abaff'}
          strokeWidth={inset * 1.12}
          strokeLinecap="round"
        />
      ))}
      {children ??
        Array.from({ length: m.ports }, (_, i) => (
          <circle
            key={i}
            data-outlet={i + 1}
            cx={portOffset(m, i + 1)}
            cy={0}
            r={radius * 0.8}
            fill={fillPort?.(i + 1) ?? '#70819a'}
            stroke="#fff"
            strokeWidth={radius * 0.17}
          />
        ))}
    </g>
  )
}

export function ManifoldMark({
  m,
  scale,
  caption,
  focus,
  fillPort,
  name,
}: {
  m: Manifold
  scale: number
  caption?: string
  focus?: boolean
  fillPort?: (port: number) => string
  name?: string
}) {
  const { length, depth } = manifoldSize(m)
  return (
    <>
      <ManifoldBody m={m} scale={scale} focus={focus} fillPort={fillPort} name={name} />
      {caption && (
        <text
          y={((m.vertical ? length : depth) * scale) / 2 + 14}
          textAnchor="middle"
          fill="#1d3047"
          fontSize="12"
          fontWeight="700"
          stroke="white"
          strokeWidth="3.5"
          paintOrder="stroke"
        >
          {caption}
        </text>
      )}
    </>
  )
}
