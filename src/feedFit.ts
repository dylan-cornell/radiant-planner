import {
  checkFeeds,
  connectionRadius,
  transitionLength,
  type FeedEnd,
  type FeedIssue,
} from './feeds.ts'
import { leadGeometry, type LeadPoint } from './leadBends.ts'
import type { Plan, Point } from './model.ts'
import type { Manifold } from './piping.ts'
import { reviewDraft, setPath, type Draft } from './portDraft.ts'
import { lockedLoops, type Route } from './routes.ts'
import type { RunPath } from './manual.ts'

export function prioritizeFeeds(issues: FeedIssue[], port: number, part: number) {
  const priority = (end: FeedEnd) => (end.port === port ? (end.part === part ? 0 : 1) : 2)
  const rank = (issue: FeedIssue) =>
    Math.min(priority(issue.first), issue.kind === 'diagonal' ? 2 : priority(issue.second))
  return issues
    .slice()
    .sort((a, b) => rank(a) - rank(b) || Number(a.kind === 'diagonal') - Number(b.kind === 'diagonal'))
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

// Work outwards from the actual port. Keep the floor endpoint and all bends
// after the first waypoint fixed. Try rejoining the original fan inside the
// circle, or sliding the first corner along its grid lane.
function* approaches(path: LeadPoint[], m: Manifold, minimum: number) {
  const [start, first, next] = path
  const circle = connectionRadius(m)
  const radius = first.bendRadius || minimum || undefined
  const anchors = [first]
  if (next) {
    const axis = Math.abs(first.x - next.x) > Math.abs(first.y - next.y) ? 'x' : 'y'
    const across = axis === 'x' ? 'y' : 'x'
    const aligned = { ...first, [across]: next[across] }
    const sign = Math.sign(aligned[axis] - start[axis]) || 1
    const limit = Math.sqrt(
      Math.max(0, transitionLength(m) ** 2 - (aligned[across] - start[across]) ** 2),
    )
    const span = Math.min(limit, Math.abs(aligned[axis] - start[axis]))
    for (const d of [
      span,
      span - 0.25,
      span - 1,
      span - 2,
      span - 4,
      span - 8,
      span - 12,
      span - 16,
      span * 0.5,
      0,
    ]) {
      if (d < 0) continue
      const corner = { ...aligned, [axis]: start[axis] + sign * d }
      if (
        distance(corner, first) < 1e-6 ||
        distance(start, corner) < 1e-6 ||
        distance(next, corner) < 1e-6
      )
        continue
      yield [start, corner, ...path.slice(2)]
      if (anchors.length < 5) anchors.push(corner)
    }
  }
  for (const corner of anchors) {
    const span = distance(corner, m)
    if (!span || !circle) continue
    for (const fraction of [0.85, 0.6, 0.35]) {
      const t = (Math.min(circle, span) * fraction) / span
      const guide = { x: m.x + (corner.x - m.x) * t, y: m.y + (corner.y - m.y) * t, bendRadius: radius }
      if (distance(guide, start) < 1e-6) continue
      yield [start, guide, corner, ...path.slice(2)]
    }
  }
}

export function fitFeeds(
  plan: Plan,
  routes: Route[],
  base: Draft,
  draft: Draft,
  route: Route,
  index: number,
) {
  const m = route.row.manifold
  const lock = draft.get(route)
  if (!m || !lock) return
  const run = lock.runs[index]
  const { preview } = reviewDraft(plan, routes, base, draft, route)
  const neighbors = preview.flatMap((r) =>
    r.row.manifold?.id === m.id ? r.loops.filter((l) => l.port !== lock.ports[index]) : [],
  )
  // Reject unsuitable individual approaches cheaply before a whole-plan review.
  const choices = run.leads.map((path, j) => {
    const variants: LeadPoint[][] = []
    const outward = j ? path.slice().reverse() : path
    const minimum = route.row.pex.radius ?? 0
    for (const candidate of [outward, ...approaches(outward, m, minimum)]) {
      const points = j ? candidate.slice().reverse() : candidate
      const geometry = leadGeometry(points, minimum)
      if (geometry.error) continue
      const leads = j ? [[], geometry.trace] : [geometry.trace]
      const curves = j ? [{ controls: [] }, geometry] : [geometry]
      const loop = {
        leads,
        curves,
        spacing: lock.spacing,
        connectionOverride: run.connectionOverride,
        diagonalOverride: run.diagonalOverride,
      }
      if (!checkFeeds(m, [...neighbors, loop]).conflicts.has(geometry.trace)) variants.push(points)
      if (variants.length === 8) break
    }
    return variants
  })
  if (choices.length !== 2) return
  for (const supply of choices[0])
    for (const back of choices[1]) {
      const candidate: RunPath = { ...run, leads: [supply, back] }
      const proposed = { ...lock, runs: [candidate], ports: [lock.ports[index]] }
      const loops = lockedLoops(route.row, proposed)
      if (checkFeeds(m, loops).problem) continue
      const next = setPath(draft, route, index, candidate)
      if (!reviewDraft(plan, routes, base, next, route, undefined, index).error) return candidate
    }
}
