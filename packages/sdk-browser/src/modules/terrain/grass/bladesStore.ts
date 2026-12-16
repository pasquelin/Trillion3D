import { appendAll } from '../../../../../math/src/sequence/lists.ts'
import type { TerrainSamples } from '../samples.ts'
import type { Terrain } from '../terrain.ts'
import type { CheckedBlades } from './grassOptions.ts'
import type { MeadowPushers } from './blades/pushersApi.ts'
import type { LoadedModel } from '../../../session/world/models/loadedModel.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { PusherSources } from './blades/pusherList.ts'

/**
 * ONE VARIETY OF BLADES A TERRAIN'S GRASS GROWS, as the GPU's code reads it: the terrain it grows
 * on (`land`, its world matrix placing it) and the samples it reads — heights, weights, holes, the
 * painted layers and their names, and the writes each component counts
 * (`TerrainSamples.revisions`) —, the rank of the painted layer whose weight grows it, its grass's
 * name, which seeds its blades, its variety checked and frozen, and its grass's page pushers
 * (`TerrainGrass.addPusher`), which bend its blades with the world's bodies. The world's grass density is
 * the session's own setting (`EngineContext.grassDensityScale`, written live from
 * `world.foliage`), a factor of the varieties that scale with it (`variety.enableDensityScaling`):
 * nothing here moves with it, nothing is grown again on the CPU.
 */
export interface GrassBladesEntry {
  readonly land: Terrain
  readonly samples: TerrainSamples
  readonly layer: number
  readonly grass: string
  /** Replaced whole, never written into, by a change of its fields (`TerrainGrass.setVariety`,
   *  `changeBlades`): the store's `revision` tells it. */
  variety: CheckedBlades
  /** Its grass's page pushers, one list for all of the grass's varieties. */
  readonly pushers: MeadowPushers
  /** Whether its terrain wears the copy of its material its ground cover covers
   *  (`groundCover.ts`), written as the cover dresses it: where it does not, the surface holds
   *  none of its fine grass, and a step lays none (`laysGrass`). */
  covered?: boolean
}

/**
 * THE BLADES OF A WORLD'S TERRAINS, one for the world's life, held by its terrains
 * (`WorldTerrains.blades`) and handed by reference to every session it opens
 * (`EngineContext.grassBlades`), so each reads it live: every variety of blades a growing grass
 * holds (`entries`, in the order held) — a grass grows while the terrain module and its part
 * `grass` run, so none is held while either is off — and the changes they had (`revision`: one
 * more at each grass's varieties held or let go, and at each held variety's fields changed —
 * `GrassBladesEntry.variety` replaced —), which the GPU's tables and uniforms are read again from;
 * a change grows nothing again: no blade is seeded anew on the CPU, no clipmap is sent again.
 * Empty, the blades' code is never fetched (`./wanted.ts`).
 */
export interface GrassBladesStore {
  readonly entries: GrassBladesEntry[]
  revision: number
  /** What pushes the blades beside the grasses' page pushers, read again at each image
   *  (`GrassPusherReads`): installed by the world once its physics and its controls are made
   *  (`../../../session/world/grassPushers.ts`), none in a world of no controls. */
  pushers: ((into: GrassPusherReads) => void) | null
  /** The models the world's scene holds now, read once an image of the world for the objects that
   *  clear the blades under them (`undersideObjects.ts`): installed by the world with its runtime,
   *  none in a world that installs none — nothing cleared then. */
  models?: (() => Iterable<LoadedModel>) | null
  /** The meshes the world's scene draws now — a page's own made in code among them —, read with
   *  the models (`models`): installed by the world with its runtime, none else. */
  meshes?: (() => Iterable<Mesh>) | null
}

/** What pushes a world's blades at an image beside its page pushers: the moving bodies and the
 *  possessed character about a point (`PhysicsSession.bodiesNear`) while its physics runs, else
 *  the character the controls hold in hand, standing where it was put. Written in place, into the
 *  pushers' own sources (`PusherSources`). */
export type GrassPusherReads = {
  -readonly [K in 'bodiesNear' | 'character']: PusherSources[K]
}

/** `entries` added to `list`, `moved` told; returns what takes them out of it again, once, `moved`
 *  told again — the world's blades' and a terrain's ground cover's hold (`holdBlades`,
 *  `holdGroundCover`). */
export function holdEntries(
  list: GrassBladesEntry[],
  entries: readonly GrassBladesEntry[],
  moved: () => void,
) {
  appendAll(list, entries)
  moved()
  let held = true
  return () => {
    if (!held) return
    held = false
    let kept = 0
    for (let k = 0; k < list.length; k++) if (!entries.includes(list[k]!)) list[kept++] = list[k]!
    list.length = kept
    moved()
  }
}

/** `entries` held in `store`; returns what lets them go, once — what a grass's release and end
 *  run. */
export function holdBlades(store: GrassBladesStore, entries: readonly GrassBladesEntry[]) {
  if (!entries.length) return () => {}
  return holdEntries(store.entries, entries, () => store.revision++)
}

/** `entry`'s variety replaced by `variety` (`TerrainGrass.setVariety`): one more change of `store`
 *  where it holds `entry`; one it does not hold — its grass not growing — or none — a world of no
 *  modules — reads it when held. */
export function changeBlades(
  store: GrassBladesStore | undefined,
  entry: GrassBladesEntry,
  variety: CheckedBlades,
) {
  entry.variety = variety
  if (store?.entries.includes(entry)) store.revision++
}
