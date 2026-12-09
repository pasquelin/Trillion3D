import { allocatedTextures, listedBytes } from './heldTextures.ts'
import type { ResourceAllocator } from './resourceAllocator.ts'

/** What held textures ask to make the textures `list` names (`createHeldTextures`' request): their
 *  bytes, counted and not made; `what` they are, named where the device's budget refuses them; and
 *  their making on `device` under `label`. */
export function textureRequest<List extends object>(
  device: GPUDevice,
  label: string,
  what: string,
  list: (allocator: ResourceAllocator) => List,
) {
  return {
    asked: listedBytes(list),
    what,
    make: () => allocatedTextures(device, label, list),
  }
}
