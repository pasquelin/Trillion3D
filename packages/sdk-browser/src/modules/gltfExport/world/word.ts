import { moduleOff } from '../../../../../sdk-core/src/contracts/errorCodes.ts'
import { worldOfScene } from '../../../session/world/session.ts'
import type { World } from '../../../session/world/world.ts'
import { liveModuleState } from '../../../session/world/liveModuleState.ts'

/**
 * THE GLTF EXPORT MODULE'S WORD, read where an export asks it: the word of the world whose scene
 * `scene` is (`world.modules.state('gltfExport')`), none for a scene of no world or of a world
 * disposed. Refuses `call` while that word holds the module off (`MODULE_OFF`), naming how the
 * source that holds it off switches it on; nothing where it runs or no world holds the scene.
 */
export function refuseGltfExportOff(call: string, scene: object) {
  const state = liveModuleState((worldOfScene(scene) as World | undefined)?.modules, 'gltfExport')
  if (state && !state.enabled) throw moduleOff(call, 'gltfExport', state.by)
}
