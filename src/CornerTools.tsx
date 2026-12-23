import { useState } from 'react'
import { CornerDownRight, Radius } from 'lucide-react'
import { roundLeads, validRadius } from './leadBends.ts'
import type { RunPath } from './manual.ts'
import type { Units } from './model.ts'

type Props = {
  run: RunPath
  lead: number
  index: number
  units: Units
  minimum: number
  apply: (run: RunPath) => void
}

export function CornerTools({ run, lead, index, units, minimum, apply }: Props) {
  const [input, setInput] = useState<string>()
  const [notice, setNotice] = useState<{ run: RunPath; message: string }>()
  const path = run.leads[lead]
  const selected = index > 0 && index < path.length - 1
  const current = selected ? path[index].bendRadius : undefined
  const factor = units === 'ft' ? 1 : 25.4
  const unit = units === 'ft' ? 'in' : 'mm'
  const format = (value: number) => String(+(value * factor).toFixed(5))
  const initial = current || minimum || 6
  const radius = input === undefined ? initial : Number(input.trim().replace(',', '.')) / factor
  const invalid = !validRadius(radius)
    ? 'Enter a radius above zero, up to ' + format(48) + ' ' + unit + '.'
    : radius + 1e-6 < minimum
      ? 'Minimum radius is ' + format(minimum) + ' ' + unit + '.'
      : ''
  function round(all: boolean) {
    if (invalid) return
    const result = roundLeads(run, radius, minimum, all ? undefined : { lead, index })
    if (result.changed || result.trimmed) {
      apply(result.run)
      setInput(undefined)
    }
    const summary = all ? result.changed + ' rounded · ' + result.skipped + ' skipped. ' : ''
    const message =
      !result.skipped && !result.changed && !result.trimmed
        ? 'No square corners left on this loop.'
        : summary +
          (result.trimmed ? 'Removed overlapping pipe at the floor connection. ' : '') +
          result.error
    setNotice({ run: result.run, message })
  }
  function clear() {
    const next = path.slice()
    next[index] = { x: path[index].x, y: path[index].y }
    apply({ ...run, leads: run.leads.map((ps, i) => (i === lead ? next : ps)) })
    setInput(undefined)
    setNotice(undefined)
  }
  const feedback = invalid || (notice?.run === run && notice.message)
  return (
    <div className="cornerTools">
      <div className="radiusRow">
        <label>
          Bend radius ({unit})
          <input
            type="text"
            inputMode="decimal"
            value={input ?? format(initial)}
            aria-invalid={!!invalid}
            onChange={(e) => {
              setInput(e.target.value)
              setNotice(undefined)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (selected) round(false)
              }
            }}
          />
        </label>
        {current && <button onClick={clear}>Remove rounding</button>}
      </div>
      <div className="editTools">
        <button disabled={!selected || !!invalid} onClick={() => round(false)}>
          <CornerDownRight size={15} />
          {current ? 'Update radius' : 'Round corner'}
        </button>
        <button disabled={!!invalid} onClick={() => round(true)}>
          <Radius size={15} />
          Round all corners
        </button>
      </div>
      <small role="status" className={feedback ? 'bendNotice' : ''}>
        {feedback ||
          (!selected ? 'Add a point to create a turn. ' : '') +
            'Round all applies to both leads of this loop.'}
      </small>
    </div>
  )
}
