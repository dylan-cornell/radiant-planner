import type { Manifold } from './piping.ts'
import type { Point } from './model.ts'
import type { RunPath } from './manual.ts'

// The two headers are stacked in plan view. Both leads terminate at the
// same projected port pair, numbered left to right or top to bottom.
export const defaultPitch = 2
export const validPitch = (v: number) => Number.isFinite(v) && v > 0 && v <= 48
export function portPoint(m: Manifold, port: number): Point {
  const d = (port - (m.ports + 1) / 2) * (m.portPitch ?? defaultPitch)
  return { x: m.x + (m.vertical ? 0 : d), y: m.y + (m.vertical ? d : 0) }
}

export function connectPort(run: RunPath, m: Manifold, port: number, toPort: boolean): RunPath {
  const p = toPort ? portPoint(m, port) : { x: m.x, y: m.y }
  const [supply, back] = run.leads
  return {
    ...run,
    toPort: toPort || undefined,
    leads: [
      [p, ...supply.slice(1)],
      [...back.slice(0, -1), p],
    ],
  }
}
