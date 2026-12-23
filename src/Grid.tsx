import { createContext, useContext, useId, useState, type ReactNode } from 'react'
import { Grid2X2 } from 'lucide-react'

type View = { x: number; y: number; s: number }

export function useGridVisibility(view: 'editor' | 'viewer') {
  const key = 'radiant-planner/v1/grid/' + view
  const [visible, setVisible] = useState(() => {
    try {
      const value = localStorage.getItem(key)
      if (value !== null) return value === 'on'
    } catch {
      // Use session state if the browser blocks storage.
    }
    return view === 'editor'
  })
  function toggle() {
    setVisible(!visible)
    try {
      localStorage.setItem(key, visible ? 'off' : 'on')
    } catch {
      // The control still works without storage.
    }
  }
  return { visible, toggle }
}

export function GridButton({ visible, toggle }: ReturnType<typeof useGridVisibility>) {
  return (
    <button
      type="button"
      className="gridToggle"
      title={visible ? 'Hide grid' : 'Show grid'}
      aria-label="Grid"
      aria-pressed={visible}
      onClick={toggle}
    >
      <Grid2X2 size={16} />
      <span>Grid</span>
    </button>
  )
}

// Keep the grid on the snapping origin as the camera moves. At small scales
// thin the grid by factors of four so the major lines stay aligned.
export function GridLayer({
  view,
  step,
  editor = false,
}: {
  view: View
  step: number
  editor?: boolean
}) {
  const id = useId()
  const grid = step * view.s
  if (!Number.isFinite(grid) || grid <= 0) return null
  const minor = grid * 4 ** Math.max(0, Math.ceil(Math.log((editor ? 8 : 6) / grid) / Math.log(4)))
  return (
    <g className="viewGrid" aria-hidden="true" pointerEvents="none">
      <defs>
        {[1, 4].map((n) => (
          <pattern
            key={n}
            id={id + '-' + n}
            width={minor * n}
            height={minor * n}
            x={view.x}
            y={view.y}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={'M0 ' + minor * n + 'V0H' + minor * n}
              stroke={editor ? (n === 1 ? '#e6ebf1' : '#d9e1e9') : n === 1 ? '#dbe3ec' : '#c0cedb'}
              fill="none"
              strokeWidth={n === 1 ? 1.35 : 1.8}
            />
          </pattern>
        ))}
      </defs>
      {[1, 4].map((n) => (
        <rect key={n} width="100%" height="100%" fill={'url(#' + id + '-' + n + ')'} />
      ))}
    </g>
  )
}

const Viewer = createContext<(ReturnType<typeof useGridVisibility> & { step: number }) | null>(null)

export function ViewerGridProvider({ step, children }: { step: number; children: ReactNode }) {
  const control = useGridVisibility('viewer')
  return <Viewer.Provider value={{ ...control, step }}>{children}</Viewer.Provider>
}

export function ViewerGridButton() {
  const control = useContext(Viewer)
  return control && <GridButton visible={control.visible} toggle={control.toggle} />
}

export function ViewerGrid({ view }: { view: View }) {
  const control = useContext(Viewer)
  return control?.visible ? <GridLayer view={view} step={control.step} /> : null
}
