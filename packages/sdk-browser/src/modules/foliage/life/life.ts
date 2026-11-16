import { moduleOff } from '../../../../../sdk-core/src/contracts/errorCodes.ts'
import type { ModuleReason } from '../../../../../sdk-core/src/modules/descriptor.ts'
import { families } from '../../../session/host/families.ts'
import { turnFoliage } from '../world/word.ts'
import type { LoadedModel } from '../../../session/world/models/loadedModel.ts'
import type { WorldSettings } from '../../../session/world/settings.ts'
import type { FoliageLife } from '../../../session/world/worldModules.ts'

/**
 * THE FOLIAGE MODULE'S LIFE IN A WORLD (`FoliageLife`): each turn writes the module's word on the
 * world whose settings are `settings` (`turnFoliage`), which its copies that scale with the density
 * read, and writes those copies again (`densityTurned`, the copies' family's where it arrived: no
 * copy came before it) — drawn at its density while the module runs, none of them while it is off
 * —, and the stop lets go of the surfaces the models of its scene hold (`models`, a read on its way
 * refused by the stop's own `MODULE_OFF`, naming who held it off: `offBy`;
 * `releaseSurface`, the surfaces' family's where it arrived), a read of one on its way stopped:
 * `model.surface()` reads them again once the module runs. A world being disposed (`disposed`)
 * turns nothing: its scene names no world from then on.
 */
export function createFoliageLife(
  settings: WorldSettings,
  models: () => ReadonlySet<LoadedModel>,
  disposed: () => boolean,
  offBy: () => ModuleReason,
): FoliageLife {
  return {
    start() {
      if (disposed()) return
      turnFoliage(settings, true)
      families.modelCopies.held()?.densityTurned(settings)
    },
    stop() {
      if (disposed()) return
      turnFoliage(settings, false)
      families.modelCopies.held()?.densityTurned(settings)
      const surfaces = families.modelSurface.held()
      if (!surfaces) return
      // A read on its way is refused by the stop's own word, built as it runs.
      const reason = moduleOff('model.surface()', 'foliage', offBy())
      for (const model of models()) surfaces.releaseSurface(model, reason)
    },
  }
}
