import { worldOfScene } from '../../../session/world/session.ts'
import type { World } from '../../../session/world/world.ts'
import { refuseModuleOff } from '../../../session/world/liveModuleState.ts'

/**
 * THE GLTF EXPORT MODULE'S WORD, read where an export asks it: the word of the world whose scene
 * `scene` is (`world.modules.state('gltfExport')`), none for a scene of no world or of a world
 * disposed. Refuses `call` while that word holds the module off (`MODULE_OFF`), naming how the
 * source that holds it off switches it on; nothing where it runs or no world holds the scene.
 */
export const refuseGltfExportOff = (call: string, scene: object) =>
  refuseModuleOff(call, 'gltfExport', (worldOfScene(scene) as World | undefined)?.modules)
