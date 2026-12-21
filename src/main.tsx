import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ChevronDown,
  Undo2,
  Redo2,
  CircleHelp,
  Download,
  Check,
  Plus,
  X,
  Trash2,
  Pencil,
  FilePlus2,
  FolderOpen,
  FileImage,
  House,
  Save,
  Sofa,
  CookingPot,
  Monitor,
  Square,
  BedDouble,
  Bath,
  Magnet,
  Grid2X2,
  Scaling,
  PanelRight,
  ArrowLeftRight,
  ArrowUpDown,
  Layers,
  DoorOpen,
  RectangleHorizontal,
  ChevronUp,
} from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import './style.css'
import { Canvas } from './Canvas.tsx'
import type { CanvasHandle, Tool } from './Canvas.tsx'
import { sample, blank, valid, resize, readPlan, length, parseLength, area, near } from './model.ts'
import type { Plan, Room, Units, Side, Opening } from './model.ts'

const storage = 'radiant-planner/v1'
const get = (k: string) => {
  try {
    return localStorage.getItem(storage + k)
  } catch {
    return null
  }
}
function initial() {
  try {
    return readPlan(JSON.parse(get('') || 'null'))
  } catch {
    return sample
  }
}
function saveFile(name: string, data: string, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
function RoomIcon({ name }: { name: string }) {
  const Icon = /living|lounge/i.test(name)
    ? Sofa
    : /kitchen/i.test(name)
      ? CookingPot
      : /office|study/i.test(name)
        ? Monitor
        : /bed/i.test(name)
          ? BedDouble
          : /bath/i.test(name)
            ? Bath
            : Square
  return <Icon size={18} />
}
function Field({
  label,
  value,
  apply,
  id,
  icon,
}: {
  label: string
  value: string
  apply: (v: string) => void
  id?: string
  icon?: React.ReactNode
}) {
  return (
    <label>
      {label}
      <span className="field">
        {icon}
        <input
          key={value}
          id={id}
          maxLength={48}
          defaultValue={value}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => {
            const v = e.target.value.trim()
            if (v !== value) apply(v)
            e.target.value = value
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') e.currentTarget.value = value
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
          }}
        />
      </span>
    </label>
  )
}
function App() {
  const [plan, setPlan] = useState<Plan>(initial)
  const [before, past] = useState<Plan[]>([]),
    [after, future] = useState<Plan[]>([])
  const [id, select] = useState(plan.rooms[0]?.id || '')
  const [tool, setTool] = useState<Tool>('select'),
    [units, setUnits] = useState<Units>(get('unit') === 'm' ? 'm' : 'ft')
  const [snap, setSnap] = useState(true),
    [size, setSize] = useState(1),
    [dims, setDims] = useState(true)
  const [menu, setMenu] = useState(''),
    [modal, setModal] = useState(''),
    [open, setOpen] = useState(false)
  const [saved, setSaved] = useState(true),
    [message, setMessage] = useState('')
  const [side, setSide] = useState<Side>('n'),
    [kind, setKind] = useState<Opening['kind']>('window')
  const canvas = useRef<CanvasHandle>(null),
    timer = useRef<number>(0),
    upload = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const rooms = plan.rooms,
    selected = rooms.find((r) => r.id === id)
  const step = (units === 'ft' ? 6 : 0.1 / 0.0254) * size
  const total = area(
    rooms.reduce((a, r) => a + r.w * r.h, 0),
    units,
  )
  const changeTool = (v: Tool) => {
    canvas.current?.cancel()
    setTool(v)
    setOpen(false)
  }
  function notify(text: string) {
    window.clearTimeout(timer.current)
    setMessage(text)
    timer.current = window.setTimeout(() => setMessage(''), 3400)
  }
  useEffect(() => {
    try {
      localStorage.setItem(storage, JSON.stringify(plan))
      localStorage.setItem(storage + 'unit', units)
      setSaved(true)
    } catch {
      setSaved(false)
    }
  }, [plan, units])
  useEffect(() => {
    if (modal) dialog.current?.showModal()
    else dialog.current?.close()
  }, [modal])
  function commit(next: Plan) {
    if (JSON.stringify(next) === JSON.stringify(plan)) return
    past([...before.slice(-79), plan])
    future([])
    setPlan(next)
  }
  function update(list: Room[]) {
    commit({ ...plan, rooms: list })
  }
  function patch(r: Room, data: Partial<Room>) {
    update(rooms.map((b) => (b === r ? { ...b, ...data } : b)))
  }
  function load(p: Plan) {
    commit(p)
    select(p.rooms[0]?.id || '')
    changeTool(p.rooms.length ? 'select' : 'draw')
    canvas.current?.fit(p.rooms)
    setMenu('')
    setModal('')
  }
  function undo(redo = false) {
    const p = (redo ? after : before).at(-1)
    if (!p) return
    changeTool('select')
    if (redo) {
      past([...before, plan])
      future(after.slice(0, -1))
    } else {
      future([...after, plan])
      past(before.slice(0, -1))
    }
    if (!p.rooms.some((r) => r.id === id)) select(p.rooms[0]?.id || '')
    setPlan(p)
  }
  function remove() {
    if (!selected) return
    update(rooms.filter((r) => r !== selected))
    select('')
    setOpen(false)
    notify('Room removed. Use Undo to restore it.')
  }
  function edit(roomId: string, field: 'w' | 'h') {
    select(roomId)
    setOpen(true)
    requestAnimationFrame(() => document.getElementById(field)?.focus())
  }
  function dimension(r: Room, field: 'w' | 'h', input: string) {
    const n = parseLength(input, units)
    if (!Number.isFinite(n) || n < 12 || n > 12000)
      return notify('Enter a length between 1 and 1,000 ft or its metric equivalent.')
    if (near(n, r[field])) return
    const handle = field === 'w' ? ['e', 'w'] : ['s', 'n']
    for (const linked of [true, false])
      for (const [i, h] of handle.entries()) {
        const delta = (n - r[field]) * (i === 1 ? -1 : 1)
        const next = resize(rooms, r, h, field === 'w' ? delta : 0, field === 'h' ? delta : 0, linked)
        if (valid(next)) {
          update(next)
          canvas.current?.fit(next)
          return
        }
      }
    notify('That dimension would overlap another room. Move it first.')
  }
  function addRoom() {
    changeTool('draw')
    notify('Drag on empty grid space to draw a room.')
  }
  function download(svg = false) {
    setMenu('')
    saveFile(
      plan.name + (svg ? '.svg' : '.radiant'),
      svg ? canvas.current!.exportSVG() : JSON.stringify(plan, null, 2),
      svg ? 'image/svg+xml' : 'application/json',
    )
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (modal || /INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement).tagName)) return
      const k = e.key.toLowerCase()
      if (e.ctrlKey || e.metaKey) {
        if (k === 'z' || k === 'y') {
          e.preventDefault()
          undo(e.shiftKey || k === 'y')
        }
        if (k === 's') {
          e.preventDefault()
          download()
        }
        return
      }
      if (k === 'escape') {
        changeTool('select')
        setMenu('')
      }
      if (k === 'delete' || k === 'backspace') remove()
      if (k === 'f') canvas.current?.fit(rooms)
      if (k === 'r') addRoom()
      if (k === 'h') changeTool('pan')
      if (k === 'm') changeTool('measure')
      if (k === 'v') changeTool('select')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function toggle(which: string) {
    setMenu(menu === which ? '' : which)
  }
  const options = units === 'ft' ? ['3″', '6″', '1 ft', '2 ft'] : ['5 cm', '10 cm', '20 cm', '40 cm']
  return (
    <div
      className="app"
      onPointerDown={(e) => {
        if (!(e.target as Element).closest('.menuWrap')) setMenu('')
      }}
    >
      <header>
        <div className="brand">
          <svg viewBox="0 0 38 38" width="36" height="36" fill="none" aria-hidden="true">
            <rect width="38" height="38" rx="10" fill="#ed5827" />
            <path
              d="M8 28V12a4 4 0 0 1 8 0v14a3.6 3.6 0 0 0 7.2 0V12a3.5 3.5 0 0 1 7 0v16"
              stroke="white"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>
          <span>Radiant Planner</span>
        </div>
        <i />
        <div className="menuWrap project">
          <button onClick={() => toggle('plan')} aria-expanded={menu === 'plan'}>
            <span>{plan.name}</span>
            <ChevronDown size={15} />
          </button>
          {menu === 'plan' && (
            <div className="menu">
              <button
                onClick={() => {
                  setMenu('')
                  setModal('Rename plan')
                }}
              >
                <Pencil />
                Rename plan
              </button>
              <button
                onClick={() => {
                  setMenu('')
                  setModal('New plan')
                }}
              >
                <FilePlus2 />
                New plan
              </button>
              <button
                onClick={() => {
                  setMenu('')
                  upload.current?.click()
                }}
              >
                <FolderOpen />
                Open file
              </button>
              <button onClick={() => load(sample)}>
                <House />
                Load sample
              </button>
            </div>
          )}
          <input
            hidden
            type="file"
            ref={upload}
            accept=".radiant,.json"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f)
                try {
                  if (f.size > 2000000) throw Error()
                  load(readPlan(JSON.parse(await f.text())))
                } catch {
                  notify('Could not read this file. Open a valid .radiant plan.')
                }
            }}
          />
        </div>
        <div className="spacer" />
        <div className={'saved ' + (!saved ? 'warning' : '')}>
          {saved ? (
            <>
              <Check size={15} />
              Saved locally
            </>
          ) : (
            'Save failed · Export a copy'
          )}
        </div>
        <button disabled={!before.length} title="Undo (Ctrl Z)" onClick={() => undo()}>
          <Undo2 />
        </button>
        <button disabled={!after.length} title="Redo (Ctrl Shift Z)" onClick={() => undo(true)}>
          <Redo2 />
        </button>
        <i />
        <button className="help" title="Editor help" onClick={() => setModal('Editor help')}>
          <CircleHelp />
        </button>
        <div className="menuWrap export">
          <button className="primary" aria-label="Export" onClick={() => toggle('export')}>
            <Download size={17} />
            <span>Export</span>
            <ChevronDown size={14} />
          </button>
          {menu === 'export' && (
            <div className="menu">
              <button onClick={() => download()}>
                <Save />
                Project file (.radiant)
              </button>
              <button disabled={!rooms.length} onClick={() => download(true)}>
                <FileImage />
                Drawing (.svg)
              </button>
            </div>
          )}
        </div>
      </header>
      <main>
        <Canvas
          ref={canvas}
          rooms={rooms}
          selected={selected}
          select={select}
          update={update}
          tool={tool}
          setTool={changeTool}
          units={units}
          snap={snap}
          step={step}
          dimensions={dims}
          edit={edit}
          notify={notify}
        />
        <button className="sheetToggle" onClick={() => setOpen(true)}>
          <PanelRight />
          <strong>{selected?.name || 'Rooms'}</strong>
          <span>{selected ? area(selected.w * selected.h, units) : total}</span>
          <ChevronUp />
        </button>
        {open && <div className="shade" onClick={() => setOpen(false)} />}
        <aside className={open ? 'visible' : ''}>
          <section className="rooms">
            <div className="heading">
              <Layers />
              <h2>Rooms</h2>
              <b>{rooms.length}</b>
              <div className="spacer" />
              <button className="add" onClick={addRoom}>
                <Plus size={16} />
                Add room
              </button>
              <button className="close" onClick={() => setOpen(false)}>
                <X />
              </button>
            </div>
            <div className="roomList">
              {rooms.map((r) => (
                <button
                  className="row"
                  aria-pressed={id === r.id}
                  key={r.id}
                  onClick={() => {
                    select(r.id)
                    setTool('select')
                  }}
                >
                  <RoomIcon name={r.name} />
                  <span>{r.name}</span>
                  <small>{area(r.w * r.h, units)}</small>
                </button>
              ))}
            </div>
            <div className="total">
              Total floor area<strong>{total}</strong>
            </div>
          </section>
          <section className="properties">
            <div className="heading">
              <Scaling />
              <h2>Room properties</h2>
              <div className="spacer" />
              {selected && (
                <button title="Delete room" onClick={remove}>
                  <Trash2 size={17} />
                </button>
              )}
            </div>
            {selected ? (
              <div key={id}>
                <Field
                  label="Room name"
                  value={selected.name}
                  apply={(v) => v && patch(selected, { name: v })}
                />
                <div className="split">
                  <Field
                    label="Width"
                    id="w"
                    value={length(selected.w, units)}
                    icon={<ArrowLeftRight size={15} />}
                    apply={(v) => dimension(selected, 'w', v)}
                  />
                  <Field
                    label="Length"
                    id="h"
                    value={length(selected.h, units)}
                    icon={<ArrowUpDown size={15} />}
                    apply={(v) => dimension(selected, 'h', v)}
                  />
                </div>
                <div className="stats">
                  <div>
                    Area<strong>{area(selected.w * selected.h, units)}</strong>
                  </div>
                  <div>
                    Perimeter<strong>{length(2 * (selected.w + selected.h), units)}</strong>
                  </div>
                </div>
                <details>
                  <summary>
                    <DoorOpen size={17} />
                    Doors & windows <b>{selected.openings.length}</b>
                    <ChevronDown size={16} />
                  </summary>
                  {selected.openings.map((o, i) => (
                    <div className="opening" key={i}>
                      {o.kind === 'door' ? <DoorOpen /> : <RectangleHorizontal />}
                      {o.side.toUpperCase()} · {o.kind}{' '}
                      <button
                        title="Remove opening"
                        onClick={() =>
                          patch(selected, { openings: selected.openings.filter((_, j) => i !== j) })
                        }
                      >
                        <X />
                      </button>
                    </div>
                  ))}
                  <div className="opening">
                    <select
                      aria-label="Side"
                      value={side}
                      onChange={(e) => setSide(e.target.value as Side)}
                    >
                      <option value="n">Top</option>
                      <option value="s">Bottom</option>
                      <option value="w">Left</option>
                      <option value="e">Right</option>
                    </select>
                    <select
                      aria-label="Type"
                      value={kind}
                      onChange={(e) => setKind(e.target.value as Opening['kind'])}
                    >
                      <option value="window">Window</option>
                      <option value="door">Door</option>
                    </select>
                    <button
                      title="Add opening"
                      onClick={() => {
                        if (selected.openings.some((o) => o.side === side))
                          return notify('Remove the existing symbol on this wall first.')
                        patch(selected, {
                          openings: [
                            ...selected.openings,
                            { kind, side, width: kind === 'door' ? 36 : 54, fraction: 0.5 },
                          ],
                        })
                      }}
                    >
                      <Plus />
                    </button>
                  </div>
                  <p>Symbols are schematic. They do not affect floor area.</p>
                </details>
              </div>
            ) : (
              <p>Select a room on the plan to edit its dimensions.</p>
            )}
          </section>
          <button className="mobileHelp" onClick={() => setModal('Editor help')}>
            <CircleHelp />
            Editor help
          </button>
        </aside>
      </main>
      <footer>
        <button aria-pressed={snap} onClick={() => setSnap(!snap)} title="Toggle snapping">
          <Magnet size={16} />
          Snap
          <span className="switch" />
        </button>
        <i />
        <label>
          <Grid2X2 size={15} />
          <span>Grid</span>
          <select aria-label="Grid spacing" value={size} onChange={(e) => setSize(+e.target.value)}>
            {options.map((opt, i) => (
              <option key={opt} value={2 ** (i - 1)}>
                {opt}
              </option>
            ))}
          </select>
        </label>
        <i />
        <button title="Toggle dimension labels" aria-pressed={dims} onClick={() => setDims(!dims)}>
          <Scaling size={16} />
          <span>Dimensions</span>
        </button>
        <div className="spacer" />
        <span className="units">Units</span>
        <div className="segment">
          <button aria-pressed={units === 'ft'} onClick={() => setUnits('ft')}>
            ft / in
          </button>
          <button aria-pressed={units === 'm'} onClick={() => setUnits('m')}>
            m
          </button>
        </div>
      </footer>
      {message && (
        <div role="status" className="toast">
          {message}
        </div>
      )}
      <dialog ref={dialog} onCancel={() => setModal('')}>
        <div className="heading">
          <h2>{modal}</h2>
          <div className="spacer" />
          <button onClick={() => setModal('')}>
            <X />
          </button>
        </div>
        {modal === 'Editor help' ? (
          <>
            <p>
              <strong>Select</strong> a room and drag its outline to move a wall. Shared walls adjust
              adjoining rooms. Drag the center to move the whole room.
            </p>
            <p>
              <strong>Tap a dimension</strong> or edit the room properties. Enter feet as 12.5 or 12′ 6″,
              inches as 150″, or switch units for meters.
            </p>
            <p>
              <strong>Room</strong> draws a rectangle on empty grid space. <strong>Measure</strong>{' '}
              checks the distance between two points. Drag the background to pan and pinch or scroll to
              zoom.
            </p>
            <p>
              Use V for select, H for pan, R for room, M for measure and F to fit the plan. Esc exits the
              current tool.
            </p>
            <p>
              Your last plan is saved in this browser. Export a project file to keep a backup before
              switching projects. This version edits floor plans only.
            </p>
          </>
        ) : (
          modal && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const name = String(new FormData(e.currentTarget).get('name')).trim()
                if (!name) return
                if (modal === 'New plan') load({ ...blank, name })
                else commit({ ...plan, name })
                setModal('')
              }}
            >
              <label>
                Plan name
                <input
                  name="name"
                  autoFocus
                  required
                  maxLength={55}
                  defaultValue={modal === 'New plan' ? blank.name : plan.name}
                />
              </label>
              {modal === 'New plan' && (
                <p>
                  The new plan will replace the local autosave. Export your current plan first to keep a
                  copy.
                </p>
              )}
              <button className="primary">{modal === 'New plan' ? 'Create plan' : 'Rename'}</button>
            </form>
          )
        )}
      </dialog>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
