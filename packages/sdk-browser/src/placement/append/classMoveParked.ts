/**
 * THE GENERATIONS A CLASS MOVE PARKED (`classMove.ts`), and the one home of `retired`. A generation
 * that leaves — the one its rows drew, or a new one the last write or the pass left out — is parked
 * for good and read by no row's follow any more (`ClusterRoot.retired`), its items drawn no more
 * (`BlendGpuItem.retired`) and counted out of the pass's (`../../blend/drawnItems.ts`) — the pass
 * off once none is left —, in one walk of the items for every generation of a step, each root's
 * write heard by the roots' readers (`rootWritten`), each park and move back by the walks that skip
 * what is retired (`WebgpuBlendState.retireRevision`). It is kept by its source: the move back takes
 * it again in place of a new join, between two images, as a parked row is taken back — a material
 * written blended and opaque again N times holds one generation per class and blended surface,
 * never N, and the tables, the catalogue and the transparent pass's walk stop growing with the
 * writes. One is taken back only while it covers every row its source's live one reads, at the same
 * rows, with an item per blended root: rows grown since have roots it lacks, and one none can take
 * back any more — parked before they grew, or left without the items the pass refused — is let go
 * for good at its source's next park (`keep`, `letGoForGood`): its pages' bytes, its cluster
 * records and the classes they wore, its surfaces out of the census, its roots' local box and the
 * imprints the surface atlas made of it. The source let go
 * (`webgpuRelease.ts`), its parked generations go with it.
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import { rootBlends } from '../../geometry/selection/collectBlend.ts'
import { rootWritten } from '../../geometry/selection/rootsRevision.ts'
import { forgetRowRoots, rootsOfRows } from '../update.ts'
import { settleRoot } from '../hidden.ts'
import { forgetEntry } from '../../frame/render/movedNode.ts'
import { flipWorld, updateWebgpuPlacements } from '../webgpuPlacements.ts'
import { handOverComposed } from '../compose/gpuCompose.ts'
import { noteKeyRecord } from '../../blend/keyRecords.ts'
import { drawnBlendItems, transparentPassOff } from '../../blend/drawnItems.ts'
import { readsVolume } from '../../materials/surface/blendLightSource.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { drawsAsWanted, followBlendedRows, type ClassWant } from './classMoves.ts'
import { leaveCatalogue } from '../../frame/prepare/catalogueGrowth.ts'
import { holdRanks, renumberRanks, type RankMap } from '../ranks/rankMap.ts'

/** A root and its rank among the roots the cut walks. */
export type Ranked = { root: ClusterRoot<PageRec>; rank: number }

/** A generation that leaves, and the source that keeps it parked — none for one whose source
 *  left the session. */
export type Leaving = { source?: DrawSource; roots: readonly Ranked[] }

/** A generation parked: its roots, ranked, the ranks of the blend items it drew, and how many of
 *  them the translucent light volume lit (`TransparentTable.volumeReaders`). */
type Parked = { roots: readonly Ranked[]; items: readonly number[]; readers: number }

const parked = new WeakMap<WebgpuPagesRuntime, Map<DrawSource, Parked[]>>()

/** The generations parked at the ranks a compaction of the session's gives their roots and items
 *  (`../ranks/rankMap.ts`): a parked generation is retired, never let go, so each stays whole — a
 *  root or an item the map would let go leaves its generation all the same, which then never comes
 *  back (`comesBack`). */
function renumberParked(bySource: Map<DrawSource, Parked[]>, { roots, items }: RankMap) {
  for (const list of bySource.values())
    list.forEach(({ roots: ranked, items: drawn, readers }, k) => {
      const held = [...drawn]
      held.length = renumberRanks(held, items)
      list[k] = {
        roots: ranked.flatMap(({ root, rank }) =>
          roots.of(rank) < 0 ? [] : [{ root, rank: roots.of(rank) }],
        ),
        items: held,
        readers,
      }
    })
}

/** The generations `source` parked, the table made at the first, which follows every compaction of
 *  the session's ranks (`renumberParked`). */
function parkedOf(rt: WebgpuPagesRuntime, source: DrawSource) {
  let bySource = parked.get(rt)
  if (!bySource) {
    const made = new Map<DrawSource, Parked[]>()
    parked.set(rt, (bySource = made))
    holdRanks(rt.layout, 'classMoveParked', (map) => renumberParked(made, map))
  }
  let list = bySource.get(source)
  if (!list) bySource.set(source, (list = []))
  return list
}

/** The items of the blend pass standing on the views of the blended roots of each of `leaving`,
 *  drawn no more — their key records written again, the pass's drawn items counted down, and the
 *  readers of the translucent light volume with them —, by generation: one walk of the items.
 *  The last item it drew gone, the pass is turned off (`transparentPassOff`). */
