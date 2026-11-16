import type { DensityVolumeField } from '../../../../sdk-core/src/contracts/densityVolumeOptions.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { heldLightingCache } from './liveShadingGpu.ts'
import type { State } from './liveShadingState.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'

type Settings = (field: DensityVolumeField) => number

/** Whether the volumes' indirect light is darkened by an occlusion: the setting, and an indirect light to darken
 * (`EnableAmbientOcclusion() && UseIndirectLighting()`). */
const ambientOcclusionOn = (settings: Settings, indirectMode: number) =>
  !!settings('densityVolumesAmbientOcclusion') && indirectMode !== 0

/** The voxels of the occlusion of a volume of `resolution` voxels: the resolution over the downsample factor (at least 1/8), held to
 * 1024 by 1024 by 512 (`GetAmbientOcclusionResolution`), the factor made coarser by
 *  the level of detail's. */
function ambientOcclusionResolution(
  resolution: readonly number[],
  factor: number,
  lodFactor: number,
): [number, number, number] {
  const by = Math.max(factor * lodFactor, 0.125)
  return [
    clamp(Math.trunc(resolution[0] / by), 1, 1024),
    clamp(Math.trunc(resolution[1] / by), 1, 1024),
    clamp(Math.trunc(resolution[2] / by), 1, 512),
  ]
}

/**
 * The occlusion texture of a volume, computed by a dispatch of `pipeline` before the passes read it: none (the volume reads one) where
 * the occlusion is off or the volume is a holdout (`DensityVolumeInterface->IsHoldout()`, `:757`). `groupOf` makes the bind
 * group that writes `texture`, the view's words being the rays along each side, the farthest ray's bits and the most steps.
 */
export function ambientOcclusionOf(c: {
  held: State
  device: GPUDevice
  encoder: GPUCommandEncoder
  pipeline: GPUComputePipeline | undefined
  resolution: readonly number[]
  lodFactor: number
  /** The key the volume's occlusion is held by and its label, the volume's record's (`VolumeResources.aoKey`): no text made an image. */
  key: string
  label: string
  holdout: boolean
  settings: Settings
  indirectMode: number
  /** The existence mask of the occlusion's grid of that size (`existenceMaskOf`), none where it is not used or not ready. */
  existenceOf(size: readonly [number, number, number]): GPUTexture | undefined
  groupOf(words: ArrayLike<number>, texture: GPUTexture, mask: GPUTexture | undefined): GPUBindGroup
}) {
  const { held, device, settings } = c
  if (!c.pipeline || c.holdout || !ambientOcclusionOn(settings, c.indirectMode)) {
    // The occlusion is off for this volume: its texture goes with it, found by its key, where each
    // image walked every held resource with a closure and a key made for each.
    const texture = held.caches.get(c.key)
    if (texture) {
      // The image being encoded may still name it.
      retire(device, texture)
      held.caches.delete(c.key)
    }
    return undefined
  }
  const size = ambientOcclusionResolution(
    c.resolution,
    settings('densityVolumesAmbientOcclusionDownsampleFactor'),
    c.lodFactor,
  )
  const texture = heldLightingCache(held.caches, device, c.key, size, c.label)
  // The farthest ray is held to the shadow rays' and the most steps to the march's (`:76`, `:81`).
  const distance = new Uint32Array(
    new Float32Array([
      Math.min(
        settings('densityVolumesAmbientOcclusionMaxTraceDistance'),
        settings('densityVolumesMaxShadowTraceDistance'),
      ),
    ]).buffer,
  )[0]
  const words = [
    settings('densityVolumesAmbientOcclusionRayCountX'),
    settings('densityVolumesAmbientOcclusionRayCountY'),
    distance,
    Math.min(
      settings('densityVolumesAmbientOcclusionMaxStepCount'),
      settings('densityVolumesMaxStepCount'),
    ),
    0,
    0,
    0,
    0,
  ]
  const mask = c.existenceOf(size)
  const pass = c.encoder.beginComputePass({ label: 'Trillion3D density volume occlusion' })
  pass.setPipeline(c.pipeline)
  pass.setBindGroup(0, c.groupOf(words, texture, mask))
  pass.dispatchWorkgroups(ceilDiv(size[0], 4), ceilDiv(size[1], 4), ceilDiv(size[2], 4))
  pass.end()
  return texture
}
