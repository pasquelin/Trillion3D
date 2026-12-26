import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { noteContentWrite } from '../../../../../sdk-core/src/scene/core/nodeEdits.ts'
import { topOf } from '../../../../../sdk-core/src/world/object/hangsUnder.ts'
import { worldOfScene, worldPartsOf } from '../session.ts'
import type { WorldSettings } from '../settings.ts'
import type { ModelInstances } from './modelInstances.ts'
import { foliageDrawnIn } from '../../../modules/foliage/world/engine.ts'

/**
 * THE FOLIAGE'S DENSITY THE COPIES OF MODELS' INSTANCES ARE DRAWN AT (`enableDensityScaling`): their
 * world's setting (`world.foliage.foliageDensityScale`, the preset's or the page's), which the
 * first copies that scale with it in a world follow from then on — a new value writes each of them
 * again (`SceneLink.instances`) and nothing else. Out of
 * a world, and for copies that scale with none, every copy is drawn. While the world's foliage
 * module is off they are drawn at a density of 0, none of them, the setting kept as written, and
 * each turn of the module writes them again (`densityTurned`). Cost: nothing in the core, and
 * nothing while no copy scales with it.
 */
const following = new WeakMap<WorldSettings, Set<ModelInstances>>(),
  heldIn = new WeakMap<ModelInstances, Set<ModelInstances>>()

/** The settings of the world whose scene holds `node`, none out of a world. */
export function settingsOf(node: Object3D): WorldSettings | undefined {
  const world = worldOfScene(topOf(node))
  return world && worldPartsOf(world)?.switches.settings
}

/** The settings whose density `model`'s copies are drawn at: its world's where it scales with it,
 *  none else. */
export const scalingSettings = (model: ModelInstances): WorldSettings | undefined =>
  model.enableDensityScaling ? settingsOf(model) : undefined

/** The density the copies that scale with it are drawn at in the world whose settings are
 *  `settings`: the setting while that world's foliage module runs (`foliageDrawnIn`), 0 — none
 *  drawn — while it is off. */
export const densityIn = (settings: WorldSettings) =>
  foliageDrawnIn(settings) ? settings.get('foliageDensityScale') : 0

/** Writes again every copies of `held` that hold one: a new density, or a turn of the foliage
 *  module, changes which of them are drawn. */
function writeAgain(held: ReadonlySet<ModelInstances>) {
  for (const copies of held)
    if (copies.count > 0) {
      // One out of the scene hears no link: it reads the note as it comes back.
      noteContentWrite(copies)
      copies._link?.instances?.(copies, 0, copies.count - 1)
    }
}

/** The foliage module of the world whose settings are `settings` turned: the copies that scale with
 *  the density there written again, drawn at the density the module now says (`densityIn`). */
export function densityTurned(settings: WorldSettings) {
  const held = following.get(settings)
  if (held) writeAgain(held)
}

/** The density `model`'s copies are drawn at, 1 where it scales with none or stands in no world —
 *  a new value then writes it no more —: what a write of its rows reads, which follows it from then
 *  on (a query reads it with `scalingSettings` and follows nothing). */
export function densityOf(model: ModelInstances) {
  const settings = scalingSettings(model)
  if (!settings) {
    forgetDensity(model)
    return 1
  }
  let scaling = following.get(settings)
  if (!scaling) {
    const held = (scaling = new Set())
    following.set(settings, held)
    // Off, the copies are drawn none whatever the density: a new one changes nothing of them.
    settings.watch('foliageDensityScale', () => {
      if (foliageDrawnIn(settings)) writeAgain(held)
    })
  }
  scaling.add(model)
  heldIn.set(model, scaling)
  return densityIn(settings)
}

/** `model` destroyed: a new density writes it no more. */
export function forgetDensity(model: ModelInstances) {
  heldIn.get(model)?.delete(model)
  heldIn.delete(model)
}
