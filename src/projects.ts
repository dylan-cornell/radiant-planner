import { readPlan, type Plan } from './model.ts'

type Revision = { plan: Plan; when: number; label?: string }
export type Project = {
  id: string
  plan: Plan
  updated: number
  revisions: Revision[]
  checkpoint: number
}
export function newProject(plan: Plan): Project {
  return {
    id: crypto.randomUUID?.() ?? Date.now() + '-' + Math.random(),
    plan,
    updated: Date.now(),
    checkpoint: 0,
    revisions: [],
  }
}
// Each saved plan and its recovery history change in the same transaction.
export function revised(project: Project, plan: Plan, now: number, label?: string): Project {
  let { revisions, checkpoint } = project
  if (label || (project.plan !== plan && (!checkpoint || now - checkpoint >= 300000))) {
    const next = label ? { plan, when: now, label } : { plan: project.plan, when: project.updated }
    let n = 0
    revisions = [next, ...revisions].filter((r) => r.label || ++n <= 5)
    checkpoint = now
  }
  return { ...project, plan, updated: now, checkpoint, revisions }
}
let db: Promise<IDBDatabase> | undefined
async function run<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('radiant-planner-projects', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('projects', { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  const database = await db
  return new Promise((resolve, reject) => {
    const tx = database.transaction('projects', mode)
    const req = operation(tx.objectStore('projects'))
    tx.oncomplete = () => resolve(req.result)
    tx.onabort = () => reject(tx.error)
  })
}
export async function listProjects(): Promise<Project[]> {
  const projects: Project[] = await run('readonly', (s) => s.getAll())
  return projects.sort((a, b) => b.updated - a.updated)
}
export const saveProject = (project: Project) => run('readwrite', (s) => s.put(project))
export const removeProject = (id: string) => run('readwrite', (s) => s.delete(id))
export function recover(project: Project) {
  for (const version of [project, ...(project.revisions ?? [])]) {
    try {
      const plan = readPlan(version.plan)
      return version === project
        ? { ...project, checkpoint: 0 }
        : newProject({ ...plan, name: plan.name + ' (recovered)' })
    } catch {
      /* Try the preceding revision. */
    }
  }
  throw Error('No readable revisions')
}
