/**
 * THE WORLD DAG OF A MODEL JOINS THE WEBGPU SESSION IN PLACE. A world that gains a model cut in
 * cells, cooked with its world HLOD (`geometry/hlod/worldRoots.ts`), draws that model's hidden HLOD 0 cells
 * by their HLOD actors, as a scene opened on it alone does: the DAG is the cut's one world root
 * (`prepare/worldRoot.ts`), a root per placement of its model, each posed by its placement's world
 * — a placement added later adds a root as any row grown does (`../growth/growth.ts`) —, its pages catalogued
 * behind those the session holds and laid out in the pool by the functions that take a source's
 * (`growCatalogue`, `growWebgpuPagePool`), its actors' textures taken into the atlas as a source's
 * are (`appendSurfaceTextures`), the pool's cover holding what the open's does. It joins
 * the cut as a root the running cut cannot append — its links reach every placement
 * (`packWorldLinks`) —: a cut is made beside it over every root (`../growth/webgpuGrowth.ts`), each placement
 * linked to the HLOD 0 cell its row lies in (`linkWorldCells`) when it is made, the roots each held
 * HLOD cell holds following the cells once it is the session's (`coverHeldRoots`). The cut draws one
 * world DAG: a session that draws one already takes no other, and the cells of that model are drawn
 * by their placements alone.
 */
import type { WorldRootsHold } from '../../geometry/hlod/worldRoots.ts'
import { collectedSink } from '../../geometry/selection/collect.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { worldDagRoots, worldFits, worldInstances } from '../../frame/prepare/worldRoot.ts'
import { catalogueRefusal } from '../../frame/prepare/catalogueGrowth.ts'
import { appendSurfaceTextures, closed, joinCatalogued } from './webgpuAppend.ts'
import { SESSION_CLOSED as CLOSED } from '../engineSceneUpdates.ts'
import { shut } from '../growth/growthOf.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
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
  if (!placed.length) return undefined
  const into = collectedSink()
  appendAll(into.roots, placed)
  appendAll(into.allPages, placed[0].pages)
  const full = catalogueRefusal(rt, into.allPages)
  if (full) return full
  // Its actors' flattened materials read their atlases from its model's cache, as a source's do.
  for (const surface of hold.surfaces) await appendSurfaceTextures(rt, surface)
  if (closed(rt)) return CLOSED
  const refused = await joinCatalogued(rt, into, [])
  // The cut that packs it links the placements to its objects, and the cells it draws far read it.
  if (!refused) context.worldRoots = hold
  return refused
}
