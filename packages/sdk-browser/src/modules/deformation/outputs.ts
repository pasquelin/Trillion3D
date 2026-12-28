import { entryOf } from '../../../../math/src/sequence/counts.ts'
import { FLAG_MORPH, FLAG_SKIN, FLAG_SOFT_SOURCE } from '../../../../sdk-core/src/page/format.ts'
import type { BankTrack } from '../../../../sdk-core/src/scene/core/animationBanks.ts'
import type { ClusterRoot, DeformationOutput, PageRec } from '../../geometry/selection/types.ts'

import { DEFORM_SHARED } from '../../visibility/types.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import type { SharedOutputs } from './bankTracks.ts'
import { createRootTracks } from './rootTracks.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'

/** The word a deformed-results record or a transparent span carries to name the results of a page and a placement
 *  (`ClusterRoot.deformationOutputs`): their first float plus one, in the float pool, zero for
 *  none; a bank track's block carries `DEFORM_SHARED` above its address. */
export const deformOutputWord = (output: DeformationOutput | undefined) =>
  output ? (output.from + 1) | (output.shared ? DEFORM_SHARED : 0) : 0

/** The vertices a page's own row deforms: none for a float-pool block, which one row of the
 *  pool's table deforms once for every page that reads it (`pooledRows.ts`); every one for a bank
 *  track's block, which the row of each placement playing the track deforms, a row leaving a
 *  vertex another row already deformed in this image (`computeWgsl.ts`). */
export const deformCountWord = (output: DeformationOutput | undefined) =>
  output && !output.pool ? output.count : 0

/** Names `output` in the transparent span `entry` (output word, then count word), zero when the
 *  span `drawn` nothing. The one writer of them for a span, at its first write and when the pool's
 *  tail is laid out again. */
export function writeSpanDeformation(
  spans: Uint32Array,
  entry: number,
  output: DeformationOutput | undefined,
  drawn: number,
) {
  spans[entry * 4 + 2] = drawn ? deformOutputWord(output) : 0
  spans[entry * 4 + 3] = drawn ? deformCountWord(output) : 0
}

/** Whether a mesh is moved by a skeleton, morph weights or waves. */
const animates = (
  mesh:
    { skeleton?: unknown; waves?: unknown; morphTargetInfluences?: unknown[] } | null | undefined,
) => !!mesh && (!!mesh.skeleton || !!mesh.waves || !!mesh.morphTargetInfluences?.length)

/** Whether a page asks for results by itself: its node animates, the host rewrites its geometry,
 *  or it carries a skin, a morph or a soft source. */
const pageDeforms = (page: PageRec) =>
  animates(page.drawSource?.node) ||
  !!page.drawSource?.dynamic ||
  !!((page.geometryPage?.flags ?? 0) & (FLAG_SOFT_SOURCE | FLAG_SKIN | FLAG_MORPH))

/** Asks whether one of the meshes that own the rows of a placement animates, once per rows for
 *  one pass over roots: every root of a batch reads the same rows, whose meshes can number a
 *  hundred thousand, so asking them again for each root is quadratic. */
export function createRowsAnimate() {
  const known = new Map<object, boolean>()
  return (rows: { sourceModels?: ReadonlySet<object> } | undefined) => {
    if (!rows?.sourceModels) return false
    let animate = known.get(rows)
    if (animate === undefined) {
      animate = false
      for (const mesh of rows.sourceModels) if ((animate = animates(mesh))) break
      known.set(rows, animate)
    }
    return animate
  }
}

/** The vertices of a page, its results' length. */
const pageVertices = (page: PageRec) =>
  page.geometryPage?.vertexCount ?? page.attributes.position?.count ?? 0

/** Whether rows `rows` hold sources none of which can ever be one — sources and no source models:
 *  the parked row of a streamed node's own mesh, which the rows its main cell places draw
 *  (`../../scene/host/prepared/placed.ts`). Its root takes neither a record nor results. */
