import { appendAll } from '../../../../../math/src/sequence/lists.ts'
import type { SlotGate } from '../../../session/world/worldModules.ts'
import type { TerrainSamples } from '../samples.ts'
import type { Terrain } from '../terrain.ts'
import type { CheckedBlades } from './grassOptions.ts'

/**
 * ONE VARIETY OF BLADES A TERRAIN'S GRASS GROWS, as the GPU's code reads it: the terrain it grows
 * on (`land`, its world matrix placing it) and the samples it reads — heights, weights, holes and
 * the writes each component counts (`TerrainSamples.revisions`) —, the painted layer whose weight
 * grows it by its rank and its name, its grass's name, which seeds its blades, its variety checked
 * and frozen, and the world's grass density it is drawn at (`world.foliage.grassDensityScale`, 1
 * where it scales with none): a factor the GPU's code reads, nothing grown again on the CPU.
 */
export interface GrassBladesEntry {
  readonly land: Terrain
  readonly samples: TerrainSamples
  readonly layer: number
  readonly layerName: string
  readonly grass: string
  readonly variety: CheckedBlades
  densityScale: number
}

/**
 * THE BLADES OF A WORLD'S TERRAINS, one for the world's life, held by its terrains
 * (`WorldTerrains.blades`) and handed by reference to every session it opens
 * (`EngineContext.grassBladesGate`), so each reads it live: whether the terrain module and its
 * part `grass` run (`drawn`, written by the terrains alone as the module turns), every variety of
 * blades its grass holds (`entries`, in the order made) and the changes they had (`revision`: one
 * more at each entry held or let go and each density written), which the GPU's tables are built
 * again from. Empty, or not drawn, the blades' code is never fetched (`./wanted.ts`).
 */
export interface GrassBladesStore extends SlotGate {
  readonly entries: GrassBladesEntry[]
  revision: number
}

/** `entries` held in `store`; returns what lets them go, once — what a grass's end runs. */
export function holdBlades(store: GrassBladesStore, entries: readonly GrassBladesEntry[]) {
  if (!entries.length) return () => {}
  appendAll(store.entries, entries)
  store.revision++
  let held = true
  return () => {
    if (!held) return
    held = false
    const all = store.entries
    let kept = 0
    for (let k = 0; k < all.length; k++) if (!entries.includes(all[k]!)) all[kept++] = all[k]!
    all.length = kept
    store.revision++
  }
}

/** The world's grass density written into `entries` — those that scale with it —: one more change
 *  of `store` where one moved, nothing grown again. */
export function writeBladesDensity(
  store: GrassBladesStore,
  entries: readonly GrassBladesEntry[],
  density: number,
) {
  let moved = false
  for (const entry of entries)
    if (entry.variety.enableDensityScaling && entry.densityScale !== density) {
      entry.densityScale = density
      moved = true
    }
  if (moved) store.revision++
  return moved
}
