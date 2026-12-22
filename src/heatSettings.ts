// Engineering calculations use metres, watts, kelvin differences and °C.
// Pipe catalogue dimensions are in mm. Stored plan geometry stays in inches.
export const inch = 0.0254,
  foot = 0.3048,
  btu = 3.412141633
export const catalogue = [
  { size: '3/8″', od: 12.7, id: 8.9 },
  { size: '1/2″', od: 15.875, id: 12.1 },
  { size: '5/8″', od: 19.05, id: 14.9 },
  { size: '3/4″', od: 22.225, id: 17.3 },
  { size: '12 mm', od: 12, id: 8 },
  { size: '16 mm', od: 16, id: 12 },
  { size: '17 mm', od: 17, id: 13 },
  { size: '20 mm', od: 20, id: 16 },
]
export const startingValues = {
  indoor: (70 - 32) / 1.8,
  outdoor: (0 - 32) / 1.8,
  supply: (105 - 32) / 1.8,
  back: (85 - 32) / 1.8,
  height: 8 * foot,
  glassHeight: 4 * foot,
  doorHeight: 6.75 * foot,
  ach: 0.35,
  wall: 0.28,
  window: 1.7,
  door: 1.4,
  ceiling: 0.15,
  edge: 0.6,
  cover: 0.088,
  depth: 2 * inch,
  conductivity: 1.7,
  maxSurface: 29,
  mainID: 22.2,
  common: 0,
  extra: 0,
  fittings: 15,
}
export type HeatKey = keyof typeof startingValues
export type RoomInput = {
  id: string
  indoor?: number
  height?: number
  cover?: number
  load?: number
  glassArea?: number
  doorArea?: number
}
export type HeatSettings = typeof startingValues & {
  rooms: RoomInput[]
  bores: { size: string; id: number }[]
}
export function initialHeat(): HeatSettings {
  return { ...startingValues, rooms: [], bores: [] }
}
export const ranges: Record<HeatKey | 'load' | 'glassArea' | 'doorArea', [number, number]> = {
  indoor: [0, 35],
  outdoor: [-85, 35],
  supply: [5, 90],
  back: [1, 89],
  height: [1, 100],
  glassHeight: [0, 20],
  doorHeight: [0, 20],
  ach: [0, 30],
  wall: [0, 25],
  window: [0, 25],
  door: [0, 25],
  ceiling: [0, 25],
  edge: [0, 20],
  cover: [0, 5],
  depth: [0.013, 0.5],
  conductivity: [0.1, 10],
  maxSurface: [10, 40],
  mainID: [4, 300],
  common: [0, 3000],
  extra: [0, 300],
  fittings: [0, 300],
  load: [0, 1e7],
  glassArea: [0, 1e5],
  doorArea: [0, 1e5],
}
export function accepted(v: number, key: keyof typeof ranges) {
  const [low, high] = ranges[key]
  return Number.isFinite(v) && v >= low && v <= high
}
export function validHeat(h: HeatSettings) {
  const roomKeys = ['indoor', 'height', 'cover', 'load', 'glassArea', 'doorArea'] as const
  return (
    !!h &&
    typeof h === 'object' &&
    !Array.isArray(h) &&
    (Object.keys(startingValues) as HeatKey[]).every((k) => accepted(h[k], k)) &&
    Array.isArray(h.rooms) &&
    h.rooms.length <= 250 &&
    h.rooms.every(
      (r) =>
        !!r &&
        typeof r.id === 'string' &&
        !!r.id &&
        roomKeys.every((k) => r[k] === undefined || accepted(r[k]!, k)),
    ) &&
    new Set(h.rooms.map((r) => r.id)).size === h.rooms.length &&
    Array.isArray(h.bores) &&
    h.bores.length <= catalogue.length &&
    h.bores.every(
      (b) =>
        b &&
        Number.isFinite(b.id) &&
        b.id >= 3 &&
        catalogue.some((p) => p.size === b.size && b.id < p.od),
    ) &&
    new Set(h.bores.map((b) => b.size)).size === h.bores.length
  )
}
