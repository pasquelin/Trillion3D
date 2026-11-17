import type { CloudMaterial } from '../../../../../sdk-core/src/modules/sky/cloudMaterial.ts'
import { sequentialEntries } from '../../../gpu/core/computeBindings.ts'
import { CLOUD_MATERIAL_FLOATS, packCloudMaterial } from './materialWgsl.ts'
import { cloudSampler, createCloudTextures } from './textures.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { sameValues } from '../../../../../math/src/matrix/matrixElements.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import {
  outcomeApart,
  trackSwapped,
  type LandingGate,
} from '../../../lighting/deferred/compileLedger.ts'

/**
 * THE CLOUD MATERIAL ON THE GPU, one for a world's clouds part: the material's block, its five
 * generated textures (`createCloudTextures`) and the sampler it reads them through, as the seven
 * bindings of the group that holds them (`cloudMaterialLayoutEntries`, from binding 0: the view
 * tracing, the sky light's capture and the shadow maps bind them at the same place). The textures
 * are generated off the frame, on the device's queue; until they land `entries` is none and no pass
 * that reads the material runs. They land as a program swapped in does (`followLanding`): in the
 * device's ledger meanwhile, so a page's read waits for them (`swapsSettled`), and `gate` told once
 * they land (`programLanded`), so a view at rest is drawn again with its clouds. The block is
 * written again when the material's settings change.
 */
export interface CloudMaterialGpu {
  /** The seven bindings, once the textures are generated; none before. */
  readonly entries: readonly GPUBindGroupEntry[] | undefined
  /** Writes the block of `material` where it differs from the one held. */
  update(material: CloudMaterial): void
  /** Makes the sampler again with `maxAnisotropy` reads at most (`textureMaxAnisotropy`) and the
   *  bindings with it; true when it moved, the bindings then a new array. */
  setAnisotropy(maxAnisotropy: number): boolean
  /** Gives back the block and every texture made, each retired with the image that may still bind
   *  it; a texture of a generation still in flight goes as it is made. */
  dispose(): void
}

export function createCloudMaterialGpu(
  device: GPUDevice,
  failed: (error: unknown) => void,
  maxAnisotropy: number,
  gate: LandingGate,
): CloudMaterialGpu {
  const block = device.createBuffer({
    label: 'Trillion3D cloud material',
    size: CLOUD_MATERIAL_FLOATS * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  let sampler = device.createSampler(cloudSampler(maxAnisotropy))
  const packed = new Float32Array(CLOUD_MATERIAL_FLOATS)
  const held = new Float32Array(CLOUD_MATERIAL_FLOATS)
  let written = false,
    disposed = false,
    entries: readonly GPUBindGroupEntry[] | undefined
  const views: GPUTextureView[] = []
  // Each texture as it is made, the material's from then on: one made once it was let go is bound
  // by no image and goes at once.
  const owned: GPUTexture[] = []
  const own = (texture: GPUTexture) => void (disposed ? texture.destroy() : owned.push(texture))
  const bind = () => sequentialEntries([{ buffer: block }, ...views, sampler])
  // The ledger follows the generation itself, its outcome handled apart (`outcomeApart`): a failed
  // one is no landing, and owes a page's read no image.
  const generated = outcomeApart(
    createCloudTextures(device, own),
    (made) => {
      if (disposed) return
      views.push(
        made.noise.createView(),
        made.pattern.createView(),
        made.profile.createView(),
        made.mask.createView(),
        made.lightning.createView(),
      )
      entries = bind()
      // Landed off the frame, where no image asks for them: the view is drawn again with them.
      gate.resourcesChanged(CAUSE.programLanded)
    },
    (error: unknown) => {
      // Never bound — what a landing that threw bound is unbound —: those made go at once.
      entries = undefined
      views.length = 0
      for (const texture of owned) texture.destroy()
      owned.length = 0
      failed(error)
    },
  )
  trackSwapped(device, generated, 'Trillion3D cloud material')
  return {
    get entries() {
      return entries
    },
    update(material) {
      packCloudMaterial(packed, material)
      if (written && sameValues(packed, held)) return
      held.set(packed)
      written = true
      device.queue.writeBuffer(block, 0, packed)
    },
    setAnisotropy(next) {
      if (next === maxAnisotropy) return false
      maxAnisotropy = next
      sampler = device.createSampler(cloudSampler(maxAnisotropy))
      if (entries) entries = bind()
      return true
    },
    dispose() {
      disposed = true
      entries = undefined
      // Retired: an image still being encoded may bind them.
      for (const texture of owned) retire(device, texture)
      owned.length = 0
      retire(device, block)
    },
  }
}