export const unsourced = (rows: PlacementRows | undefined) => !!rows?.sources && !rows.sourceModels

/** Of an array of pages: whether one deforms by itself, and whether one has vertices to animate. */
const drawnOf = (pages: readonly PageRec[]) => {
  const drawn = pages.filter((page) => pageVertices(page) > 0)
  return { alone: drawn.some(pageDeforms), animated: drawn.length > 0 }
}

/** Which of an array's pages deform by themselves, and whether any does. */
const wantingOf = (list: readonly PageRec[]) => {
  const pages = list.map(pageDeforms)
  return { pages, any: pages.includes(true) }
}

/** Whether a root's pages get results of their own (`assignDeformationOutputs`), asked root after
 *  root: one with vertices deforms by itself, or the meshes owning the root's rows animate. The pages
 *  are read once a primitive, whose placements share one array: read a placement, thousands of
 *  placements of a mesh of thousands of pages held the page's thread for a second a join (#1606). */
export function createRootHasOutputs() {
  const rowsAnimate = createRowsAnimate(),
    known = new WeakMap<readonly PageRec[], ReturnType<typeof drawnOf>>()
  return (root: ClusterRoot<PageRec>) => {
    const rows = root.placement?.rows
    if (unsourced(rows)) return false
    const own = entryOf(known, root.pages, drawnOf)
    return own.alone || (own.animated && rowsAnimate(rows))
  }
}

/** The blocks the roots playing each of `tracks` share for the page list of `root`, kept in
 *  `shared`, made when the first root of that list joins: one a page drawn from its quantized
 *  page, flagged shared (`deformOutputWord`); a page the passes read as floats is drawn at rest.
 *  The blocks made join `blocks`. */
function shareOutputs(
  root: ClusterRoot<PageRec>,
  tracks: readonly BankTrack[],
  shared: SharedOutputs,
  blocks: DeformationOutput[],
) {
  let byTrack = shared.get(root.pages)
  if (!byTrack) shared.set(root.pages, (byTrack = new Map()))
  for (const track of tracks) {
    if (byTrack.has(track)) continue
    let outputs: (DeformationOutput | undefined)[] | undefined
    root.pages.forEach((page, k) => {
      const count = page.geometryPage ? pageVertices(page) : 0
      if (!count) return
      const output: DeformationOutput = { from: 0, count, shared: true }
      blocks.push(output)
      ;(outputs ??= new Array(root.pages.length))[k] = output
    })
    byTrack.set(track, outputs)
  }
}

/**
 * The results of the deformation, in the float pool: one block of floats, eleven a vertex behind
 * two tags, for each page a placement deforms (`ClusterRoot.deformationOutputs`, by the page's
 * rank in the root), so that two placements of one primitive — the rows of a crowd, each with its own
 * pose — never write the same vertices. A page drawn from its quantized page has a block of its
 * own, deformed by its own row; the pages of a geometry the passes read as floats share one block
 * a placement, which one row of the pool's table deforms once (`pooledRows.ts`). A root that can
 * play a bank's tracks (`createRootTracks`) has blocks of its own only for its rows' moving
 * sources, and shares with every root of its page list one block a page for each track
 * (`trackOutputs`, the session's: `bankTracks.ts`), every one of them in one pose. The blocks lie
 * after the records in the pool's tail (`pooledDeformationRows`), their first
 * float set when the tail is laid out. Returns the blocks made, in order.
 */
