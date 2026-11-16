import { topOf } from '../../../../../sdk-core/src/world/object/hangsUnder.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { worldOfScene } from '../../../session/world/session.ts'
import type { World } from '../../../session/world/world.ts'
import type { WorldSettings } from '../../../session/world/settings.ts'

/**
 * THE FOLIAGE MODULE'S WORD ON A WORLD. Its copies that scale with the density find their world by
 * its settings (`session/world/models/copyDensity.ts`): the worlds whose module is off are held by
 * them (`offIn`), written by the module's life alone (`turnFoliage`, `createFoliageLife`) and read
 * live by the density (`foliageDrawnIn`) — a world that never switched it off draws them. A call
 * that needs the module — a model's surface read, a query at once over the surfaces held — is
 * refused by the world's own word, which names who holds it off (`refuseModuleOff`).
 */
const offIn = new WeakSet<WorldSettings>()

/** Whether the copies that scale with the density of the world whose settings are `settings` are
 *  drawn at its density: its foliage module runs. */
export const foliageDrawnIn = (settings: WorldSettings) => !offIn.has(settings)

/** The foliage module of the world whose settings are `settings` turned on or off. */
export const turnFoliage = (settings: WorldSettings, on: boolean) =>
  void (on ? offIn.delete(settings) : offIn.add(settings))

/** The reader of the words of the world whose scene holds `node` now (`world.modules`), which a
 *  call that needs the foliage module is refused by (`refuseModuleOff`): none under no world's
 *  scene. The scene is found once, at the call, while `node` stands: a read the node outlives not —
 *  destroyed while its surface was read — reads its world's word all the same, never the destroyed
 *  node. */
export function foliageWordsOf(node: Object3D) {
  const scene = topOf(node)
  return () => (worldOfScene(scene) as World | undefined)?.modules
}
