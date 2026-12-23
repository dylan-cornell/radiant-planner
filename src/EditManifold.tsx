import type { Manifold } from './piping.ts'
import { ManifoldBody } from './ManifoldBody.tsx'
import { defaultPitch, portPoint, portOffset, manifoldSize } from './ports.ts'

export function EditManifold({
  m,
  port,
  refName,
  scale,
  connected,
  interactive,
  bank,
  hover,
  connect,
  approach,
}: {
  m: Manifold
  port: number
  refName: string
  scale: number
  connected: boolean
  interactive: boolean
  bank: ReadonlyMap<number, { reserved: boolean }>
  hover?: number
  connect: (port: number) => void
  approach: { x: number; y: number }
}) {
  const { depth, radius } = manifoldSize(m)
  const pitch = (m.portPitch ?? defaultPitch) * scale
  const wide = pitch >= 22
  const p = portPoint(m, port)
  const side = m.vertical ? (approach.x > m.x ? -1 : 1) : approach.y > m.y ? -1 : 1
  const offset = (depth * scale) / 2
  const font = Math.min(14 / scale, radius * 1.22)
  return (
    <g
      transform={`translate(${m.x} ${m.y})`}
      pointerEvents="none"
      aria-label={refName + ' ' + m.name + ', port ' + port}
    >
      <ManifoldBody m={m} name={refName}>
        {Array.from({ length: m.ports }, (_, i) => {
          const n = i + 1
          const selected = n === port
          const occupied = bank.get(n)
          const reserved = occupied?.reserved
          const enabled = interactive && (selected || wide)
          return (
            <g
              key={n}
              data-port={n}
              data-state={selected ? 'selected' : reserved ? 'reserved' : occupied ? 'swap' : 'free'}
              transform={`translate(${portOffset(m, n)} 0)${m.vertical ? ' rotate(-90)' : ''}`}
              pointerEvents={enabled ? 'all' : 'none'}
              cursor={selected ? 'grab' : reserved ? 'not-allowed' : 'pointer'}
              role={enabled && !reserved ? 'button' : undefined}
              aria-label={selected ? 'Connect both leads to port ' + n : undefined}
              tabIndex={enabled && !reserved ? 0 : undefined}
              onKeyDown={(e) => {
                if (enabled && !reserved && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault()
                  connect(n)
                }
              }}
            >
              <title>
                {selected
                  ? connected
                    ? 'Drag from port ' + n + ' to another port'
                    : 'Tap to connect both leads to port ' + n
                  : reserved
                    ? 'Reserved'
                    : occupied
                      ? 'Swap with loop ' + n
                      : 'Move to port ' + n}
              </title>
              <circle
                data-target={selected ? n : undefined}
                r={radius}
                strokeWidth={radius * 0.14}
                stroke={
                  selected
                    ? connected
                      ? '#8ae2cd'
                      : '#f07640'
                    : reserved
                      ? '#8494a5'
                      : occupied
                        ? '#b0c5d9'
                        : '#72e6ce'
                }
                strokeDasharray={
                  !selected && !occupied ? radius * 0.37 + ' ' + radius * 0.27 : undefined
                }
                fill={
                  selected
                    ? connected
                      ? '#087d70'
                      : '#fff2d8'
                    : hover === n
                      ? '#b74b15'
                      : reserved
                        ? '#5c6672'
                        : occupied
                          ? '#36546c'
                          : '#133747'
                }
              />
              {wide && (
                <text
                  y={font * 0.34}
                  fontSize={font}
                  textAnchor="middle"
                  fontWeight={selected ? '700' : '550'}
                  fill={selected && !connected ? '#953513' : 'white'}
                >
                  {n}
                </text>
              )}
            </g>
          )
        })}
        {!connected && (p.x !== m.x || p.y !== m.y) && (
          <circle
            data-center=""
            r={radius * 0.45}
            fill="#192638"
            stroke="white"
            strokeWidth={radius * 0.13}
            pointerEvents={interactive ? 'all' : 'none'}
            cursor="grab"
          >
            <title>Drag to port {port}</title>
          </circle>
        )}
      </ManifoldBody>
      {!wide && (
        <g transform={`translate(${p.x - m.x} ${p.y - m.y}) scale(${1 / scale})`}>
          <path
            d={m.vertical ? `M${side * offset} 0h${side * 7}` : `M0 ${side * offset}v${side * 7}`}
            stroke="#21354a"
            strokeWidth="1.5"
          />
          <g
            transform={
              m.vertical
                ? `translate(${side * (offset + 40)} 0)`
                : `translate(0 ${side * (offset + 18)})`
            }
          >
            <rect x="-33" y="-11" width="66" height="22" rx="6" fill="#21354a" stroke="white" />
            <text y="4" textAnchor="middle" fontWeight="700" fontSize="12" fill="white">
              {refName} · P{port}
            </text>
          </g>
        </g>
      )}
    </g>
  )
}
