/** THE REFLECTIONS' KERNELS, once a device: the scene stage's programs through the scene's
 *  triangles, over their group's layouts (`../../lighting/rays/view/layouts.ts`). */
import {
  heldMakerOf,
  NO_SCENE_MASKS,
  oncePerDeviceOverPrograms,
  sceneMaskKey,
  type SceneMaskPrograms,
} from '../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import type { LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import { startedComputeStages } from '../../gpu/core/computeStages.ts'
import { reflectionLayout } from '../../lighting/rays/view/layouts.ts'
import { reflectionTraceShader } from './trace/trace.ts'
import {
  hardwareHitLayout,
  hardwareMaskedTraceLayout,
  hardwareOwnRoundLayout,
  hardwareSceneLayout,
  hardwareTraceLayout,
} from '../../lighting/reflections/trace/traceBindings.ts'
import type { HitLitMode } from '../../lighting/rays/hit/constants.ts'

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
/** The entries of the own rays of the blocks on an outline (`trace/ownRaysWgsl.ts`): the marking, on the layouts of `HIT_ENTRY`; their trace and
 *  their answer, on those of `HIT_ENTRY` and of `SCENE_ENTRY` with the group of the round a dispatch serves (`hardwareOwnRoundLayout`). */
const MARK_ENTRY = 'markOwnRays'
const OWN_HIT_ENTRY = 'traceOwnHit'
const OWN_ANSWER_ENTRY = 'traceOwnAnswer'

/** The groups of the program through the scene's triangles on `device`, its cache's final light stored in `light`: the trace's own group 0
 *  (`hardwareHitLayout`), the reflection group and the scene trace's with its any-hit test (`hardwareMaskedTraceLayout`); the answer's, the scene
 *  stage's group 0, the reflection group and the scene trace's alone — the colour atlas of the masks and the cache's textures do not share a
 *  stage's sixteen sampled textures. */
const hardwareGroupLayouts = (device: GPUDevice, light: LightAtlasFormat) => ({
  hit: [hardwareHitLayout(device), reflectionLayout(device), hardwareMaskedTraceLayout(device)],
  answer: [
    hardwareSceneLayout(device, light),
    reflectionLayout(device),
    hardwareTraceLayout(device),
  ],
})

/** Kernels `entries` of the program `module` through the scene's triangles over the groups `groups`, the opaque surface's alone
 *  (`REFLECTION_LAYER_WGSL`): the front's rays stay the field's (`trace/trace.ts`). Compiled off the frame. */
const sceneStagesOf = <E extends string>(
  device: GPUDevice,
  programs: SceneMaskPrograms,
  module: GPUShaderModule,
  groups: GPUBindGroupLayout[],
  entries: readonly E[],
) =>
  startedComputeStages(
    device,
    `Trillion3D reflection scene trace ${sceneMaskKey(programs)}`,
    device.createPipelineLayout({ bindGroupLayouts: groups }),
    module,
    entries,
    { REFLECTION_LAYER: 0 },
  )

/**
 * The scene stage that casts its rays through the scene's triangles (`reflectionTraceShader` with `hardware`), made once for the device when
 * a scene has acceleration structures and its reflections are traced that way: for the opaque surface, two kernels over the sharp rays the
 * ray generation listed, compiled off the frame and not waited for by the reflections' own kernels — until they are `ready` the sharp rays go
 * through the screen and the field (`hardwareReflections`, `hardware.ts`).
 */
const hardwareKernelsOver = oncePerDeviceOverPrograms(
  (device: GPUDevice, key: `${LightAtlasFormat} ${boolean}`, programs) => {
    const [light, litKey] = key.split(' ') as [LightAtlasFormat, string]
    const groups = hardwareGroupLayouts(device, light)
    // Where the hit lighting runs the program also marks the hits to light again, and is the very module its first pass runs (`hitLighting/traceKernels.ts`).
    const module = reflectionTraceModule(
      device,
      light,
      programs,
      litKey === 'true' ? 'direct' : 'none',
    )
    const hit = sceneStagesOf(device, programs, module, groups.hit, [HIT_ENTRY])
    const answer = sceneStagesOf(device, programs, module, groups.answer, [SCENE_ENTRY])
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

/**
 * The kernels of the own rays of the blocks on an outline (`trace/ownRaysWgsl.ts`), made once for the device and a format of the cache's light,
 * in the program of the scene stage that holds no hit lighting's code — an image that casts own rays asks no hit lighting (`ownRaysRun`) —,
 * asked apart from the stage's, only where the opaque blocks are larger than a pixel (`hardwareOwnRays`, `hardware.ts`): the marking over the
 * trace's groups, the own rays' trace and answer over the trace's and the answer's with the round's (`hardwareOwnRoundLayout`). Compiled off
 * the frame: the scene stage is `ready` without them, and an image casts no own ray until they are.
 */
const hardwareOwnKernelsOver = oncePerDeviceOverPrograms(
  (device: GPUDevice, light: LightAtlasFormat, programs) => {
    const groups = hardwareGroupLayouts(device, light)
    const round = hardwareOwnRoundLayout(device)
    const module = reflectionTraceModule(device, light, programs, 'none')
    const mark = sceneStagesOf(device, programs, module, groups.hit, [MARK_ENTRY])
    const hit = sceneStagesOf(device, programs, module, [...groups.hit, round], [OWN_HIT_ENTRY])
    const answer = sceneStagesOf(
      device,
      programs,
      module,
      [...groups.answer, round],
      [OWN_ANSWER_ENTRY],
    )
    return {
      get ready() {
        return mark.ready && hit.ready && answer.ready
      },
      get pending() {
        return mark.pending || hit.pending || answer.pending
      },
      /** The compiled pipelines of the marking, of the own rays' trace and of their answer: read once `ready`. */
      mark: () => mark.pipelineOf(MARK_ENTRY),
      hit: () => hit.pipelineOf(OWN_HIT_ENTRY),
      answer: () => answer.pipelineOf(OWN_ANSWER_ENTRY),
    }
  },
)

/** @internal The own rays' kernels over the graph masks `programs` (the programs `maskHold.use` returns). */
export const hardwareOwnRayKernels = (
  device: GPUDevice,
  light: LightAtlasFormat,
  programs: SceneMaskPrograms = NO_SCENE_MASKS,
) => hardwareOwnKernelsOver(device, light, programs)

/** The maker of the own rays' kernels for a device and a format of the cache's light, as the mask hold takes it (`maskHold.use`). */
export const hardwareOwnRayMaker = heldMakerOf(hardwareOwnKernelsOver)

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