function retireItems(rt: WebgpuPagesRuntime, leaving: readonly Leaving[]) {
  const owner = new Map<object, number>()
  leaving.forEach(({ roots }, k) => {
    for (const { root } of roots) if (rootBlends(root)) owner.set(root.world, k)
  })
  const parked = leaving.map(({ roots }) => ({ roots, items: [] as number[], readers: 0 }))
  if (!owner.size) return parked
  const { blendState } = rt,
    all = blendState.blendGpu,
    drawn = drawnBlendItems(blendState)
  for (let rank = 0; rank < all.length; rank++) {
    const item = all[rank],
      k = owner.get(item.matrix)
    if (k === undefined || item.retired) continue
    item.retired = true
    blendState.retiredItems++
    noteKeyRecord(blendState, rank)
    parked[k].items.push(rank)
    if (readsVolume(item)) parked[k].readers++
  }
  for (const { readers } of parked) countVolumeReaders(blendState, -readers)
  if (drawn > 0 && drawnBlendItems(blendState) === 0) transparentPassOff(rt)
  return parked
}

/** The readers of the translucent light volume the table counts moved by `by`: a generation's,
 *  counted out as it is parked and in again as it is drawn again, so the volume is wanted for
 *  as long as a drawn item reads it, and for no retired one (`../../modules/translucentLightVolume/frame.ts`). */
function countVolumeReaders(blendState: WebgpuPagesRuntime['blendState'], by: number) {
  if (blendState.table) blendState.table.volumeReaders += by
}

/** A park or a move back told to what skips the retired items and roots: the object shadows' walks
 *  (`WebgpuBlendState.retireRevision`), the deformed transparent clusters' rows, written again
 *  without the retired items' (`DeformedEntries.stale`,
 *  `../../modules/deformation/blendedRows.ts`). */
function retiredMoved(rt: WebgpuPagesRuntime) {
  rt.blendState.retireRevision++
  if (rt.vis.deformedEntries) rt.vis.deformedEntries.stale = true
}

/** The records of `roots`, let go for good, let go of their pages' bytes, as a released source's
 *  do, and of the surface their roots wore, and leave the catalogue (`leaveCatalogue`): each packed page of theirs is named to the
 *  cluster residency, which lets their cluster records go and the classes they wore with them
 *  (`../../geometry/cluster/clusterResidency.ts`), and the census counts out the surfaces they
 *  wore, once each — the pages themselves stay where another source reads them
 *  (`webgpuRelease.ts`). Each root lets go of its local box, which every reader of a root let go
 *  skips — parked for good, read by no follow, cloned for no row — or reads as none, and so does
 *  each blended root's item, through it (`pageBox`) and its copy (`BlendCopy.localBox`), with its
 *  world box: an item let go is walked by no pose (`refreshBlendWorlds`), drawn by no pass, and its
 *  key record reads its origin. The box, its primitive's, goes with the last placement that holds
 *  it, and the imprints the surface atlas made of it for a primitive cut at run time with it
 *  (`fromBounds`), where they stayed till the next compaction. */
function letGoForGood(rt: WebgpuPagesRuntime, { roots, items }: Pick<Parked, 'roots' | 'items'>) {
  const { clusters, placement } = rt.layout,
    records: PageRec[] = [],
    gone = new Set<readonly PageRec[]>()
  // Its items are drawn never again either: the next cut made beside drops them with its roots.
  // Each lets go of its world box and of its root's local box, held by it and by its copy.
  for (const rank of items) {
    const item = rt.blendState.blendGpu[rank]
    item.left = true
    forgetEntry(rt.blendState.blendIndex, rank)
    item.pageBox = item.worldBox = item.bounds = undefined
    if (item.copy) item.copy.localBox = undefined
  }
  for (const { root, rank } of roots) {
    const base = placement.baseOfRoot[rank]
    // Never drawn again: the surface its imprints were captured with goes (`ClusterRoot.worn`), and
    // the box a run-time primitive's imprints are made of, as its records' do — its rank stays until
    // the next cut made beside packs the roots without it, counted till then (`rootsLeft`).
    root.worn = undefined
    root.localBox = undefined
    rootWritten(rank)
    forgetEntry(rt.layout.rootIndex, rank)
    if (!root.left) rt.layout.rootsLeft++
    root.left = true
    // Its records are its primitive's, let go once: thousands of placements of thousands of pages
    // each pushed theirs, hundreds of millions, past what an array holds (#1606).
    if (gone.has(root.pages)) continue
    gone.add(root.pages)
    root.pages.forEach((rec, offset) => {
      rec.array = undefined
      if (base !== undefined) clusters.touchPage(base + offset)
      records.push(rec)
    })
  }
  leaveCatalogue(rt, records)
}

/** Whether `generation` can ever be drawn again (`takesBack`): it covers every row of the rows it
 *  reads — one parked before they grew lacks the new rows' roots for good —, with an item a root
 *  where it blends — one the pass refused items to never gains them. */
