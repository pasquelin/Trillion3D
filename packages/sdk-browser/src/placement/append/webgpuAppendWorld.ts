/**
 * THE WORLD'S HLOD OF A MODEL JOINS THE WEBGPU SESSION IN PLACE. A world that gains a model cut in
 * cells, cooked with its world HLOD (`geometry/hlod/worldRoots.ts`), draws that model's hidden HLOD 0 cells
 * by their HLOD actors, as a scene opened on it alone does: each actor is a root of the cut
 * (`prepare/worldRoot.ts`) per placement of its model, each posed by its placement's world
 * — a placement added later adds a root an actor as any row grown does (`../growth/growth.ts`) —, their pages catalogued
 * behind those the session holds and laid out in the pool by the functions that take a source's
 * (`growCatalogue`, `growWebgpuPagePool`), its actors' textures taken into the atlas as a source's
 * are (`appendSurfaceTextures`), the pool's cover holding what the open's does. It joins
 * the cut as roots the running cut cannot append — the chain's words follow every placement's
 * (`packWorldLinks`) —: a cut is made beside it over every root (`../growth/webgpuGrowth.ts`), each placement
 * linked to the HLOD 0 cell its row lies in (`linkWorldCells`) when it is made, the roots each held
 * HLOD cell holds following the cells once it is the session's (`coverHeldRoots`). The cut follows one
 * world's chain: a session that draws one already takes no other, and the cells of that model are drawn
 * by their placements alone.
 */
import type { WorldRootsHold } from '../../geometry/hlod/worldRoots.ts'
import { wornRoots } from '../../geometry/hlod/worldRecords.ts'
import { collectedSink } from '../../geometry/selection/collect.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  actorPages,
  worldDagRoots,
  worldFits,
  worldInstances,
} from '../../frame/prepare/worldRoot.ts'
import { followLateActors } from '../../frame/prepare/lateActors.ts'
import { catalogueRefusal } from '../../frame/prepare/catalogueGrowth.ts'
import { appendSurfaceTextures, closed, joinCatalogued } from './webgpuAppend.ts'
import { SESSION_CLOSED as CLOSED } from '../engineSceneUpdates.ts'
import { shut } from '../growth/growthOf.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import type { MatrixElements } from '../../session/host/matrixElements.ts'
import type { BlendCopy } from '../../geometry/cluster/blendCopyContract.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { prepareBlendGrowth } from '../../blend/growth.ts'
import { byRenderOrder, pagedBlendCopiesOf } from '../../frame/prepare/setupCatalogue.ts'
import { graphsArriving } from '../../materials/graph/graphCompiler.ts'

/** The join of a world DAG in flight on each session, settled whatever it answers: a second DAG
 *  that asks to join meanwhile waits for it, then finds the place taken or free. */
const joining = new WeakMap<WebgpuPagesRuntime, Promise<unknown>>()

/** The session draws the world DAG `hold` holds, once its model's sources joined: `undefined` once
 *  its root waits to join the cut — or when there is nothing to draw: no DAG, no actor's surface
 *  built, another DAG the session draws —, else the refusal by name. One DAG joins at a time
 *  (`joining`): two models that join together never both pass the place's test before either
 *  holds it. */
export async function addWebgpuWorldRoots(
  rt: WebgpuPagesRuntime,
  hold: WorldRootsHold,
): Promise<string | undefined> {
  if (shut(rt)) return CLOSED
  if (!hold.dag) return undefined
  for (let ahead = joining.get(rt); ahead; ahead = joining.get(rt)) {
    await ahead
    if (closed(rt)) return CLOSED
  }
  if (rt.context.worldRoots) return undefined
  const join = joinWorldRoots(rt, hold, hold.dag)
  const settled = join.catch(() => undefined)
  joining.set(rt, settled)
  try {
    return await join
  } finally {
    if (joining.get(rt) === settled) joining.delete(rt)
  }
}

/** The copies the actors of `roots` draw blended or transmissive, one per surface and placement, as an
 *  open makes them, held by the session beside those a placement has of its own meshes; `undefined`
 *  when the device refuses what they are drawn by. */
async function worldCopies(
  rt: WebgpuPagesRuntime,
  roots: ClusterRoot<PageRec>[],
  pages: readonly PageRec[],
) {
  const made = new Map<MatrixElements, BlendCopy[]>(),
    copies = pagedBlendCopiesOf(roots, made).sort(byRenderOrder)
  if (!copies.length) return copies
  if (!(await prepareBlendGrowth(rt, rt.gpu.device!, copies, pages))) return undefined
  const { pagedBlendCopies: held } = rt.setup
  for (const [world, own] of made) held.set(world, [...(held.get(world) ?? []), ...own])
  return copies
}

/** `copies`, of a join refused, held no more: the next makes its own. */
function dropCopies(
  { setup: { pagedBlendCopies: held } }: WebgpuPagesRuntime,
  copies: BlendCopy[],
) {
  const gone = new Set(copies)
  for (const [world, own] of held) {
    const kept = own.filter((copy) => !gone.has(copy))
    if (kept.length) held.set(world, kept)
    else if (own.length) held.delete(world)
  }
}

/** `addWebgpuWorldRoots` once the place is the DAG's: nothing else joins one meanwhile. */
async function joinWorldRoots(
  rt: WebgpuPagesRuntime,
  hold: WorldRootsHold,
  dag: NonNullable<WorldRootsHold['dag']>,
): Promise<string | undefined> {
  const { context, layout } = rt
  // Its actors wear the scene's own materials, which carry no graph as built but one a page wrote on
  // them since: the material graph's compiler waited for before any of their programs is read, as a
  // source's join waits for it (`graphsArriving`).
  const arriving = graphsArriving(
    hold.surfaces.map((surface) => surface.graph),
    rt,
  )
  if (arriving) {
    await arriving
    if (closed(rt)) return CLOSED
  }
  const roots = [...layout.selectionRoots, ...(rt.growth?.roots ?? [])]
  if (!worldFits(dag, roots, worldInstances(hold)))
    return 'the world DAG would pass the pages a key names'
  const placed = worldDagRoots(hold, roots)
  // Actors all rows bring no root: the cells' switch joins alone.
  if (!placed.length && dag.actors.length) return undefined
  const into = collectedSink()
  appendAll(into.roots, placed)
  const worn = wornRoots(placed, hold.surfaces)
  appendAll(into.allPages, actorPages([...placed, ...worn]))
  const full = catalogueRefusal(rt, into.allPages)
  if (full) return full
  // Its actors' flattened materials read their atlases from its model's cache, as a source's do.
  for (const surface of hold.surfaces) await appendSurfaceTextures(rt, surface)
  if (closed(rt)) return CLOSED
  const copies = await worldCopies(rt, [...placed, ...worn], into.allPages)
  if (closed(rt)) return CLOSED
  if (!copies) return 'the device refused the transparent pass'
  // The cut its join makes packs its chain and links the placements to it (`worldChain`).
  context.worldRoots = hold
  let coming = true,
    joined = false
  const unfollow = followLateActors(rt, () => coming)
  try {
    const refused = await joinCatalogued(rt, into, copies)
    joined = !refused
    return refused
  } finally {
    coming = false
    if (!joined) {
      context.worldRoots = undefined
      unfollow?.()
      dropCopies(rt, copies)
    }
  }
}
