/** THE TRACED VIEW'S GROUP LAYOUTS, once a device: the reflection group (`viewLayout.ts`) every
 *  traced ray binds beside its own, as the reflections' trace, the bounce, the shadows' traces, the
 *  sky light's trace, the sampled lighting, the hair, the water and the ambient occlusion read it;
 *  the forward programs' own is the reflections' (`../../reflections/forwardLayout.ts`). */
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import {
  COMPUTE,
  computeBufferEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import { skyLightReadLayoutEntries } from '../../../modules/sky/skyLight/read.ts'
import { hizDepthEntries, hizLevelZeroEntries } from '../../../visibility/hiz/gpu/pyramidTexture.ts'
import {
  REFLECTION_DEPTH_BINDING,
  REFLECTION_FRONT_BINDING,
  REFLECTION_IMAGE_BINDING,
  REFLECTION_LIGHT_VIEW_BINDING,
  REFLECTION_SKY_LIGHT,
  REFLECTION_VIEW_BINDING,
  REFLECTION_VIEW_BYTES,
} from './viewLayout.ts'

/** The parts of the reflection group a layout holds beside the view, the lighting's view and the sky light, which every layout holds: the depth (the whole
 *  pyramid, its first level alone, or none), the lit image the last image lit and the transparents' front depth. */
interface ReflectionParts {
  depth: 'pyramid' | 'level0' | 'none'
  image: boolean
  front: boolean
}

/** The entries of the reflection group (`reflectionBindingsWgsl`) as `visibility` sees them, holding `parts`, in the group's order: the view uniform, the depth
 *  (`hizDepthEntries`), the lighting's view, the lit image (`hdrTargetDescriptor`), the front depth, the sky light. */
export const reflectionEntries = (visibility: GPUShaderStageFlags, parts: ReflectionParts) => [
  computeUniformEntry(
    REFLECTION_VIEW_BINDING,
    { minBindingSize: REFLECTION_VIEW_BYTES },
    visibility,
  ),
  ...(parts.depth === 'pyramid' ? hizDepthEntries(REFLECTION_DEPTH_BINDING, visibility) : []),
  ...(parts.depth === 'level0' ? hizLevelZeroEntries(REFLECTION_DEPTH_BINDING, visibility) : []),
  computeBufferEntry(REFLECTION_LIGHT_VIEW_BINDING, 'uniform', visibility),
  ...(parts.image
    ? [computeTextureEntry(REFLECTION_IMAGE_BINDING, 'float', '2d', visibility)]
    : []),
  // The transparents' front depth, a depth texture read as the float it holds.
  ...(parts.front
    ? [computeTextureEntry(REFLECTION_FRONT_BINDING, 'unfilterable-float', '2d', visibility)]
    : []),
  // The sky light: its cubes, sampler, harmonics and the view's uniform.
  ...skyLightReadLayoutEntries(REFLECTION_SKY_LIGHT, visibility),
]

/** The reflection group's layout (`reflectionBindingsWgsl`), once a device: the view uniform, then the
 *  depth pyramid, the lighting's view and the lit image the last image lit, the front depth, read by compute and fragment stages. */
export const reflectionLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    entries: reflectionEntries(COMPUTE | GPUShaderStage.FRAGMENT, {
      depth: 'pyramid',
      image: true,
      front: true,
    }),
  }),
)

/** The reflection group layout of the hit lighting's first pass, once a device: of the reflection group's bindings (`reflectionLayout`) all but the lit image, which
 *  only the passes that read a hit's screen light read (`reflectionHeld`): one of the compute stage's sixteen sampled textures spared, which the light profiles' atlas takes. */
export const reflectionHitLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    entries: reflectionEntries(COMPUTE, { depth: 'pyramid', image: false, front: true }),
  }),
)

/** The reflection group layout of the screen probes' scene stages, once a device: of the reflection group's bindings (`reflectionLayout`) the ones a ray
 *  answered by the scene reads — the view uniform, the lighting's view and the sky light —, not the depth, the lit image nor the front depth, which only the
 *  screen's trace and the pixels read: four of the compute stage's sixteen sampled textures spared, which the fog laid over the rays needs. */
export const reflectionSceneLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    entries: reflectionEntries(COMPUTE, { depth: 'none', image: false, front: false }),
  }),
)
