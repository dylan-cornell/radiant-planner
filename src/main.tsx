import { KeepoutPosition } from './KeepoutPosition.tsx'
import { GridButton, useGridVisibility, ViewerGridProvider } from './Grid.tsx'
import { InstallationDrawings } from './InstallationDrawings.tsx'
import { HeatDesign } from './HeatDesign.tsx'
import { drawing } from './dxf.ts'
import { Library } from './Library.tsx'
import { listProjects, recover, newProject, saveProject, revised, type Project } from './projects.ts'
import { reserved, boilerDefaults, boilerId } from './boiler.ts'
import { Install } from './Install.tsx'
import { Report } from './Report.tsx'
import { GroupPreview } from './GroupPreview.tsx'
import { RoutePreview } from './RoutePreview.tsx'
import { useTransitions } from './useTransitions.ts'
import { generateRoutes } from './routes.ts'
import { WandSparkles, Route as RouteIcon } from 'lucide-react'
import { schedule, withoutManifold, maxManifolds } from './piping.ts'
import type { Manifold } from './piping.ts'
import { PipingPanel } from './PipingPanel.tsx'
import { containsPoint, color, coverage, footprint, perimeter, palette, typeName } from './geometry.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  LocateFixed,
  Thermometer,
  ClipboardCheck,
  Flame,
  SlidersVertical,
  Ban,
  ChevronDown,
  Undo2,
  Redo2,
  CircleHelp,
  Download,
  Printer,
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
import {
  sample,
  blank,
  valid,
  problem,
  allShapes,
  resize,
  readPlan,
  length,
  parseLength,
  area,
  near,
} from './model.ts'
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
function App({ start }: { start: Project }) {
  const [source, setPlan] = useState<Plan>(start.plan)
  const [modal, setModal] = useState('')
  const sizing = useTransitions(source, source.routing, !modal)
  const { plan } = sizing
  const current = useRef(start)
  const [projectId, activate] = useState(start.id)
  const [project, setProject] = useState(start)
  const [before, past] = useState<Plan[]>([]),
    [after, future] = useState<Plan[]>([])
  const [id, select] = useState(plan.routing ? '' : plan.rooms[0]?.id || '')
  const [tool, setTool] = useState<Tool>('select'),
    [units, setUnits] = useState<Units>(get('unit') === 'm' ? 'm' : 'ft')
  const grid = useGridVisibility('editor')
  const [snap, setSnap] = useState(true),
    [size, setSize] = useState(1),
    [dims, setDims] = useState(true)
  const [menu, setMenu] = useState(''),
    [open, setOpen] = useState(false)
  const [positionId, setPositionId] = useState('')
  const [saving, setSaving] = useState(true)
  const [saved, setSaved] = useState(false),
    [message, setMessage] = useState('')
  const [side, setSide] = useState<Side>('n'),
    [kind, setKind] = useState<Opening['kind']>('window')
  const canvas = useRef<CanvasHandle>(null),
    timer = useRef<number>(0),
    upload = useRef<HTMLInputElement>(null)
  const sheet = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const node = sheet.current!
    // A tap after a canvas drag may lose its synthetic click. Handle touch
    // directly and suppress click-through to the newly opened controls.
    function show(e: TouchEvent) {
      e.preventDefault()
      setOpen(true)
    }
    node.addEventListener('touchend', show, { passive: false })
    return () => node.removeEventListener('touchend', show)
  }, [])
  const dialog = useRef<HTMLDialogElement>(null)
  const [layer, setLayer] = useState<'rooms' | 'heating' | 'piping'>(plan.routing ? 'piping' : 'rooms')
  const heating = layer !== 'rooms',
    piping = layer === 'piping'
  const manifolds = plan.manifolds ?? []
  const selectedBoiler = piping && id === boilerId && plan.boiler
  const selectedManifold = manifolds.find((m) => m.id === id)
  const aside = useRef<HTMLElement>(null)
  useEffect(() => {
    if (aside.current) aside.current.scrollTop = 0
  }, [layer, selectedBoiler])

  const rooms = allShapes(plan),
    selected = rooms.find((r) => r.id === id)
  const step = (units === 'ft' ? 6 : 0.1 / 0.0254) * size
  const total = area(
    plan.rooms.reduce((n, r) => n + footprint(r), 0),
    units,
  )
  const stats = useMemo(() => coverage([...allShapes(plan), ...reserved(plan)]), [plan])
  const circuits = useMemo(() => schedule(plan, stats.usable), [plan, stats])
  const routes = useMemo(
    () => (plan.routing ? generateRoutes(circuits, plan.zones ?? [], plan.routing) : undefined),
    [plan, circuits],
  )
  const contactIssue = circuits.groups.find((r) => r.contactError && r.group.id === id)
  const routeAlert =
    !!sizing.error ||
    sizing.sizes?.some((s) => s.length === null) ||
    !!circuits.mains?.warnings.length ||
    circuits.groups.some((r) => r.contactError) ||
    routes?.some(
      (r) =>
        r.feedConflict ||
        r.crowded ||
        !r.loops.length ||
        r.loops.some((l) => l.over || l.blocked || l.tight || (manifolds.length > 0 && !l.port)) ||
        r.loops.length !== r.row.count,
    )

  function showPiping(nextId = '') {
    setLayer('piping')
    select(nextId)
    setTool('select')
    canvas.current?.cancel()
  }
  function changeManifold(m: Manifold) {
    commit({ ...plan, manifolds: manifolds.map((item) => (item.id === m.id ? m : item)) })
  }

  const list = heating ? (plan.zones ?? []) : plan.rooms
  const changeTool = (v: Tool) => {
    if (v === 'boiler') {
      if (!plan.rooms.length) return notify('Draw a room before placing a boiler.')
      setLayer('piping')
      select('')
    }
    if (v === 'manifold') {
      if (!plan.rooms.length) return notify('Draw a room before placing a manifold.')
      if (manifolds.length >= maxManifolds) return notify('This plan has reached the manifold limit.')
      setLayer('piping')
      select('')
    }
    if (v === 'keepout' || v === 'group') {
      if (!plan.rooms.length) return notify('Draw a room before adding a heating group or keep-out.')
      setLayer('heating')
      select('')
    }
    if (v === 'polygon' || v === 'draw') {
      setLayer('rooms')
      select('')
    }
    canvas.current?.cancel()
    setTool(v)
    setOpen(false)
  }
  function notify(text: string) {
    window.clearTimeout(timer.current)
    setMessage(text)
    timer.current = window.setTimeout(() => setMessage(''), 3400)
  }
  async function persist(label?: string) {
    const next = revised(current.current, plan, Date.now(), label)
    const previous = current.current
    current.current = next
    setSaving(true)
    setSaved(false)
    try {
      await saveProject(next)
      if (current.current === next) {
        setProject(next)
        setSaved(true)
      }
    } catch (error) {
      if (current.current === next) {
        if (label) {
          current.current = previous
          setSaving(false)
          setSaved(true)
        } else notify('Could not save locally. Export a copy before leaving.')
      }
      throw error
    } finally {
      if (current.current === next) setSaving(false)
    }
  }
  useEffect(() => {
    void persist().catch(() => {})
  }, [plan, projectId])
  useEffect(() => {
    try {
      localStorage.setItem(storage + 'unit', units)
    } catch {
      /* Preferences unavailable */
    }
  }, [units])
  const fullScreen = [
    'Print & materials',
    'Installation mode',
    'Heating design',
    'Installation drawings',
  ].includes(modal)
  useEffect(() => {
    if (modal && !fullScreen) dialog.current?.showModal()
    else dialog.current?.close()
  }, [modal, fullScreen])
  function commit(next: Plan) {
    if (JSON.stringify(next) === JSON.stringify(plan)) return
    past([...before.slice(-79), plan])
    future([])
    setPlan(next)
  }
  function update(list: Room[]) {
    commit({ ...plan, rooms: list.filter((r) => !r.kind), zones: list.filter((r) => r.kind) })
  }
  function patch(r: Room, data: Partial<Room>) {
    update(rooms.map((b) => (b === r ? { ...b, ...data } : b)))
  }
  function load(p: Plan, record = newProject(p)) {
    if (!saved && !saving && !confirm('The current plan has not been saved. Leave it anyway?')) return
    current.current = record
    activate(record.id)
    setProject(record)
    past([])
    future([])
    setPlan(p)
    setLayer(p.routing ? 'piping' : 'rooms')
    select(p.routing ? '' : p.rooms[0]?.id || '')
    changeTool(p.rooms.length ? 'select' : 'draw')
    canvas.current?.fit(p.rooms, p.manifolds ?? [])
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
    if (![...allShapes(p), ...(p.manifolds ?? [])].some((r) => r.id === id))
      select((piping ? p.manifolds : heating ? p.zones : p.rooms)?.[0]?.id || '')
    setPlan(p)
  }
  function remove() {
    if (selectedBoiler) {
      commit({ ...plan, boiler: undefined })
      select('')
      return
    }
    if (selectedManifold) {
      commit(withoutManifold(plan, id))
      select('')
      notify('Manifold removed. Review group assignments or use Undo to restore.')
      return
    }
    if (piping) return

    if (!selected) return
    const next = rooms.filter((r) => r !== selected)
    if (problem(next))
      return notify('Move or remove the heating groups and keep-outs in this room first.')
    update(next)
    select('')
    setOpen(false)
    notify(typeName(selected) + ' removed. Use Undo to restore it.')
  }
  function edit(roomId: string, field: 'w' | 'h') {
    setLayer('rooms')
    select(roomId)
    setOpen(true)
    requestAnimationFrame(() => document.getElementById(field)?.focus())
  }
  function dimension(r: Room, field: 'w' | 'h', input: string) {
    const n = parseLength(input, units)
    if (!Number.isFinite(n) || n < (r.kind ? 1 : 12) || n > 12000)
      return notify(
        r.kind
          ? 'Enter a zone dimension between 1 inch and 1,000 ft.'
          : 'Enter a length between 1 and 1,000 ft.',
      )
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
    notify('That dimension conflicts with another shape or the floor boundary.')
  }
  function groupFrom(r: Room) {
    const group: Room = {
      ...r,
      wallOverrides: undefined,
      kind: 'group',
      id: crypto.randomUUID(),
      name: r.name + ' group',
      color: rooms.filter((b) => b.kind === 'group').length % palette.length,
      openings: [],
    }
    const next = [...rooms, group],
      error = problem(next)
    if (error) return notify(error)
    update(next)
    setLayer('heating')
    select(group.id)
    changeTool('select')
  }
  function switchLayer(toHeating: boolean) {
    canvas.current?.cancel()
    setTool('select')
    setLayer(toHeating ? 'heating' : 'rooms')
    select((toHeating ? plan.zones : plan.rooms)?.[0]?.id || '')
  }
  const positioning =
    modal === 'Position keep-out'
      ? plan.zones?.find((z) => z.kind === 'keepout' && z.id === positionId)
      : undefined
  function positionKeepout(zone: Room) {
    setPositionId(zone.id)
    setModal('Position keep-out')
  }
  const positionButton = layer === 'heating' && selected?.kind === 'keepout' && tool === 'select' && (
    <button className="placeKeepout" aria-haspopup="dialog" onClick={() => positionKeepout(selected)}>
      <LocateFixed size={16} />
      Position keep-out
    </button>
  )
  const autoButton = (mobile = false) => (
    <button
      className={mobile ? 'mobileGenerate' : 'autoGroups'}
      aria-haspopup="dialog"
      title={
        plan.rooms.length ? 'Preview editable heating groups' : 'Draw a room to enable automatic groups'
      }
      disabled={!plan.rooms.length}
      onClick={() => setModal('Auto-generate groups')}
    >
      <WandSparkles size={16} />
      Auto-generate groups
    </button>
  )
  function openDesign() {
    setMenu('')
    setModal('Heating design')
  }
  function install() {
    setMenu('')
    setModal('Installation mode')
  }
  const installButton = routes?.some((r) => r.loops.length) ? (
    <button className="installButton" disabled={sizing.pending} onClick={install}>
      <ClipboardCheck size={16} />
      Install
    </button>
  ) : null
  const routeButton = circuits.groups.length > 0 && (
    <button
      className="routeButton"
      aria-haspopup="dialog"
      title="Generate spiral or serpentine routes"
      onClick={() => {
        setMessage('')
        setModal('Generate routes')
      }}
    >
      <RouteIcon size={16} />
      Routes{routeAlert && <span aria-label="Review routes">!</span>}
    </button>
  )
  function addRoom() {
    changeTool('draw')
    notify('Drag on empty space to draw a room.')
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
      if (k === 'p') changeTool('polygon')
      if (k === 'g') changeTool('group')
      if (k === 'k') changeTool('keepout')
      if (k === 't') changeTool('boiler')
      if (k === 'b') changeTool('manifold')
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
      inert={fullScreen}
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
                  setModal('Project library')
                }}
              >
                <FolderOpen />
                Project library
              </button>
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
                  if (f.size > 5000000) throw Error()
                  load(readPlan(JSON.parse(await f.text())))
                } catch {
                  notify('Could not read this file. Open a valid .radiant plan.')
                }
            }}
          />
        </div>
        <div className="spacer" />
        <div className={'saved ' + (!saved && !saving ? 'warning' : '')}>
          {saving ? (
            'Saving…'
          ) : saved ? (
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
          <button
            className="primary"
            aria-label="Export"
            disabled={sizing.pending}
            onClick={() => toggle('export')}
          >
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
              <button
                disabled={!rooms.length}
                onClick={() => {
                  setMenu('')
                  saveFile(plan.name + '.dxf', drawing(plan, routes, units), 'application/dxf')
                }}
              >
                <FileImage />
                CAD (.dxf · {units === 'ft' ? 'in' : 'mm'})
              </button>
              <button
                disabled={!plan.rooms.length}
                onClick={() => {
                  setMenu('')
                  setModal('Print & materials')
                }}
              >
                <Printer />
                Print &amp; materials
              </button>
              <button
                disabled={!plan.rooms.length}
                onClick={() => {
                  setMenu('')
                  setModal('Installation drawings')
                }}
              >
                <Layers />
                Installation drawings
              </button>
              <button onClick={openDesign} disabled={!plan.rooms.length}>
                <Thermometer />
                Heat &amp; flow
              </button>
              <button onClick={install} disabled={!circuits.groups.length && !plan.installation}>
                <ClipboardCheck />
                Installation mode
              </button>
            </div>
          )}
        </div>
      </header>
      <main>
        <Canvas
          ref={canvas}
          manifolds={manifolds}
          piping={piping}
          routes={routes}
          active={id}
          schedule={circuits}
          placeBoiler={(pos) => {
            if (!plan.rooms.some((r) => containsPoint(r, pos)))
              return notify('Place the boiler on the floor or its wall.')
            if (manifolds.some((m) => Math.hypot(m.x - pos.x, m.y - pos.y) < 1))
              return notify('Place the boiler clear of the manifold.')
            const moving = tool !== 'boiler'
            commit({ ...plan, boiler: { ...(plan.boiler ?? boilerDefaults), x: pos.x, y: pos.y } })
            showPiping(boilerId)
            if (!moving) setOpen(true)
          }}
          place={(pos, m) => {
            if (Math.abs(pos.x) >= 1e6 || Math.abs(pos.y) >= 1e6)
              return notify('Choose a position closer to the floor plan.')
            if (plan.boiler && Math.hypot(plan.boiler.x - pos.x, plan.boiler.y - pos.y) < 1)
              return notify('Choose a location clear of the boiler.')
            if (manifolds.some((item) => item !== m && Math.hypot(item.x - pos.x, item.y - pos.y) < 1))
              return notify('Choose a separate location for each manifold.')
            if (m) changeManifold({ ...m, x: pos.x, y: pos.y })
            else {
              let n = manifolds.length + 1
              while (manifolds.some((item) => item.name === 'Manifold ' + n)) n++
              const item = {
                x: pos.x,
                y: pos.y,
                id: crypto.randomUUID(),
                name: 'Manifold ' + n,
                ports: 6,
                feeds: { integrated: true, automatic: true },
                vertical: false,
              }
              commit({ ...plan, manifolds: [...manifolds, item] })
              showPiping(item.id)
            }
          }}
          heating={heating}
          rooms={rooms}
          selected={selected}
          select={select}
          update={update}
          tool={tool}
          setTool={changeTool}
          units={units}
          snap={snap}
          positionKeepout={positionKeepout}
          showGrid={grid.visible}
          step={step}
          dimensions={dims}
          edit={edit}
          notify={notify}
        />
        <div className="mobileActions" hidden={open}>
          <button className="sheetToggle" ref={sheet} onClick={() => setOpen(true)}>
            <PanelRight />
            <strong>
              {selectedBoiler
                ? 'Boiler'
                : selectedManifold?.name ||
                  selected?.name ||
                  (piping ? 'Piping' : heating ? 'Heating' : 'Rooms')}
            </strong>
            <span>
              {selectedBoiler
                ? 'Pipe settings'
                : selectedManifold
                  ? selectedManifold.ports + ' ports'
                  : selected
                    ? area(footprint(selected), units)
                    : total}
            </span>
            <ChevronUp />
          </button>
          {positionButton}
          {autoButton(true)}
          {routeButton}
          {installButton}
        </div>
        {open && <div className="shade" onClick={() => setOpen(false)} />}
        <aside ref={aside} className={open ? 'visible' : ''}>
          <div className="panelTools">
            <div className="layerTabs">
              <button aria-pressed={!heating} onClick={() => switchLayer(false)}>
                <Layers size={16} />
                Floor plan
              </button>
              <button aria-pressed={heating && !piping} onClick={() => switchLayer(true)}>
                <Flame size={16} />
                Heating
              </button>
              <button
                aria-pressed={piping}
                onClick={() => showPiping(selected?.kind === 'group' ? id : manifolds[0]?.id)}
              >
                <SlidersVertical size={16} />
                Piping
              </button>
              <button className="close" title="Close panel" onClick={() => setOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="panelActions">
              {autoButton()}
              {routeButton}
            </div>
            <div className="designActions">
              <button className="installButton" disabled={!plan.rooms.length} onClick={openDesign}>
                <Thermometer size={16} />
                Heat &amp; flow
              </button>
              {installButton}
            </div>
            {positionButton}
          </div>
          {piping ? (
            <PipingPanel
              plan={plan}
              sizing={sizing}
              units={units}
              schedule={circuits}
              report={() => setModal('Print & materials')}
              routes={routes}
              id={id}
              pick={showPiping}
              placeBoiler={() => changeTool('boiler')}
              changeBoiler={(boiler) => {
                commit({ ...plan, boiler })
                select(boiler ? boilerId : '')
              }}
              add={() => changeTool('manifold')}
              remove={remove}
              notify={notify}
              setColors={(colorLoops) => commit({ ...plan, colorLoops })}
              setContact={(requireContact) => commit({ ...plan, requireContact })}
              setWalls={(wallSetbacks, rooms) => commit({ ...plan, wallSetbacks, rooms })}
              setDefaults={(pex) => commit({ ...plan, pex })}
              change={changeManifold}
              assign={(r, assignment) => patch(r, { assignment })}
            />
          ) : (
            <>
              <section className="rooms">
                <div className="heading">
                  <h2>{heating ? 'Heating zones' : 'Rooms'}</h2>
                  <b>{list.length}</b>
                  <div className="spacer" />
                  {heating ? (
                    <button className="add" onClick={() => changeTool('group')}>
                      <Plus size={16} />
                      Add group
                    </button>
                  ) : (
                    <button className="add" onClick={addRoom}>
                      <Plus size={16} />
                      Add room
                    </button>
                  )}
                </div>
                <div className="roomList">
                  {heating && !list.length && (
                    <p>
                      Choose Group or Keep-out to draw inside the floor. Drag a rectangle or tap each
                      corner of a custom shape.
                    </p>
                  )}
                  {list.map((r) => (
                    <button
                      className="row"
                      aria-pressed={id === r.id}
                      key={r.id}
                      onClick={() => {
                        canvas.current?.cancel()
                        select(r.id)
                        setTool('select')
                      }}
                    >
                      {r.kind === 'group' ? (
                        <Flame style={{ color: color(r) }} />
                      ) : r.kind === 'keepout' ? (
                        <Ban style={{ color: color(r) }} />
                      ) : (
                        <RoomIcon name={r.name} />
                      )}
                      <span>{r.name}</span>
                      <small>
                        {area(r.kind === 'group' ? stats.usable.get(r.id)! : footprint(r), units)}
                      </small>
                    </button>
                  ))}
                </div>
                {heating ? (
                  <div className="coverage">
                    <button className="add" onClick={() => changeTool('keepout')}>
                      <Plus size={16} />
                      Add keep-out
                    </button>
                    <div className="total">
                      Available to heat<strong>{area(stats.available, units)}</strong>
                    </div>
                    <div className="total">
                      In groups<strong>{area(stats.assigned, units)}</strong>
                    </div>
                    <div className="total">
                      Unassigned<strong>{area(stats.remaining, units)}</strong>
                    </div>
                    <div className="meter">
                      <div
                        style={{
                          width: Math.min(100, (stats.assigned / (stats.available || 1)) * 100) + '%',
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="total">
                    Total floor area<strong>{total}</strong>
                  </div>
                )}
              </section>
              <section className="properties">
                <div className="heading">
                  <Scaling />
                  <h2>
                    {selected
                      ? typeName(selected) + ' properties'
                      : heating
                        ? 'Zone properties'
                        : 'Room properties'}
                  </h2>
                  <div className="spacer" />
                  {selected && (
                    <button title={'Delete ' + typeName(selected).toLowerCase()} onClick={remove}>
                      <Trash2 size={17} />
                    </button>
                  )}
                </div>
                {selected ? (
                  <div key={id}>
                    <Field
                      label={typeName(selected) + ' name'}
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
                        Area<strong>{area(footprint(selected), units)}</strong>
                      </div>
                      <div>
                        Perimeter<strong>{length(perimeter(selected), units)}</strong>
                      </div>
                    </div>
                    {selected.points && (
                      <p>
                        {selected.points.length} corners · Width and length scale the whole outline.
                      </p>
                    )}
                    {selected.kind === 'group' && (
                      <>
                        <div className="total">
                          Net heating area<strong>{area(stats.usable.get(id) ?? 0, units)}</strong>
                        </div>
                        {contactIssue && (
                          <p role="alert" className="contactIssue">
                            {contactIssue.warning}
                          </p>
                        )}
                        <button className="convert pipingLink" onClick={() => showPiping(id)}>
                          <SlidersVertical size={16} />
                          PEX & manifold assignment
                        </button>
                        <div className="swatches">
                          {palette.map((c, i) => (
                            <button
                              key={c}
                              aria-label={'Group color ' + (i + 1)}
                              aria-pressed={color(selected) === c}
                              style={{ background: c }}
                              onClick={() => patch(selected, { color: i })}
                            >
                              {color(selected) === c && <Check />}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                    {selected.kind === 'keepout' && (
                      <div className="clearance">
                        <Field
                          label="Extra clearance"
                          value={length(selected.clearance ?? 0, units)}
                          apply={(v) => {
                            const n = parseLength(v, units)
                            if (!Number.isFinite(n) || n < 0 || n > 1200)
                              return notify('Enter a clearance from zero to 100 ft.')
                            patch(selected, { clearance: n })
                          }}
                        />
                        <p>The dashed boundary excludes additional floor area around this shape.</p>
                      </div>
                    )}
                    {!selected.kind && (
                      <button className="convert" onClick={() => groupFrom(selected)}>
                        <Flame size={16} />
                        Create group from room
                      </button>
                    )}
                    {!selected.kind && !selected.points && (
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
                                patch(selected, {
                                  openings: selected.openings.filter((_, j) => i !== j),
                                })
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
                    )}
                  </div>
                ) : (
                  <p>Select a shape to edit its dimensions.</p>
                )}
              </section>
            </>
          )}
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
        <GridButton {...grid} />
        <select aria-label="Grid spacing" value={size} onChange={(e) => setSize(+e.target.value)}>
          {options.map((opt, i) => (
            <option key={opt} value={2 ** (i - 1)}>
              {opt}
            </option>
          ))}
        </select>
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
      {(message || (sizing.pending && !modal)) && (
        <div role="status" className="toast">
          {message ||
            (sizing.progress
              ? 'Finding shortest transition · M' + sizing.progress.bank
              : 'Checking manifold transitions…')}
        </div>
      )}
      <ViewerGridProvider step={step}>
        {modal === 'Installation drawings' && (
          <InstallationDrawings
            plan={plan}
            units={units}
            schedule={circuits}
            routes={routes}
            close={() => setModal('')}
            openRoutes={() => setModal('Generate routes')}
          />
        )}
        {modal === 'Heating design' && (
          <HeatDesign
            plan={plan}
            units={units}
            routes={routes}
            close={() => setModal('')}
            save={(heat) => commit({ ...plan, heat })}
            download={saveFile}
          />
        )}
        {modal === 'Installation mode' && (
          <Install
            plan={plan}
            units={units}
            schedule={circuits}
            routes={routes}
            save={commit}
            saved={saved || saving}
            close={() => setModal('')}
            openRoutes={() => setModal('Generate routes')}
            download={saveFile}
          />
        )}
        {modal === 'Print & materials' && (
          <Report
            drawings={() => setModal('Installation drawings')}
            plan={plan}
            units={units}
            schedule={circuits}
            routes={routes}
            close={() => setModal('')}
            openRoutes={() => setModal('Generate routes')}
            download={saveFile}
          />
        )}
      </ViewerGridProvider>
      <dialog
        className={
          modal === 'Auto-generate groups' || modal === 'Generate routes' ? 'generateDialog' : ''
        }
        aria-label={modal}
        ref={dialog}
        onCancel={() => setModal('')}
      >
        <div className="heading">
          <h2>{modal === 'Generate routes' ? 'Loop routing' : modal}</h2>
          <div className="spacer" />
          <button aria-label="Close dialog" onClick={() => setModal('')}>
            <X />
          </button>
        </div>
        {positioning ? (
          <KeepoutPosition
            plan={plan}
            zone={positioning}
            units={units}
            cancel={() => setModal('')}
            apply={(next) => {
              patch(positioning, { x: next.x, y: next.y })
              setModal('')
              setOpen(false)
              notify('Keep-out positioned. Undo to restore its previous location.')
            }}
          />
        ) : modal === 'Project library' ? (
          <Library
            current={{ ...project, plan }}
            saved={saved}
            open={load}
            save={persist}
            backup={() => download()}
          />
        ) : modal === 'Generate routes' ? (
          <RoutePreview
            plan={plan}
            units={units}
            schedule={circuits}
            cancel={() => setModal('')}
            apply={(next) => {
              commit(next)
              setModal('')
              setOpen(false)
              showPiping()
              canvas.current?.fit(rooms)
            }}
          />
        ) : modal === 'Auto-generate groups' ? (
          <GroupPreview
            plan={plan}
            units={units}
            cancel={() => setModal('')}
            apply={(next, firstId) => {
              commit(next)
              setModal('')
              changeTool('select')
              setLayer('heating')
              select(firstId)
              canvas.current?.fit(allShapes(next))
              notify('Groups applied. Choose Routes for a pipe layout.')
            }}
          />
        ) : modal === 'Editor help' ? (
          <>
            <p>
              <strong>Select</strong> a room and drag its outline to move a wall. Shared walls adjust
              adjoining rooms. Drag the center to move the whole room.
            </p>
            <p>
              <strong>Tap a dimension</strong> or edit the room properties. Enter feet as 12.5 or 12′
              6″, inches as 150″, or switch units for meters.
            </p>
            <p>
              <strong>Room</strong> draws a rectangle on empty space. The Grid button hides or shows
              grid lines independently of Snap. <strong>Measure</strong> checks the distance between two
              points. Drag the background to pan and pinch or scroll to zoom.
            </p>
            <p>
              <strong>Polygon</strong> draws a custom room. Tap corners and finish at the first point or
              press Finish. Drag a square to move one corner, or a circle to move an edge.
            </p>
            <p>
              <strong>Auto-generate groups</strong> uses connected floor areas around each manifold.
              Choose the optional split to target one estimated loop per group. Apply the preview and
              edit the groups in Heating. One Undo restores your prior plan.
            </p>
            <p>
              <strong>Group</strong> and <strong>Keep-out</strong> accept a dragged rectangle or a
              tapped polygon. Switch between Floor plan and Heating in the side panel to edit each
              layer. Keep-outs and extra clearance reduce available area. Group labels show net area.
            </p>
            <p>
              <strong>Export → Installation drawings</strong> combines the layout, schedule, manifold
              port pairs, feed dimensions and loop sheets in one print job. Use Sheets on a phone to
              select pages. Choose a pass on a loop sheet to locate its wall offsets.
            </p>
            <p>
              <strong>Heat &amp; flow</strong> in the side panel or Export menu estimates room loads and
              slab spacing. Review Settings first. Choose Show on plan in Routes to see flow targets by
              port and the estimated circulator duty point.
            </p>
            <p>
              <strong>Position keep-out</strong> appears when you select a keep-out in Heating. In
              Piping, tap the keep-out directly. Choose a room, pick the sides to measure from and enter
              the offsets in inches or millimeters. Apply position bypasses Snap.
            </p>
            <p>
              Use Boiler (T) to place one boiler on the slab or a wall. In Piping, set main pipe spacing
              and side clearance. Drag B or the manifolds to reroute. Amber bands reserve the supply and
              return paths.
            </p>
            <p>
              In <strong>Piping → Wall setbacks</strong>, set minimum centerline distances for exterior
              and shared walls and manifold feeds. Choose Individual walls to select an edge and
              override the defaults. Clear a value to inherit the default. A positive feed minimum
              includes the manifold marker.
            </p>
            <p>
              By default, each group must touch its manifold. Its center can sit on a shared edge or
              corner, or inside the group. In Piping, change the rule, drag a manifold or tap a group to
              review assignments. Auto tries larger groups first and chooses the shortest feasible
              connection with enough free ports. Set individual loop ports to reserve them.
            </p>
            <p>
              Choose <strong>Routes</strong> after creating a group. Pick a spiral or serpentine
              pattern. Automatic transitions use the shortest passing length up to 8 ft per manifold. In
              Piping, open Feed spacing &amp; corridor and choose Manual to set your own maximum. Tap a
              group name to inspect its floor runs. Show on plan displays numbered runs in Piping and in
              the SVG drawing. Use Edit on a loop to slide passes, add a jog or move feed points. Keep
              &amp; lock group preserves those paths and ports. Choose Show on plan to save. Unlock
              regenerates the group.
            </p>
            <p>
              In <strong>Routes → Loop boundaries</strong>, choose two neighboring runs and drag their
              divider. For serpentine runs, try Balance pair or adjust Partial row. Choose Keep
              boundaries and Show on plan to lock the group. This control requires connected strips with
              a shared divider or a movable feed corridor.
            </p>
            <p>
              Use <strong>Routes → Optimize routes</strong> to compare connected layouts, adjust the
              target length spread per manifold and highlight spacing gaps. Review changes to groups,
              choose Use layout, then Show on plan.
            </p>
            <p>
              Open <strong>Export → Print &amp; materials</strong> for a dimensioned drawing, loop
              schedule and tubing list. Use Materials to set coil length and reserve. Choose Print / PDF
              to print all sheets or just the current tab.
            </p>
            <p>
              After showing routes, choose <strong>Install</strong> for loop measurements, flow arrows,
              coil balances, pressure records and printable loop sheets. Export the project file to back
              up records.
            </p>
            <p>
              Use V for select, H for pan, R for room, M for measure and F to fit the plan. Esc exits
              the current tool.
            </p>
            <p>
              Open Project library from the plan name to switch projects, save revisions and restore
              backups. Export a file before clearing browser data. Use Piping to set project defaults,
              assign groups and review estimated loop counts.
            </p>
          </>
        ) : (
          (modal === 'New plan' || modal === 'Rename plan') && (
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
              {modal === 'New plan' && <p>Your current plan stays in the local project library.</p>}
              <button className="primary">{modal === 'New plan' ? 'Create plan' : 'Rename'}</button>
            </form>
          )
        )}
      </dialog>
    </div>
  )
}
async function start() {
  let project: Project | undefined
  try {
    const [last] = await listProjects()
    if (last) project = recover(last)
  } catch {
    /* Leave unreadable records untouched and use the original browser save. */
  }
  createRoot(document.getElementById('root')!).render(<App start={project ?? newProject(initial())} />)
}
void start()
