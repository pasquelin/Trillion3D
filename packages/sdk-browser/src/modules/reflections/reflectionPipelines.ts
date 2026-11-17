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
/** The entries of the own rays of the blocks on an outline (`trace/ownRaysWgsl.ts`): the marking and their trace on the layout of `HIT_ENTRY`,
 *  their answer on that of `SCENE_ENTRY`. */
const MARK_ENTRY = 'markOwnRays'
const OWN_HIT_ENTRY = 'traceOwnHit'
const OWN_ANSWER_ENTRY = 'traceOwnAnswer'

/** The pipeline layouts of the program through the scene's triangles on `device`, its cache's final light stored in `light`: the trace's own group 0
 *  (`hardwareHitLayout`), the reflection group and the scene trace's with its any-hit test (`hardwareMaskedTraceLayout`); the answer's, the scene
 *  stage's group 0, the reflection group and the scene trace's alone — the colour atlas of the masks and the cache's textures do not share a
 *  stage's sixteen sampled textures. */
const hardwarePipelineLayouts = (device: GPUDevice, light: LightAtlasFormat) => ({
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
})

/**
 * The scene stage that casts its rays through the scene's triangles (`reflectionTraceShader` with `hardware`), made once for the device when
 * a scene has acceleration structures and its reflections are traced that way: for the opaque surface, two kernels over the sharp rays the
 * ray generation listed, and the three of the own rays of the blocks on an outline, compiled off the frame and not waited for by the reflections'
 * own kernels — until they are `ready` the sharp rays go through the screen and the field (`hardwarePipelineLayouts`).
 */
const hardwareKernelsOver = oncePerDeviceOverPrograms(
  (device: GPUDevice, key: `${LightAtlasFormat} ${boolean}`, programs) => {
    const [light, litKey] = key.split(' ') as [LightAtlasFormat, string]
    const layouts = hardwarePipelineLayouts(device, light)
    // Where the hit lighting runs the program also marks the hits to light again, and is the very module its first pass runs (`hitLighting/traceKernels.ts`).
    const module = reflectionTraceModule(
      device,
      light,
      programs,
      litKey === 'true' ? 'direct' : 'none',
    )
    // The opaque surface's alone (`REFLECTION_LAYER_WGSL`): the front's rays stay the field's (`trace/trace.ts`).
    const stageOf = <E extends string>(which: keyof typeof layouts, entries: readonly E[]) =>
      startedComputeStages(
        device,
        `Trillion3D reflection scene trace ${sceneMaskKey(programs)}`,
        layouts[which],
        module,
        entries,
        { REFLECTION_LAYER: 0 },
      )
    const hit = stageOf('hit', [HIT_ENTRY, OWN_HIT_ENTRY, MARK_ENTRY])
    const answer = stageOf('answer', [SCENE_ENTRY, OWN_ANSWER_ENTRY])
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
      /** The compiled pipelines of the own rays: the marking, their trace and their answer. */
      mark: () => hit.pipelineOf(MARK_ENTRY),
      ownHit: () => hit.pipelineOf(OWN_HIT_ENTRY),
      ownAnswer: () => answer.pipelineOf(OWN_ANSWER_ENTRY),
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
