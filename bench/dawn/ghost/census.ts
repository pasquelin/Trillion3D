// What the engine drew at an instant (#1598), read from the frame's own metrics (`FrameMetrics`):
// a frame time or an image is never read without it. The scene's objects (the poses' node count),
// the clusters it drew, their triangles, the geometry pages resident, the transparent meshes, the
// lights lit, the draw calls, the texture tiles resident — and what it could not draw: the tiles the
// pool refused, the streaming pages the pool could not hold. Two draws of one scene hold the same
// objects, lights and refusals, and their counts within a small share of each other: a count from
// streaming moves a little with the order pages land in, a missing wall moves it by half.
import { clampLowWins } from '../../../packages/math/src/scalar/reals.ts'

/** The words of a census. */
export type Census = Record<string, number>

/** The words a census holds, each with how two of them may differ: `exact`, or within `share` of
 *  each other (the larger over the smaller, less one). The exact words do not depend on the scale
 *  an image is drawn at; the counts within a share do — the cut is made at the image's resolution
 *  —, so a live image is held to a reference's by the exact words alone. `nodes` counts the scene's
 *  nodes, which a mesh the engine refused still is: what it could not draw is `refused`, the count
 *  of `world.diagnostic.refused` (and a session refused at its opening). */
const RULES: Record<string, { from: string; share?: number }> = {
  nodes: { from: 'nodes' },
  refused: { from: 'refused' },
  clusters: { from: 'clusters', share: 0.25 },
  triangles: { from: 'drawnTriangles', share: 0.25 },
  pages: { from: 'residentPages', share: 0.25 },
  transparents: { from: 'transparentMeshes' },
  lights: { from: 'lightsActive' },
  drawCalls: { from: 'drawCalls', share: 0.25 },
  tiles: { from: 'textureTilesResident', share: 0.25 },
  tilesRefused: { from: 'textureTilesRefused' },
  pagesUnheld: { from: 'geometryPoolSaturated' },
}

/** The census of a frame from its metrics, the scene's node count (`nodes`, the poses' digest's
 *  lead) and the count of what the world refused (`refusalsOf`): the words none gives left out. */
export function censusOf(
  metrics: Record<string, unknown> | null | undefined,
  nodes?: number,
  refused?: number,
) {
  const census: Census = {}
  const read = { ...metrics, nodes, refused }
  for (const [word, { from }] of Object.entries(RULES)) {
    const value = read[from as keyof typeof read]
    if (typeof value === 'number' && Number.isFinite(value)) census[word] = value
  }
  return census
}

/** The scene's node count a poses digest leads with (`nodes:digest`). */
export const nodesOf = (poses: string | undefined) =>
  poses ? Number(poses.split(':')[0]) : undefined

/** The words of `census` that moved from `held`: `word a→b`; a word one of them lacks moves none.
 *  `scaleFree`: the exact words alone, for images drawn at two scales. */
export function censusMoves(held: Census, census: Census, scaleFree = false) {
  const moved: string[] = []
  for (const [word, { share }] of Object.entries(RULES)) {
    const [a, b] = [held[word], census[word]]
    if (a === undefined || b === undefined || (scaleFree && share !== undefined)) continue
    const apart = share === undefined ? a !== b : Math.max(a, b) / clampLowWins(a, 1, b) - 1 > share
    if (apart) moved.push(`${word} ${a}→${b}`)
  }
  return moved
}

/** A world as its refusals are read: what it could not take, and a session refused at its opening. */
type Refusing = {
  diagnostic: {
    refused?: readonly { what: string; reason: string }[]
    error?: unknown
  }
}

/** The refusals kept a capture: the first so many. */
const REFUSALS_KEPT = 8

/** What `world` could not draw (`world.diagnostic.refused`, its session's refusal at its opening
 *  `world.diagnostic.error` first): their count and the first, `what: reason`. */
export function refusalsOf(world: Refusing) {
  const { refused = [], error } = world.diagnostic
  const said = [
    ...(error ? [`session: ${error instanceof Error ? error.message : String(error)}`] : []),
    ...refused.map(({ what, reason }) => `${what}: ${reason}`),
  ]
  return { count: said.length, first: said.slice(0, REFUSALS_KEPT) }
}

/** The refusals of `now` that `held` did not have: what the world newly could not draw. */
export const newRefusals = (held: readonly string[], now: readonly string[]) =>
  now.filter((said) => !held.includes(said))

/** Refuses by name images of a world that could not draw what the anchor's world drew — `held`,
 *  the anchor's own refusals, which it may refuse too —, or, with no anchor (`held` null), anything
 *  the page asked of it (`newRefusals`): `where` names the images. */
export function refuseNewRefusals(
  where: string,
  held: readonly string[] | null,
  now: readonly string[],
) {
  const fresh = newRefusals(held ?? [], now)
  if (!fresh.length) return
  const count = fresh.length === 1 ? 'one thing' : `${fresh.length} things`
  const whose = held ? "the anchor's world drew" : 'the page asked for'
  throw new Error(
    `BENCH_WORLD_REFUSED: ${where}: the world could not draw ${count} ${whose}: ${fresh.slice(0, 4).join('; ')}`,
  )
}

/** A census as a report line reads it: `nodes 41, clusters 9120, …`. */
export const censusText = (census: Census | undefined) =>
  census && Object.keys(census).length
    ? Object.entries(census)
        .map(([word, value]) => `${word} ${value}`)
        .join(', ')
    : '—'
