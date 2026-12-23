import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { Point } from './model.ts'
import { manifoldSize, numberedPort, portHit } from './ports.ts'
import type { Manifold } from './piping.ts'
import type { RunPath } from './manual.ts'

type Camera = Point & { s: number; atPort?: boolean }
type Hit = { index: number; insert?: Point; anchor?: 'port' | 'center'; endpoint?: 'start' | 'end' }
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
  bank?: {
    m: Manifold
    port: number
    part: number
    assign: (port: number, run: RunPath, trim: number) => void
  },
) {
  const svg = useRef<SVGSVGElement>(null)
  const [size, resize] = useState({ w: 640, h: 480 })
  const [camera, setCamera] = useState<Camera>()
  const [tip, setTip] = useState<Point>()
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
  function world(p: Point, v: Camera) {
    return { x: v.x + p.x / v.s, y: v.y + p.y / v.s }
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    const tips = fingers.current
    if (e.button !== 0 || tips.size >= 2) return
    const start = local(e)
    tips.set(e.pointerId, start)
    e.currentTarget.setPointerCapture(e.pointerId)
    if (tips.size === 2) {
      setTip(undefined)
      if (drag.current && drag.current.hit.index >= 0) restore(drag.current.run)
      drag.current = null
      const [a, b] = [...tips.values()]
      pinch.current = { view, anchor: midpoint(a, b), distance: Math.max(1, distance(a, b)) }
      return
    }
    const touch = e.pointerType === 'touch'
    const point = world(start, view)
    let anchor: Hit['anchor']
    if (bank && !pan) {
      const hit = portHit(bank.m, bank.port, point, s, touch)
      if (hit === 'port' || numberedPort(bank.m, point, s, touch)) anchor = 'port'
      if (hit === 'center' && !run.toPort) anchor = 'center'
    }
    const hit: Hit = pan || anchor ? { index: -1, anchor } : pick(point, (touch ? 23 : 15) / s)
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
    if (d.hit.anchor) {
      setTip(world(p, d.view))
      return
    }
    if (d.hit.index < 0) setCamera({ ...d.view, x: d.view.x - dx, y: d.view.y - dy })
    else if (distance(p, d.start) < 3) restore(d.run)
    else preview(d.run, d.hit, { x: dx, y: dy })
  }
  function finish(e: PointerEvent<SVGSVGElement>) {
    if (!fingers.current.delete(e.pointerId)) return
    pinch.current = null
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    setTip(undefined)
    if (e.type !== 'pointerup') {
      if (d.hit.index >= 0) restore(d.run)
      return
    }
    // Only commit on release. A second finger, cancellation or a miss
    // must leave an endpoint at its original location.
    if (bank) {
      const { m, port, part } = bank
      const end = local(e)
      const touch = e.pointerType === 'touch'
      const { index, anchor, insert } = d.hit
      const moved = distance(d.start, end) >= 3
      // Supply runs out from the manifold. The return runs toward it,
      // so its last leg inserts a bend one index beyond its last handle.
      const nearest = part === 2 ? d.run.leads[1].length - (insert ? 1 : 2) : 1
      const feedDrag = part && moved && index === nearest && !(insert && d.run.toPort)
      if (anchor || feedDrag) {
        const point = world(end, d.view)
        const hit = portHit(m, port, point, d.view.s, touch)
        const destination = hit === 'port' ? port : numberedPort(m, point, d.view.s, touch)
        if (destination && !(hit === 'center' && m.ports % 2 === 0)) {
          bank.assign(destination, d.run, feedDrag && !insert ? part : 0)
          return
        }
      }
    }
    if (d.hit.index >= 0 && JSON.stringify(run) !== JSON.stringify(d.run)) record(d.run)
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
    tip,
    atPort: camera?.atPort,
    togglePan: () => setPan(!pan),
    reset: () => setCamera(undefined),
    fit: (ps: Point[]) => setCamera(fit(ps)),
    reveal: (p: Point) => {
      if (Math.abs(p.x - x) * s > w / 2 - 55 || Math.abs(p.y - y) * s > h / 2 - 30)
        setCamera({ ...p, s })
    },
    zoom: (amount: number) => setCamera(scale(view, amount, { x: 0, y: 0 })),
    focus: (point: Point, center: Manifold, pitch: number) => {
      // Show the bank when the numbers fit. On large headers, center the assigned pair.
      const { length, depth } = manifoldSize(center)
      const { vertical } = center
      const perPort =
        Math.min((vertical ? h - 26 : w - 90) / length, (vertical ? w - 90 : h - 26) / depth) * pitch
      const overview = perPort >= 24
      const spacing = overview ? Math.min(44, perPort) : 40
      const aim = overview ? center : point
      const s = clamp(spacing / pitch, initial.s, Math.max(initial.s * 32, 120))
      setCamera({ x: aim.x + 18 / s, y: aim.y, s, atPort: true })
    },
  }
}
