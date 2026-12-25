import { useEffect, useMemo, useState } from 'react'
import { automaticTransition } from './feeds.ts'
import type { Pattern, Plan } from './model.ts'
import { sizedPlan, type Sizing, type SizingMessage } from './transition.ts'

// The preview, main plan and Undo often request the exact same layout.
// Cache only lengths, never a project snapshot to be written back to the editor.
const recent = new Map<string, Sizing[]>()
function request(plan: Plan, routing?: Pattern) {
  if (
    !routing ||
    !plan.manifolds?.some(automaticTransition) ||
    !plan.zones?.some((g) => g.kind === 'group')
  )
    return ''
  const { rooms, zones, boiler, wallSetbacks, optimization, pex, requireContact } = plan
  const manifolds = plan.manifolds.map((m) =>
    automaticTransition(m)
      ? { ...m, feeds: { ...m.feeds, automatic: true, transition: undefined, highlight: undefined } }
      : m,
  )
  return JSON.stringify({
    name: '',
    rooms,
    zones,
    boiler,
    wallSetbacks,
    optimization,
    pex,
    requireContact,
    manifolds,
    routing,
  })
}

export function useTransitions(source: Plan, pattern: Pattern | undefined, active = true) {
  const key = useMemo(() => request(source, pattern), [source, pattern])
  const [reply, setReply] = useState<{ key: string; data: SizingMessage }>()
  const data = reply?.key === key ? reply.data : undefined
  // Take a stable snapshot when the layout changes or the preview closes.
  const cached = useMemo(() => recent.get(key), [key, active])
  const sizes = data && 'sizes' in data ? data.sizes : cached
  const error = !sizes && data && 'error' in data ? data.error : ''
  const pending = !!key && !sizes && !error
  useEffect(() => {
    if (!active || !pending) return
    let worker: Worker | undefined
    let stopped = false
    function finish(data: SizingMessage) {
      if (stopped) return
      if ('sizes' in data) {
        if (recent.size >= 6) recent.delete(recent.keys().next().value!)
        recent.set(key, data.sizes)
      }
      if (!('checking' in data)) worker?.terminate()
      setReply({ key, data })
    }
    const fail = () =>
      finish({ error: 'Automatic transition search failed. Try reopening Routes or switch to Manual.' })
    const timer = window.setTimeout(() => {
      try {
        worker = new Worker(new URL('./transition.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }: MessageEvent<SizingMessage>) => finish(data)
        worker.onerror = worker.onmessageerror = fail
        worker.postMessage({ plan: JSON.parse(key) })
      } catch {
        fail()
      }
    }, 150)
    return () => {
      stopped = true
      window.clearTimeout(timer)
      worker?.terminate()
    }
  }, [active, key, pending])
  const plan = useMemo(() => (sizes ? sizedPlan(source, sizes) : source), [source, sizes])
  return {
    plan,
    sizes,
    error,
    pending,
    progress: pending && data && 'checking' in data ? data : undefined,
  }
}
