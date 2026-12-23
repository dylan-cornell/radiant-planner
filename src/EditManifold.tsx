import type { Manifold } from './piping.ts'
import { defaultPitch, portPoint } from './ports.ts'

export function EditManifold({
  m,
  port,
  refName,
  scale,
  connected,
  interactive,
  connect,
  approach,
}: {
  m: Manifold
  port: number
  refName: string
  scale: number
  connected: boolean
  interactive: boolean
  connect: () => void
  approach: { x: number; y: number }
}) {
  const pitch = (m.portPitch ?? defaultPitch) * scale
  const wide = pitch >= 22
  const p = portPoint(m, port)
  const along = (i: number) => (i - (m.ports + 1) / 2) * pitch
  const half = Math.max(15, ((m.ports - 1) * pitch) / 2 + (wide ? 13 : 5))
  const radius = wide ? 10 : 4
  const side = m.vertical ? (approach.x > m.x ? -1 : 1) : approach.y > m.y ? -1 : 1
  const dx = (p.x - m.x) * scale,
    dy = (p.y - m.y) * scale
  return (
    <g
      data-manifold={refName}
      aria-label={refName + ' ' + m.name + ', port ' + port}
      transform={`translate(${m.x} ${m.y}) scale(${1 / scale})`}
      pointerEvents="none"
    >
      <g transform={m.vertical ? 'rotate(90)' : undefined}>
        <rect
          x={-half}
          width={2 * half}
          y={wide ? -12 : -6}
          height={wide ? 24 : 12}
          rx="5"
          fill="#1e3349"
          stroke="white"
          strokeWidth="1.5"
        />
        <path d={`M${-half + 3} ${wide ? -10 : -4}h${2 * half - 6}`} stroke="#ff713a" strokeWidth="2" />
        <path d={`M${-half + 3} ${wide ? 10 : 4}h${2 * half - 6}`} stroke="#5fa4ff" strokeWidth="2" />
        {Array.from({ length: m.ports }, (_, i) => i + 1).map((n) => (
          <g
            key={n}
            data-port={n}
            transform={`translate(${along(n)} 0)${m.vertical ? ' rotate(-90)' : ''}`}
          >
            {n !== port &&
              (wide ? (
                <text textAnchor="middle" y="4" fill="white" fontSize="11">
                  {n}
                </text>
              ) : (
                <circle r={Math.min(2, pitch * 0.36)} fill="white" />
              ))}
          </g>
        ))}
      </g>
      <g
        transform={`translate(${dx} ${dy})`}
        textAnchor="middle"
        fontWeight="700"
        fontSize="12"
        role={interactive ? 'button' : undefined}
        aria-label={interactive ? 'Connect both leads to port ' + port : undefined}
        tabIndex={interactive ? 0 : undefined}
        onKeyDown={(e) => {
          if (interactive && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            connect()
          }
        }}
      >
        <title>
          {connected ? 'Connected to port ' + port : 'Tap to connect both leads to port ' + port}
        </title>
        {!wide && (
          <>
            <path
              d={m.vertical ? 'M0 0h' + 17 * side : 'M0 0v' + 16 * side}
              stroke="#21354a"
              strokeWidth="2"
            />
            <g
              transform={
                m.vertical ? 'translate(' + 49 * side + ' 0)' : 'translate(0 ' + 26 * side + ')'
              }
            >
              <rect x="-33" y="-11" width="66" height="22" rx="6" fill="#21354a" stroke="white" />
              <text fill="white" y="4">
                {refName} · P{port}
              </text>
            </g>
          </>
        )}
        <circle
          data-target={port}
          pointerEvents={interactive ? 'all' : 'none'}
          cursor="pointer"
          r={radius}
          stroke={connected ? '#087d70' : '#c24a10'}
          strokeWidth="2.5"
          fill={connected ? '#087d70' : '#fff2d8'}
        />
        {wide && (
          <text y="4" fill={connected ? 'white' : '#953513'}>
            {port}
          </text>
        )}
      </g>
      {!connected && (dx !== 0 || dy !== 0) && (
        <circle
          data-center=""
          cx="0"
          cy="0"
          r={wide ? 6 : 3}
          fill="#192638"
          stroke="white"
          strokeWidth="2"
          pointerEvents={interactive ? 'all' : 'none'}
          cursor="grab"
        >
          <title>Drag to port {port}</title>
        </circle>
      )}
    </g>
  )
}