export function assignDeformationOutputs(
  roots: readonly ClusterRoot<PageRec>[],
  trackOutputs?: SharedOutputs,
) {
  const blocks: DeformationOutput[] = []
  const wanting = new WeakMap<readonly PageRec[], ReturnType<typeof wantingOf>>()
  const rowsAnimate = createRowsAnimate(),
    playable = createRootTracks()
  for (const root of roots) {
    const rows = root.placement?.rows,
      tracks = playable(root)
    if (trackOutputs && tracks.length) shareOutputs(root, tracks, trackOutputs, blocks)
    if (unsourced(rows)) {
      root.deformationOutputs = undefined
      continue
    }
    const want = entryOf(wanting, root.pages, wantingOf)
    // A root playing a bank's tracks deforms by itself only through its rows' sources.
    const animate = rowsAnimate(rows),
      alone = !tracks.length
    // At rest, whatever its pages: none is read again a placement.
    if (!animate && !(alone && want.any)) {
      root.deformationOutputs = undefined
      continue
    }
    // Made on the first float page that deforms: a still root allocates nothing.
    let shared: Map<Geometry['attributes'], DeformationOutput> | undefined
    let outputs: (DeformationOutput | undefined)[] | undefined
    root.pages.forEach((page, k) => {
      const count = animate || (alone && want.pages[k]) ? pageVertices(page) : 0
      if (!count) return
      let output: DeformationOutput | undefined
      if (page.geometryPage) blocks.push((output = { from: 0, count }))
      else {
        output = (shared ??= new Map()).get(page.attributes)
        if (!output) {
          shared.set(
            page.attributes,
            (output = { from: 0, count, pool: { attributes: page.attributes, world: root.world } }),
          )
          blocks.push(output)
        }
      }
      ;(outputs ??= new Array(root.pages.length))[k] = output
    })
    root.deformationOutputs = outputs
  }
  return blocks
}

/** The roots `roots` at rest: none of their pages has results of its own, each read as it lies
 *  (`ClusterRoot.deformationOutputs`), while the deformation module is off. */
export function restOutputs(roots: readonly ClusterRoot<PageRec>[]) {
  for (const root of roots) root.deformationOutputs = undefined
}

/** The placement of `root` — rank `rank` — and its transparent spans pointed at what it reads now,
 *  its record word and its pages' results (`ClusterRoot.deformationOutputs`), as
 *  `followPooledBlocks` points every placement: a root whose bank track started or stopped
 *  animating (`bankTracks.ts`), before the next image's deformation reads them. */
export function followRootBlocks(
  rt: Pick<WebgpuPagesRuntime, 'layout' | 'blendState'>,
  root: ClusterRoot<PageRec>,
  rank: number,
) {
  const { table, dirtySpans } = rt.blendState,
    base = root.packedBase ?? -1
  // Its clusters are decoded from the placement's record each image (`../../visibility/decode/`).
  rt.layout.clusters.placementInfo.mark(rank)
  for (let page = 0; base >= 0 && page < root.pages.length; page++) {
    const output = root.deformationOutputs?.[page]
    const entry = table ? table.entryOf(base + page) : -1,
      drawn = entry < 0 ? 0 : table!.spans[entry * 4 + 1]
    if (!drawn) continue
    writeSpanDeformation(table!.spans, entry, output, drawn)
    dirtySpans.mark(entry)
  }
}

/** The tail of the float pool laid out again moves the deformation block and the result blocks
 *  (`SessionDeformation.place`, `pooledRows.ts`). The placements' records, which name a record and a
 *  block, are made again with their pages' results laid out anew
 *  (`../../geometry/cluster/placementInfo.ts`), and the transparent spans that read a block are
 *  pointed at them again, before the next image's deformation reads them. */
export function followPooledBlocks(rt: Pick<WebgpuPagesRuntime, 'layout' | 'blendState'>) {
  rt.layout.clusters.placementInfo.layOut(rt.layout.selectionRoots.length)
  const { table, dirtySpans } = rt.blendState
  for (let entry = 0; table && entry < table.pageOfEntry.length; entry++) {
    const page = table.pageOfEntry[entry],
      output = page < 0 ? undefined : rt.layout.deformationOutputOf(page)
    if (!output || !table.spans[entry * 4 + 1]) continue
    writeSpanDeformation(table.spans, entry, output, table.spans[entry * 4 + 1])
    dirtySpans.mark(entry)
  }
}
