import { topOf } from '../../../../../sdk-core/src/world/object/hangsUnder.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { worldOfScene } from '../../../session/world/session.ts'
import type { World } from '../../../session/world/world.ts'
import { refuseModuleOff } from '../../../session/world/liveModuleState.ts'

/** The words of the world whose scene `scene` is, none for a scene of no world. */
const wordsOf = (scene: object) => (worldOfScene(scene) as World | undefined)?.modules

/**
 * THE GLTF EXPORT MODULE'S WORD, read where an export asks it: the words of the world whose scene
 * `scene` is, and of the world whose scene holds `root` — the subtree written, which may stand in
 * another world's scene than the one asked (`world.modules.state('gltfExport')`) —, none for a scene
 * of no world or of a world disposed. Refuses `call` while either holds the module off
 * (`MODULE_OFF`), naming how the source that holds it off switches it on; nothing where it runs or
 * no world holds them.
 */
export function refuseGltfExportOff(call: string, scene: object, root: Object3D) {
  refuseModuleOff(call, 'gltfExport', wordsOf(scene))
  const top = topOf(root)
  if (top !== scene) refuseModuleOff(call, 'gltfExport', wordsOf(top))
}
