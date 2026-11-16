import type { GpuHiz, HizDepth } from '../../../visibility/hiz/gpu/types.ts'
import { hizDepthBindEntries } from '../../../visibility/hiz/gpu/pyramidTexture.ts'
import type { GlobalFieldRead } from '../../distanceField/view.ts'
import type { ScreenReflection } from '../../reflections/gpu.ts'
import { skyLightReadBindEntries, type SkyLightReadSet } from '../../../modules/sky/read/engine.ts'
import { heldProgramGroup, keptProgramGroup } from '../../../gpu/bind/programGroups.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { ScreenProbeView } from '../../../modules/bounce/engine.ts'
import { reflectionHitLayout, reflectionLayout, reflectionSceneLayout } from './layouts.ts'
import {
  REFLECTION_DEPTH_BINDING,
  REFLECTION_FRONT_BINDING,
  REFLECTION_IMAGE_BINDING,
  REFLECTION_LIGHT_VIEW_BINDING,
  REFLECTION_SKY_LIGHT,
  REFLECTION_VIEW_BINDING,
} from './viewLayout.ts'

/** Writes the sky light's reads into an identity's `next` from `at`, its last: the list cut there.
 *  Written in place: emptied by `length = 0` at each image, the list gave its store back and the
 *  next write made one. */
function writeSky(next: unknown[], at: number, sky: SkyLightReadSet) {
  next[at] = sky.cube
  next[at + 1] = sky.harmonics
  next[at + 2] = sky.params
  if (next.length !== at + 3) next.length = at + 3
}

/** The reflection group of `reflection` over the depth pyramid `depth` (`GpuHiz.depth`), the lit
 *  image it holds now, its front layer's depth and the lighting's view `lightView`, made
 *  again when one of them is not the one it was made over: the two HDR targets taking turns find a
 *  group each. */
export function reflectionGroup(
  reflection: ScreenReflection,
  depth: HizDepth,
  lightView: GPUBuffer,
  sky: SkyLightReadSet,
) {
  const image = reflection.lit.image.texture,
    { identity, slots } = reflection.group
  const { next } = identity
  next[0] = depth
  next[1] = image
  next[2] = lightView
  writeSky(next, 3, sky)
  const moved = identity.moved()
  const kept = slots[identity.slot]
  if (kept && !moved) return kept
  const { device } = reflection
  return (slots[identity.slot] = device.createBindGroup({
    label: 'Trillion3D reflection',
    layout: reflectionLayout(device),
    entries: [
      { binding: REFLECTION_VIEW_BINDING, resource: { buffer: reflection.uniform } },
      ...hizDepthBindEntries(REFLECTION_DEPTH_BINDING, depth),
      { binding: REFLECTION_LIGHT_VIEW_BINDING, resource: { buffer: lightView } },
      // The lit image the last image lit (`hdrTargetDescriptor`).
      { binding: REFLECTION_IMAGE_BINDING, resource: image.createView() },
      // The transparents' front depth, the front pass's depth itself (`frontLayer.ts`).
      { binding: REFLECTION_FRONT_BINDING, resource: reflection.front.views.depth },
      ...skyLightReadBindEntries(REFLECTION_SKY_LIGHT, sky),
    ],
  }))
}

/** The reflection group of the screen probes' scene stages (`reflectionSceneLayout`): the view, the lighting's view `lightView` and the sky light, made again
 *  when one of them is not the one it was made over. */
export function reflectionSceneGroup(
  reflection: ScreenReflection,
  lightView: GPUBuffer,
  sky: SkyLightReadSet,
) {
  const { device, scene } = reflection
  const { next } = scene.identity
  next[0] = lightView
  writeSky(next, 1, sky)
  return (
    heldProgramGroup(scene) ??
    keptProgramGroup(
      device,
      reflectionSceneLayout(device),
      scene,
      [
        { binding: REFLECTION_VIEW_BINDING, resource: { buffer: reflection.uniform } },
        { binding: REFLECTION_LIGHT_VIEW_BINDING, resource: { buffer: lightView } },
        ...skyLightReadBindEntries(REFLECTION_SKY_LIGHT, sky),
      ],
      'Trillion3D reflection scene',
    )
  )
}

/** The reflection group of the hit lighting's first pass (`reflectionHitLayout`): the view, the depth `depth` (`GpuHiz.depth`), the lighting's view `lightView`, the front depth and the sky light, without the lit image;
 *  made again when one of them is not the one it was made over. */
export function reflectionHitGroup(
  reflection: ScreenReflection,
  depth: HizDepth,
  lightView: GPUBuffer,
  sky: SkyLightReadSet,
) {
  const { device, hit } = reflection
  const { next } = hit.identity
  next[0] = depth
  next[1] = lightView
  writeSky(next, 2, sky)
  return (
    heldProgramGroup(hit) ??
    keptProgramGroup(
      device,
      reflectionHitLayout(device),
      hit,
      [
        { binding: REFLECTION_VIEW_BINDING, resource: { buffer: reflection.uniform } },
        ...hizDepthBindEntries(REFLECTION_DEPTH_BINDING, depth),
        { binding: REFLECTION_LIGHT_VIEW_BINDING, resource: { buffer: lightView } },
        { binding: REFLECTION_FRONT_BINDING, resource: reflection.front.views.depth },
        ...skyLightReadBindEntries(REFLECTION_SKY_LIGHT, sky),
      ],
      'Trillion3D reflection hit lighting',
    )
  )
}

/** What a frame holds that the reflection reads (`reflectionLightView`, `reflectionField`). */
export type ReflectionHost = {
  gpu: {
    reflection?: ScreenReflection
    screenProbes?: ScreenProbeView
    deferred?: {
      uniform: GPUBuffer
      placeholders: { distanceField: GlobalFieldRead }
    }
  }
  vis: { gpuHiz?: GpuHiz }
  distanceFields?: { scene: GlobalFieldRead }
  bounce?: Pick<WebgpuPagesRuntime['bounce'], 'probes'>
}

/** The reflection group's other resource: the lighting's view. Undefined while the lighting is not made. */
export const reflectionLightView = ({ gpu }: ReflectionHost) => gpu.deferred?.uniform

/** The global distance field the scene stage marches its rays through: the session's, else the stand-in of a scene
 *  that has none, a view block that holds no clipmap; undefined while the lighting is not made. */
export const reflectionField = ({ gpu, distanceFields }: ReflectionHost) =>
  distanceFields?.scene ?? gpu.deferred?.placeholders.distanceField
