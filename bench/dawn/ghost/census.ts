// What the engine drew at an instant (#1598), read from the frame's own metrics (`FrameMetrics`):
// a frame time or an image is never read without it. The scene's objects (the poses' node count),
// the clusters it drew, their triangles, the geometry pages resident, the transparent meshes, the
// lights lit, the draw calls, the texture tiles resident — and what it could not draw: the tiles the
// pool refused, the streaming pages the pool could not hold. Two draws of one scene hold the same
// objects, lights and refusals, and their counts within a small share of each other: a count from
// streaming moves a little with the order pages land in, a missing wall moves it by half.

/** The words of a census. */
export type Census = Record<string, number>

/** The words a census holds, each with how two of them may differ: `exact`, or within `share` of
 *  each other (the larger over the smaller, less one). */
const RULES: Record<string, { from: string; share?: number }> = {
  objects: { from: 'nodes' },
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

/** The census of a frame from its metrics and the scene's node count (`nodes`, the poses' digest's
 *  lead): the words a metric does not give left out. */
export function censusOf(metrics: Record<string, unknown> | null | undefined, nodes?: number) {
  const census: Census = {}
  const read = { ...metrics, nodes }
  for (const [word, { from }] of Object.entries(RULES)) {
    const value = read[from as keyof typeof read]
    if (typeof value === 'number' && Number.isFinite(value)) census[word] = value
  }
  return census
}

/** The scene's node count a poses digest leads with (`nodes:digest`). */
export const nodesOf = (poses: string | undefined) =>
  poses ? Number(poses.split(':')[0]) : undefined

/** The words of `census` that moved from `held`: `word a→b`; a word one of them lacks moves none. */
export function censusMoves(held: Census, census: Census) {
  const moved: string[] = []
  for (const [word, { share }] of Object.entries(RULES)) {
    const [a, b] = [held[word], census[word]]
    if (a === undefined || b === undefined) continue
    const apart =
      share === undefined ? a !== b : Math.max(a, b) / Math.max(1, Math.min(a, b)) - 1 > share
    if (apart) moved.push(`${word} ${a}→${b}`)
  }
  return moved
}

/** A census as a report line reads it: `objects 41, clusters 9120, …`. */
export const censusText = (census: Census | undefined) =>
  census && Object.keys(census).length
    ? Object.entries(census)
        .map(([word, value]) => `${word} ${value}`)
        .join(', ')
    : '—'
