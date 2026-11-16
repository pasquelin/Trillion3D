/** THE FORWARD PROGRAMS' REFLECTION GROUP LAYOUT, once a device: what the forward programs that
 *  read the view's reflection bind (`group.ts`, `bindForwardReflection`). */
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import {
  grantsTranslucentReflection,
  translucentReflectionLight,
} from '../../gpu/core/translucentReflection.ts'
import { reflectionEntries } from '../rays/view/layouts.ts'
import { REFLECTION_SKY_LIGHT, REFLECTION_VIEW_BINDING } from '../rays/view/viewLayout.ts'
import { radianceCacheEntries } from './radianceCache/wgsl.ts'

/** The forward programs' reflection group layout, once a device: of the reflection group's bindings (`reflectionLayout`) the ones a forward
 *  fragment reads — the view uniform, level 0 of the depth (the screen segment of a translucent surface's traced shadow reads it,
 *  `vsmScreenSegmentWgsl`) and its levels, the lighting's view and the sky light —, not the depth pyramid nor the lit
 *  image, which only the trace reads, nor the front depth, which the front's traced radiance carries (`FRONT_TRACED_FORMAT`): three of the
 *  fragment stage's sixteen sampled textures spared. On a device that grants the sampled textures (`grantsTranslucentReflection`) the group holds what the
 *  fragments need to reflect the scene (`translucentReflectionWgsl`): the whole depth pyramid, the lit image the last image lit and the radiance cache's resources. */
export const reflectionForwardLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({ entries: reflectionForwardEntries(device) }),
)

/** @internal The entries of `reflectionForwardLayout` on `device`. */
export function reflectionForwardEntries(device: GPUDevice): GPUBindGroupLayoutEntry[] {
  const scene = grantsTranslucentReflection(device)
  const FRAGMENT = GPUShaderStage.FRAGMENT
  return [
    ...reflectionEntries(FRAGMENT, {
      depth: scene ? 'pyramid' : 'level0',
      image: scene,
      front: false,
    }).map((entry) =>
      // The vertex stage works the fog out at each vertex (`fogLaidFar`): it reads the view and the sky light's uniform.
      entry.binding === REFLECTION_VIEW_BINDING || entry.binding === REFLECTION_SKY_LIGHT.params
        ? { ...entry, visibility: GPUShaderStage.VERTEX | FRAGMENT }
        : entry,
    ),
    ...(scene
      ? radianceCacheEntries(translucentReflectionLight(device)).map((entry) => ({
          ...entry,
          visibility: FRAGMENT,
        }))
      : []),
  ]
}
