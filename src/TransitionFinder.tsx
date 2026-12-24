import { useEffect, useRef, useState } from 'react'
import { WandSparkles } from 'lucide-react'
import { connectionRadius, transitionLength } from './feeds.ts'
import { Diagram } from './GroupPreview.tsx'
import { length, type Plan, type Units } from './model.ts'
import { pipeLength, type Manifold } from './piping.ts'
import { searchLimit, type TransitionMessage } from './transition.ts'

type Props = {
  plan: Plan
  m: Manifold
  units: Units
  apply: (transition: number) => void
}

export function TransitionFinder({ plan, m, units, apply }: Props) {
  const worker = useRef<Worker | null>(null)
  const [state, setState] = useState<TransitionMessage>()
  const limit = searchLimit(m)
  const current = transitionLength(m)
  function stop() {
    worker.current?.terminate()
    worker.current = null
  }
  useEffect(() => {
    setState(undefined)
    return stop
  }, [plan, m.id])

  function start() {
    stop()
    function fail() {
      stop()
      setState({ error: 'Could not start the transition search. Reload the planner and try again.' })
    }
    try {
      const job = new Worker(new URL('./transition.worker.ts', import.meta.url), { type: 'module' })
      worker.current = job
      setState({ checking: 0 })
      job.onmessage = ({ data }: MessageEvent<TransitionMessage>) => {
        if (worker.current !== job) return
        if (!('checking' in data)) stop()
        setState(data)
      }
      job.onerror = job.onmessageerror = () => {
        if (worker.current === job) fail()
      }
      job.postMessage({ plan, id: m.id })
    } catch {
      fail()
    }
  }

  const result = state && 'result' in state ? state.result : undefined
  const proposed = result && { ...m, feeds: { ...m.feeds, transition: result.transition } }
  return (
    <div className="transitionFinder">
      {!state && (
        <>
          <button className="findTransition" onClick={start}>
            <WandSparkles size={16} />
            Find shortest transition
          </button>
          <p>
            Checks {units === 'ft' ? '1″' : '25.4 mm'} steps up to {length(limit, units)} at your chosen
            spacing. Preview before applying.
            {!plan.routing && ' Uses Spiral until you choose a pattern in Routes.'}
          </p>
        </>
      )}
      {state && 'checking' in state && (
        <>
          <strong>
            Checking {length(state.checking, units)} of {length(limit, units)}
          </strong>
          <progress aria-label="Transition search" value={state.checking} max={limit} />
        </>
      )}
      <div role="status">
        {state && 'error' in state && <p className="issue">{state.error}</p>}
        {result === null && (
          <p className="issue">
            No fit found through {length(limit, units)} at this spacing. Check port capacity, locked
            runs and clearances, or split the group.
          </p>
        )}
        {result && proposed && (
          <>
            <strong>Shortest found · {length(result.transition, units)}</strong>
            {result.transition > current && (
              <p className="issue">
                Exceeds your {length(current, units)} maximum by{' '}
                {length(result.transition - current, units)}. Applying raises the maximum.
              </p>
            )}
            {result.transition === current && (
              <p>Your current maximum is already the shortest found.</p>
            )}
            {result.transition < current && (
              <p>Shortens the transition by {length(current - result.transition, units)}.</p>
            )}
            <Diagram plan={plan} added={[]} routes={result.routes} focus={m.id} />
            <p>
              {result.count} {result.count === 1 ? 'loop' : 'loops'} · Longest{' '}
              {pipeLength(result.longest, units)} / {pipeLength(result.limit, units)}
            </p>
            {connectionRadius(proposed) !== connectionRadius(m) && (
              <p>Automatic connection radius changes to {length(connectionRadius(proposed), units)}.</p>
            )}
            {result.warnings.map((text) => (
              <p className="issue" key={text}>
                {text}
              </p>
            ))}
          </>
        )}
      </div>
      {result && result.transition !== current && (
        <button className="findTransition" onClick={() => apply(result.transition)}>
          Apply {length(result.transition, units)} transition
        </button>
      )}
      {state && (
        <button
          onClick={() => {
            stop()
            setState(undefined)
          }}
        >
          {'checking' in state ? 'Cancel search' : 'Dismiss'}
        </button>
      )}
    </div>
  )
}