function comesBack({ roots, items }: Parked) {
  const first = roots[0]?.root
  return (
    !!first &&
    roots.length === (first.placement?.rows.capacity ?? 0) &&
    (!rootBlends(first) || items.length === roots.length)
  )
}

/** `generation` kept by `source` for the move back, unless none can draw it again; those it kept
 *  that none can draw again any more — parked before its rows grew — are let go for good
 *  (`letGoForGood`) and kept no more. What a generation let go holds besides — its roots, records,
 *  items and transparent entries — stays at its ranks until the next cut made beside packs the
 *  session's without them, as a released source's do (`../ranks/compactSession.ts`). */
function keep(rt: WebgpuPagesRuntime, source: DrawSource, generation: Parked) {
  const list = parkedOf(rt, source)
  let kept = 0
  for (const held of list)
    if (comesBack(held)) list[kept++] = held
    else letGoForGood(rt, held)
  list.length = kept
  if (comesBack(generation)) list.push(generation)
  else letGoForGood(rt, generation)
}

/** `leaving` leave for good: parked and read by no row, their copies out of the table keyed by
 *  their views, their deformation records and their items no frame's; each kept by its source for
 *  the move back (`keep`) — one whose source left is let go for good at once (`letGoForGood`). */
export function retire(rt: WebgpuPagesRuntime, leaving: readonly Leaving[]) {
  const flip = flipWorld(rt),
    { setup, layout } = rt
  for (const { roots } of leaving)
    for (const { root, rank } of roots) {
      root.retired = true
      rootWritten(rank)
      settleRoot(root, rank, flip, false, layout.viewHidden)
      setup.pagedBlendCopies.delete(root.world)
      // Its deformation written by no frame while it is parked: its record, its track's play.
      rt.vis.deformation?.retire(rank, true)
    }
  const generations = retireItems(rt, leaving)
  retiredMoved(rt)
  leaving.forEach(({ source }, k) => {
    if (source) keep(rt, source, generations[k])
    else letGoForGood(rt, generations[k])
  })
}

/** `generation` is drawn again: its roots read by its rows — parked or taken as each says, which
 *  the follow of its rows settles (`updateWebgpuPlacements`) —, their deformation records written
 *  again from the next frame, cold, its items drawn and counted among the pass's, its readers of
 *  the translucent light volume among the volume's. */
function revive(rt: WebgpuPagesRuntime, { roots, items, readers }: Parked) {
  for (const { root, rank } of roots) {
    root.retired = false
    rootWritten(rank)
    rt.vis.deformation?.retire(rank, false)
  }
  const { blendState } = rt
  for (const rank of items) {
    const item = blendState.blendGpu[rank]
    item.retired = false
    blendState.retiredItems--
    noteKeyRecord(blendState, rank)
  }
  countVolumeReaders(blendState, readers)
  retiredMoved(rt)
}

/** Whether `generation` stands for every row the live `live` reads, at `source`'s rows, drawn as
 *  `want`, with an item per root where it blends. */
const takesBack = (
  { roots, items }: Parked,
  source: DrawSource,
  want: ClassWant,
  live: readonly Ranked[],
) =>
  roots.length === live.length &&
  roots[0]?.root.placement?.rows === source.rows &&
  drawsAsWanted(roots[0].root, want) &&
  (!rootBlends(roots[0].root) || items.length === roots.length)

/**
 * `source` drawn again in a generation it parked that draws as `want`, in place of a new join: its
 * live generation parked in the same step, between two images — no image without it, none with it
 * twice —, its rows followed as a parked row taken back is, the scene told. False when none it
 * parked can be taken back.
 */
export function takeParked(rt: WebgpuPagesRuntime, source: DrawSource, want: ClassWant) {
  const rows = source.rows,
    list = parked.get(rt)?.get(source)
  if (!rows || !list?.length) return false
  const live = rootsOfRows(rt.layout.selectionRoots, rows).map(({ root, rank }) => ({ root, rank }))
  const at = list.findIndex((generation) => takesBack(generation, source, want, live))
  if (at < 0) return false
  const [back] = list.splice(at, 1)
  retire(rt, [{ source, roots: live }])
  revive(rt, back)
  forgetRowRoots(rt.layout.selectionRoots)
  updateWebgpuPlacements(rt, rows, 0, rows.capacity - 1)
  followBlendedRows(rt, source)
  // The rows a parent composes follow it in the generation drawn again, at their local now.
  handOverComposed(rt, live)
  rt.run.gate.movedInPlace(CAUSE.materialChanged)
  return true
}

/** `source` left the session (`webgpuRelease.ts`): the generations it parked are let go for good,
 *  as its live one is (`letGoForGood`), and kept no more. */
export function releaseParked(rt: WebgpuPagesRuntime, source: DrawSource) {
  const bySource = parked.get(rt),
    list = bySource?.get(source)
  if (!list) return
  bySource!.delete(source)
  for (const generation of list) letGoForGood(rt, generation)
}
