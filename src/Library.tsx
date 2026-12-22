import { useEffect, useState } from 'react'
import { listProjects, removeProject, recover, type Project } from './projects.ts'
import { readPlan, type Plan } from './model.ts'
import { OfflineStatus } from './offline.tsx'

export function Library({
  current,
  open,
  save,
  saved,
  backup,
}: {
  current: Project
  open: (p: Plan, project?: Project) => void
  save: (label: string) => Promise<void>
  saved: boolean
  backup: () => void
}) {
  const [others, setOthers] = useState<Project[]>([])
  const [error, warn] = useState('')
  const [label, rename] = useState('')
  const [busy, wait] = useState(false)
  useEffect(() => {
    listProjects()
      .then((items) => setOthers(items.filter((p) => p.id !== current.id)))
      .catch(() => warn('Cannot access local projects. Export a backup.'))
  }, [current.id])
  function switchTo(item: Project) {
    try {
      const p = recover(item)
      open(p.plan, p)
    } catch {
      warn('This project and its revisions could not be read.')
    }
  }
  return (
    <div className="library">
      <strong>{current.plan.name}</strong>
      <p>
        {saved ? 'Saved in this browser on this device.' : 'Local save pending or unavailable.'}{' '}
        Export a file to keep a separate backup.
      </p>
      <div className="libActions">
        <button
          onClick={() => open({ ...current.plan, name: current.plan.name.slice(0, 48) + ' (copy)' })}
          disabled={!saved}
        >
          Duplicate
        </button>
        <button onClick={backup}>Export backup</button>
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (!label.trim()) return
          wait(true)
          try {
            await save(label.trim())
            rename('')
            warn('')
          } catch {
            warn('Revision could not be saved. Export a backup.')
          } finally {
            wait(false)
          }
        }}
      >
        <label>
          Revision name
          <input
            maxLength={55}
            placeholder="Before changing spacing"
            value={label}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        <button disabled={!saved || busy || !label.trim()} className="primary">
          Save revision
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      <details>
        <summary>Revision history ({current.revisions.length})</summary>
        <p>The five latest automatic backups and all named revisions are kept. Restore opens a copy.</p>
        {current.revisions.map(({ plan, when, label }, i) => (
          <div className="libRow" key={i}>
            <span>
              {label || 'Automatic'}
              <small>{new Date(when).toLocaleString()}</small>
            </span>
            <button
              disabled={!saved}
              onClick={() => {
                try {
                  open({ ...readPlan(plan), name: plan.name.slice(0, 44) + ' (restored)' })
                } catch {
                  warn('This revision could not be read.')
                }
              }}
            >
              Restore
            </button>
          </div>
        ))}
      </details>
      <h3>Other projects</h3>
      {!others.length && <p>New and imported plans will appear here when you switch projects.</p>}
      {others.map((item) => (
        <div className="libRow" key={item.id}>
          <span>
            {item.plan?.name || 'Untitled'}
            <small>{new Date(item.updated).toLocaleString()}</small>
          </span>
          <button disabled={!saved} onClick={() => switchTo(item)}>
            Open
          </button>
          <button
            onClick={async () => {
              if (!confirm('Delete ' + item.plan.name + ' and all its revisions from this browser?'))
                return
              try {
                await removeProject(item.id)
                setOthers((list) => list.filter((p) => p.id !== item.id))
              } catch {
                warn('Could not delete this project.')
              }
            }}
          >
            Delete
          </button>
        </div>
      ))}
      <OfflineStatus />
    </div>
  )
}
