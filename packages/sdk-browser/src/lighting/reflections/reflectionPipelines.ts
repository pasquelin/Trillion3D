/** THE REFLECTIONS' KERNELS AND THEIR GROUP'S LAYOUT, once a device: what every view's reflection
 *  (`gpu.ts`) and the forward programs that read it bind. */
import {
  heldMakerOf,
  NO_SCENE_MASKS,
  oncePerDeviceOverPrograms,
  sceneMaskKey,
  type SceneMaskPrograms,
} from '../rays/sceneTrace/sceneMaskPrograms.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import type { LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import { startedComputeStages } from '../../gpu/core/computeStages.ts'
import {
  COMPUTE,
  computeBufferEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { skyLightReadLayoutEntries } from '../../modules/sky/skyLight/read.ts'
import { hizDepthEntries, hizLevelZeroEntries } from '../../visibility/hiz/gpu/pyramidTexture.ts'
import {
  grantsTranslucentReflection,
  translucentReflectionLight,
} from '../../gpu/core/translucentReflection.ts'
import { radianceCacheEntries } from './radianceCache/wgsl.ts'
import { reflectionTraceShader } from './trace/trace.ts'
import {
  hardwareHitLayout,
  hardwareMaskedTraceLayout,
  hardwareSceneLayout,
  hardwareTraceLayout,
} from './trace/traceBindings.ts'
import type { HitLitMode } from './hitLighting/constants.ts'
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
const reflectionEntries = (visibility: GPUShaderStageFlags, parts: ReflectionParts) => [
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

/** The forward programs' reflection group layout, once a device: of the reflection group's bindings (`reflectionLayout`) the ones a forward
 *  fragment reads — the view uniform, level 0 of the depth (the screen segment of a translucent surface's traced shadow reads it,
 *  `vsmScreenSegmentWgsl`) and its levels, the lighting's view and the sky light —, not the depth pyramid nor the lit
 *  image, which only the trace reads, nor the front depth, which the front's traced radiance carries (`FRONT_TRACED_FORMAT`): three of the
 *  fragment stage's sixteen sampled textures spared. On a device that grants the sampled textures (`grantsTranslucentReflection`) the group holds what the
 *  fragments need to reflect the scene (`translucentReflectionWgsl`): the whole depth pyramid, the lit image the last image lit and the radiance cache's resources. */
export const reflectionForwardLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({ entries: reflectionForwardEntries(device) }),
)

/** The entries of `reflectionForwardLayout` on `device`: what a stage over it is counted by before any layout is made (`stagePastLimits`). */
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

/** The scene stage's program through the scene's triangles, compiled once a device, a set of mask programs, a format of the cache's light and a mode (`HitLitMode`): the trace's own (`none`, no hit lighting code in it), the one that also marks the hits to light again and holds the hit lighting's first pass (`direct`), or the one whose cards are read for their indirect light, for the second (`finish`). */
const traceModulesOver = oncePerDeviceOverPrograms(
  (device: GPUDevice, key: `${LightAtlasFormat} ${HitLitMode}`, programs) => {
    const [light, lit] = key.split(' ') as [LightAtlasFormat, HitLitMode]
    return device.createShaderModule({
      label: `Trillion3D reflection scene trace ${lit} ${sceneMaskKey(programs)}`,
      code: reflectionTraceShader(false, true, 'none', light, undefined, programs, lit),
    })
  },
)
export const reflectionTraceModule = (
  device: GPUDevice,
  light: LightAtlasFormat,
  programs: SceneMaskPrograms,
  lit: HitLitMode,
) => traceModulesOver(device, `${light} ${lit}`, programs)
/** The entry the scene stage runs, in either of its programs. */
const SCENE_ENTRY = 'traceScene'
/** The entry of the program through the scene's triangles that traces the rays, before `SCENE_ENTRY` answers from what they met. */
const HIT_ENTRY = 'traceSceneHit'

/**
 * The scene stage that casts its rays through the scene's triangles (`reflectionTraceShader` with `hardware`), made once for the device when
 * a scene has acceleration structures and its reflections are traced that way: for the opaque surface, two kernels over the mirror rays the
 * march listed, compiled off the frame and not waited for by the reflections' own kernels — until they are `ready` the field's answer stands. The trace (`traceSceneHit`) has its own group 0 (`hardwareHitLayout`), the reflection group and the scene trace's
 * with its any-hit test (`hardwareMaskedTraceLayout`); the answer (`traceScene`) the scene stage's group 0, the reflection group and the scene trace's alone: the colour atlas of the masks and the cache's
 * textures do not share a stage's sixteen sampled textures.
 */
const hardwareKernelsOver = oncePerDeviceOverPrograms(
  (device: GPUDevice, key: `${LightAtlasFormat} ${boolean}`, programs) => {
    const [light, litKey] = key.split(' ') as [LightAtlasFormat, string]
    const layouts = {
      hit: device.createPipelineLayout({
        bindGroupLayouts: [
          hardwareHitLayout(device),
          reflectionLayout(device),
          hardwareMaskedTraceLayout(device),
        ],
      }),
      answer: device.createPipelineLayout({
        bindGroupLayouts: [
          hardwareSceneLayout(device, light),
          reflectionLayout(device),
          hardwareTraceLayout(device),
        ],
      }),
    }
    // Where the hit lighting runs the program also marks the hits to light again, and is the very module its first pass runs (`hitLighting/kernels.ts`).
    const module = reflectionTraceModule(
      device,
      light,
      programs,
      litKey === 'true' ? 'direct' : 'none',
    )
    // The opaque surface's alone (`REFLECTION_LAYER_WGSL`): the front's rays stay the field's (`trace/trace.ts`).
    const stageOf = (which: 'hit' | 'answer', entry: string) =>
      startedComputeStages(
        device,
        `Trillion3D reflection scene trace ${sceneMaskKey(programs)}`,
        layouts[which],
        module,
        [entry],
        { REFLECTION_LAYER: 0 },
      )
    const hit = stageOf('hit', HIT_ENTRY)
    const answer = stageOf('answer', SCENE_ENTRY)
    return {
      /** The format of the cache's final light the stage is for. */
      light,
      /** Whether its program marks the hits to light again, and so keeps the key of their material in the hits' records (`reflectionHitWords`). */
      lit: litKey === 'true',
      get ready() {
        return hit.ready && answer.ready
      },
      get pending() {
        return hit.pending || answer.pending
      },
      /** The compiled pipeline of the trace of the rays: read once `ready`. */
      hit: () => hit.pipelineOf(HIT_ENTRY),
      /** The compiled pipeline of the answer: read once `ready`. */
      pipeline: () => answer.pipelineOf(SCENE_ENTRY),
    }
  },
)

type HardwareKey = `${LightAtlasFormat} ${boolean}`
const hardwareKeys = new Map<LightAtlasFormat, readonly [HardwareKey, HardwareKey]>()
/** The key of the scene stage's kernels for a format of the cache's light and whether the hit lighting runs: the strings are made once each, the stage asking for its kernels every image. */
export function hardwareKernelKey(light: LightAtlasFormat, lit: boolean): HardwareKey {
  let keys = hardwareKeys.get(light)
  if (!keys) hardwareKeys.set(light, (keys = [`${light} false`, `${light} true`]))
  return keys[lit ? 1 : 0]
}

/** @internal The scene stage over the graph masks `programs` its rays cut the surfaces by (the programs `maskHold.use` returns). */
export const hardwareReflectionKernels = (
  device: GPUDevice,
  light: LightAtlasFormat,
  programs: SceneMaskPrograms = NO_SCENE_MASKS,
  lit = false,
) => hardwareKernelsOver(device, hardwareKernelKey(light, lit), programs)

/** The maker of the scene stage for a device and a key (`hardwareKernelKey`), as the mask hold takes it (`maskHold.use`): one function each, not one an image. */
export const hardwareReflectionMaker = heldMakerOf(hardwareKernelsOver)
