import { moduleOff } from '../../../../../sdk-core/src/contracts/errorCodes.ts'
import type { ModuleState } from '../../../../../sdk-core/src/modules/descriptor.ts'
import { topOf } from '../../../../../sdk-core/src/world/object/hangsUnder.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { worldOfScene } from '../../../session/world/session.ts'
import type { World } from '../../../session/world/world.ts'
import type { WorldSettings } from '../../../session/world/settings.ts'
import { liveModuleState } from '../../../session/world/liveModuleState.ts'

/**
 * THE FOLIAGE MODULE'S WORD ON A WORLD. Its copies that scale with the density find their world by
 * its settings (`session/world/models/copyDensity.ts`): the worlds whose module is off are held by
 * them (`offIn`), written by the module's life alone (`turnFoliage`, `createFoliageLife`) and read
 * live by the density (`foliageDrawnIn`) — a world that never switched it off draws them. A call
 * that needs the module — a model's surface read, a query at once over the surfaces held — reads
 * the world's own word, which names who holds it off (`world.modules.state('foliage')`,
 * `refuseFoliageOff`).
 */
const offIn = new WeakSet<WorldSettings>()

/** Whether the copies that scale with the density of the world whose settings are `settings` are
 *  drawn at its density: its foliage module runs. */
export const foliageDrawnIn = (settings: WorldSettings) => !offIn.has(settings)

/** The foliage module of the world whose settings are `settings` turned on or off. */
export const turnFoliage = (settings: WorldSettings, on: boolean) =>
  void (on ? offIn.delete(settings) : offIn.add(settings))

/** Refuses `call` while the foliage module whose word `state` reads is off (`MODULE_OFF`), naming
 *  how the source that holds it off switches it on; nothing where it runs or no world holds it. */
export function refuseFoliageOff(call: string, state: ModuleState | undefined) {
  if (state && !state.enabled) throw moduleOff(call, 'foliage', state.by)
}

/** The reader of the foliage module's word in the world whose scene holds `node` now
 *  (`world.modules.state`): none under no world's scene, or once that world is disposed. The scene
 *  is found once, at the call, while `node` stands: a read the node outlives not — destroyed while
 *  its surface was read — reads its world's word all the same, never the destroyed node. */
export function foliageWordOf(node: Object3D) {
  const scene = topOf(node)
  return () => liveModuleState((worldOfScene(scene) as World | undefined)?.modules, 'foliage')
}
