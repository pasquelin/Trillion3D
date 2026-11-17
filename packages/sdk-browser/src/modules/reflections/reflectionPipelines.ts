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
import { allSwapped, startedComputeStages } from '../../gpu/core/computeStages.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { reflectionLayout } from '../../lighting/rays/view/layouts.ts'
import { reflectionTraceShader } from './trace/trace.ts'
import {
  hardwareHitLayout,
  hardwareMaskedTraceLayout,
  hardwareSceneLayout,
  hardwareTraceLayout,
} from '../../lighting/reflections/trace/traceBindings.ts'
import type { HitShadedMode } from '../../lighting/rays/hit/constants.ts'

/** The scene stage's program through the scene's triangles, compiled once a device, a set of mask programs, a format of the cache's light and a mode (`HitShadedMode`): the trace's own (`none`, no hit shading code in it), the one that also marks the hits to light again and holds the hit shading's first pass (`direct`), or the one whose imprints are read for their indirect light, for the second (`finish`). */
const traceModulesOver = oncePerDeviceOverPrograms(
  (device: GPUDevice, key: `${LightAtlasFormat} ${HitShadedMode}`, programs) => {
    const [light, lit] = key.split(' ') as [LightAtlasFormat, HitShadedMode]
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
  lit: HitShadedMode,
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
    // Where the hit shading runs the program also marks the hits to light again, and is the very module its first pass runs (`hitShading/traceKernels.ts`).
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
    const both = [hit, answer]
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
      /** Whether both stages are compiled, each swapped in while it is not (`allSwapped`): what the hold asks (`isSwapped`). */
      swapped: (gate: LandingGate) => allSwapped(both, gate),
      /** The compiled pipeline of the trace of the rays: read once `ready`. */
      hit: () => hit.pipelineOf(HIT_ENTRY),
      /** The compiled pipeline of the answer: read once `ready`. */
      pipeline: () => answer.pipelineOf(SCENE_ENTRY),
    }
  },
)

type HardwareKey = `${LightAtlasFormat} ${boolean}`
const hardwareKeys = new Map<LightAtlasFormat, readonly [HardwareKey, HardwareKey]>()
/** The key of the scene stage's kernels for a format of the cache's light and whether the hit shading runs: the strings are made once each, the stage asking for its kernels every image. */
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
