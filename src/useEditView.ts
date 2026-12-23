import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { Point } from './model.ts'
import type { RunPath } from './manual.ts'

type Camera = Point & { s: number; atPort?: boolean }
type Hit = { index: number; insert?: Point }
type Drag = { id: number; start: Point; hit: Hit; run: RunPath; view: Camera }
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high))

// All pointer coordinates are CSS pixels relative to the drawing center.
// The view stays fixed throughout a drag, including when an edit is invalid.
export function useEditView(
  points: Point[],
  minSpan: number,
  run: RunPath,
  pick: (p: Point, radius: number) => Hit,
  preview: (run: RunPath, hit: Hit, delta: Point) => void,
  restore: (run: RunPath) => void,
  record: (run: RunPath) => void,
) {
  const svg = useRef<SVGSVGElement>(null)
  const [size, resize] = useState({ w: 640, h: 480 })
  const [camera, setCamera] = useState<Camera>()
  const [pan, setPan] = useState(false)
  const drag = useRef<Drag | null>(null)
  const fingers = useRef(new Map<number, Point>())
  const pinch = useRef<{ anchor: Point; distance: number; view: Camera } | null>(null)
  const { w, h } = size
  function fit(ps: Point[]) {
    const xs = ps.map((p) => p.x),
      ys = ps.map((p) => p.y)
    const x = Math.min(...xs),
      y = Math.min(...ys)
    const dx = Math.max(...xs) - x,
      dy = Math.max(...ys) - y
    return {
      x: x + dx / 2,
      y: y + dy / 2,
      s: Math.min(
        Math.max(w - 100, w * 0.6) / Math.max(minSpan, dx),
        Math.max(h - 100, h * 0.55) / Math.max(minSpan, dy),
      ),
    }
  }
  const initial = fit(points)
  const view = camera ?? initial
  const { x, y, s } = view
  const viewBox = [x - w / (2 * s), y - h / (2 * s), w / s, h / s].join(' ')
  const local = (e: { clientX: number; clientY: number }) => {
    const rect = svg.current!.getBoundingClientRect()
    return { x: e.clientX - rect.left - w / 2, y: e.clientY - rect.top - h / 2 }
  }
  function scale(v: Camera, amount: number, anchor: Point, target = anchor) {
    const next = clamp(v.s * amount, initial.s / 5, Math.max(initial.s * 32, 120))
    return {
      atPort: v.atPort,
      s: next,
      x: v.x + anchor.x / v.s - target.x / next,
      y: v.y + anchor.y / v.s - target.y / next,
    }
  }
  useLayoutEffect(() => {
    const el = svg.current!
    const observer = new ResizeObserver(([entry]) => {
      const { width: w, height: h } = entry.contentRect
      if (w && h) resize({ w, h })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const el = svg.current!
    function wheel(e: WheelEvent) {
      e.preventDefault()
      if (!fingers.current.size)
        setCamera((v) => scale(v ?? initial, Math.exp(-clamp(e.deltaY, -150, 150) * 0.0025), local(e)))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  })
  function down(e: PointerEvent<SVGSVGElement>) {
    const tips = fingers.current
    if (e.button !== 0 || tips.size >= 2) return
    const start = local(e)
    tips.set(e.pointerId, start)
    e.currentTarget.setPointerCapture(e.pointerId)
    if (tips.size === 2) {
      if (drag.current && drag.current.hit.index >= 0) restore(drag.current.run)
      drag.current = null
      const [a, b] = [...tips.values()]
      pinch.current = { view, anchor: midpoint(a, b), distance: Math.max(1, distance(a, b)) }
      return
    }
    const hit = pan
      ? { index: -1 }
      : pick({ x: x + start.x / s, y: y + start.y / s }, (e.pointerType === 'touch' ? 23 : 15) / s)
    drag.current = { id: e.pointerId, start, hit, view, run }
  }
  function update(e: PointerEvent<SVGSVGElement>) {
    const tips = fingers.current
    if (!tips.has(e.pointerId)) return
    const p = local(e)
    tips.set(e.pointerId, p)
    const multi = pinch.current
    if (multi && tips.size === 2) {
      const [a, b] = [...tips.values()]
      setCamera(scale(multi.view, distance(a, b) / multi.distance, multi.anchor, midpoint(a, b)))
      return
    }
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dx = (p.x - d.start.x) / d.view.s,
      dy = (p.y - d.start.y) / d.view.s
    if (d.hit.index < 0) setCamera({ ...d.view, x: d.view.x - dx, y: d.view.y - dy })
    else if (distance(p, d.start) < 3) restore(d.run)
    else preview(d.run, d.hit, { x: dx, y: dy })
  }
  function finish(e: PointerEvent<SVGSVGElement>) {
    if (!fingers.current.delete(e.pointerId)) return
    pinch.current = null
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    if (d.hit.index >= 0) {
      if (e.type !== 'pointerup') restore(d.run)
      else if (JSON.stringify(run) !== JSON.stringify(d.run)) record(d.run)
    }
    drag.current = null
  }
  return {
    bind: {
      ref: svg,
      viewBox,
      onPointerDown: down,
      onPointerMove: update,
      onPointerUp: finish,
      onPointerCancel: finish,
      onLostPointerCapture: finish,
    },
    s,
    pan,
    atPort: camera?.atPort,
    togglePan: () => setPan(!pan),
    reset: () => setCamera(undefined),
    fit: (ps: Point[]) => setCamera(fit(ps)),
    zoom: (amount: number) => setCamera(scale(view, amount, { x: 0, y: 0 })),
    focus: (point: Point, center: Point, pitch: number, count: number, vertical: boolean) => {
      // Show the bank when the numbers fit. On large headers, center the assigned pair.
      const room = (vertical ? h : w) - 130
      const perPort = room / Math.max(1, count - 1)
      const overview = perPort >= 24
      const spacing = overview ? Math.min(44, perPort) : 40
      const aim = overview ? center : point
      const s = clamp(spacing / pitch, initial.s, Math.max(initial.s * 32, 120))
      setCamera({ x: aim.x + 18 / s, y: aim.y, s, atPort: true })
    },
  }
}
