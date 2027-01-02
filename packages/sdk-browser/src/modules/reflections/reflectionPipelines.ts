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
import { allStarted, startedComputeStages } from '../../gpu/core/computeStages.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { reflectionHitLayout, reflectionLayout } from '../../lighting/rays/view/layouts.ts'
import { reflectionTraceShader } from './trace/trace.ts'
import {
  hardwareFinishLayout,
  hardwareFinishSceneLayout,
  hardwareHitLayout,
  hardwareLitLayout,
  hardwareMaskedTraceLayout,
  hardwareOwnRoundLayout,
  hardwareSceneLayout,
  hardwareTraceLayout,
} from '../../lighting/reflections/trace/traceBindings.ts'
import type { HitShadedMode } from '../../lighting/rays/hit/constants.ts'
import {
  litCompactStages,
  litListStages,
  litPipelinesOf,
} from '../../lighting/reflections/hitShading/kernels.ts'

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
const reflectionTraceModule = (
  device: GPUDevice,
  light: LightAtlasFormat,
  programs: SceneMaskPrograms,
  lit: HitShadedMode,
) => traceModulesOver(device, `${light} ${lit}`, programs)
/** The entry the scene stage runs, in either of its programs. */
const SCENE_ENTRY = 'traceScene'
/** The entry of the program through the scene's triangles that traces the rays, before `SCENE_ENTRY` answers from what they met. */
const HIT_ENTRY = 'traceSceneHit'
/** The entry that casts to the sun, between the two, the rays of the hits no imprint lights. */
const SUN_ENTRY = 'traceSceneSun'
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

/** The groups of the hit shading's two passes in that program, for every host of them (`hitShadingStagesOf`):
 *  the first's own group 0 (`hardwareLitLayout`), the reflection group without the lit image and the scene trace's with its any-hit test; the
 *  second's own group 0 (`hardwareFinishLayout`), the reflection group and the trace's parameters alone. */
const hitShadingGroupLayouts = (device: GPUDevice, light: LightAtlasFormat) => ({
  direct: [
    hardwareLitLayout(device),
    reflectionHitLayout(device),
    hardwareMaskedTraceLayout(device),
  ],
  finish: [
    hardwareFinishLayout(device, light),
    reflectionLayout(device),
    hardwareFinishSceneLayout(device),
  ],
})

/** Kernels `entries` of the program `module` through the scene's triangles over the groups `groups`, the opaque surface's alone
 *  (`REFLECTION_LAYER_WGSL`): the front's rays stay the field's (`trace/trace.ts`). Labelled `label`, the scene stage's where the caller
 *  names none. Compiled off the frame. */
const sceneStagesOf = <E extends string>(
  device: GPUDevice,
  programs: SceneMaskPrograms,
  module: GPUShaderModule,
  groups: GPUBindGroupLayout[],
  entries: readonly E[],
  label = `Trillion3D reflection scene trace ${sceneMaskKey(programs)}`,
) =>
  startedComputeStages(
    device,
    label,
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
  (device: GPUDevice, key: HardwareKey, programs) => {
    const [light, marks] = hardwareKeyParts(key)
    const groups = hardwareGroupLayouts(device, light)
    // Where the hit shading runs the program also marks the hits to light again, and is the very module its first pass runs (`hitShading/traceKernels.ts`).
    const module = reflectionTraceModule(device, light, programs, marks ? 'direct' : 'none')
    const hit = sceneStagesOf(device, programs, module, groups.hit, [HIT_ENTRY, SUN_ENTRY])
    const answer = sceneStagesOf(device, programs, module, groups.answer, [SCENE_ENTRY])
    const both = [hit, answer]
    return {
      /** The format of the cache's final light the stage is for. */
      light,
      /** Whether its program marks the hits to light again, and so keeps the key of their material in the hits' records (`reflectionHitWords`). */
      lit: marks,
      get ready() {
        return hit.ready && answer.ready
      },
      get pending() {
        return hit.pending || answer.pending
      },
      /** Whether both stages are compiled, each started while it is not, no image held (`allStarted`): what the hardware
       *  reflections' hold asks (`isStarted`, #1677). */
      started: (gate: LandingGate) => allStarted(both, gate),
      /** The compiled pipeline of the trace of the rays: read once `ready`. */
      hit: () => hit.pipelineOf(HIT_ENTRY),
      /** The compiled pipeline of the rays its hits cast to the sun: read once `ready`. */
      sun: () => hit.pipelineOf(SUN_ENTRY),
      /** The compiled pipeline of the answer: read once `ready`. */
      pipeline: () => answer.pipelineOf(SCENE_ENTRY),
    }
  },
)

/** The entries of the hit shading's two passes over a round of the own rays (`litOwnTexel`, `../../lighting/reflections/hitShading/litWgsl.ts`). */
const LIT_DIRECT_OWN_ENTRY = 'litDirectOwn'
const LIT_FINISH_OWN_ENTRY = 'litFinishOwn'

/** What a host of the hit shading's two passes sets in them (`hitShadingStagesOf`): their entries, the groups it binds after the hit
 *  shading's, whether it empties the list itself inside its pass (`LitListKernels.reset`: a list filled again within one compute pass), and
 *  each pass's label, the scene stage's where it names none. */
interface LitHost {
  readonly entries: { readonly direct: string; readonly finish: string }
  readonly extra: readonly GPUBindGroupLayout[]
  readonly reset: boolean
  readonly labels?: { readonly direct: string; readonly finish: string }
}

/** The hit shading's passes over a list (`LitListKernels`) for a host of them in the program through the scene's triangles, one builder for
 *  every host — the grid's (`hitShading/traceKernels.ts`) and a round of the own rays' (`hardwareOwnKernelsOver`) —, so a round lights its
 *  hits under the grid's law: the list's emptying where the host empties it (`litReset`), the compaction and the list's passes, the hit
 *  shading's own (once a device, `litCompactStages`, `litListStages`), and the host's entries of its two passes, on the programs of the hit
 *  shading (`reflectionTraceModule`) and its layouts (`hitShadingGroupLayouts`) followed by the host's. Compiled off the frame: the
 *  pipelines are read once every stage is `ready`. */
export function hitShadingStagesOf(
  device: GPUDevice,
  light: LightAtlasFormat,
  programs: SceneMaskPrograms,
  host: LitHost,
) {
  const { entries, extra, labels } = host
  const reset = host.reset ? litCompactStages(device, 'litReset') : undefined
  const compact = litCompactStages(device, 'litCompact')
  const list = litListStages(device)
  const groups = hitShadingGroupLayouts(device, light)
  const direct = sceneStagesOf(
    device,
    programs,
    reflectionTraceModule(device, light, programs, 'direct'),
    [...groups.direct, ...extra],
    [entries.direct],
    labels?.direct,
  )
  const finish = sceneStagesOf(
    device,
    programs,
    reflectionTraceModule(device, light, programs, 'finish'),
    [...groups.finish, ...extra],
    [entries.finish],
    labels?.finish,
  )
  const kernels = litPipelinesOf(
    { reset, compact, list, direct, finish },
    {
      reset: host.reset ? 'litReset' : undefined,
      compact: 'litCompact',
      direct: entries.direct,
      finish: entries.finish,
    },
  )
  return { stages: [...(reset ? [reset] : []), compact, ...list.all, direct, finish], kernels }
}

/**
 * The kernels of the own rays of the blocks on an outline (`trace/ownRaysWgsl.ts`), made once for the device and a key of the scene stage
 * (`hardwareKernelKey`: a format of the cache's light, whether the stage marks the hits to light again), in the program of the scene stage of
 * that key — their records are its records —, asked apart from the stage's, only where the opaque blocks are larger than a pixel
 * (`hardwareOwnRays`, `hardware.ts`): the marking over the trace's groups, the own rays' trace and answer over the trace's and the answer's
 * with the round's (`hardwareOwnRoundLayout`); where the stage marks the hits to light again, the hit shading of a round (`lit`,
 * `hitShadingStagesOf`). Compiled off the frame, all together: the scene stage and the hit shading are `ready` without them, and an image casts no
 * own ray until they are.
 */
const hardwareOwnKernelsOver = oncePerDeviceOverPrograms(
  (device: GPUDevice, key: HardwareKey, programs) => {
    const [light, marks] = hardwareKeyParts(key)
    const groups = hardwareGroupLayouts(device, light)
    const round = hardwareOwnRoundLayout(device)
    const module = reflectionTraceModule(device, light, programs, marks ? 'direct' : 'none')
    const mark = sceneStagesOf(device, programs, module, groups.hit, [MARK_ENTRY])
    const hit = sceneStagesOf(device, programs, module, [...groups.hit, round], [OWN_HIT_ENTRY])
    const answer = sceneStagesOf(
      device,
      programs,
      module,
      [...groups.answer, round],
      [OWN_ANSWER_ENTRY],
    )
    const lit = marks
      ? hitShadingStagesOf(device, light, programs, {
          entries: { direct: LIT_DIRECT_OWN_ENTRY, finish: LIT_FINISH_OWN_ENTRY },
          extra: [round],
          reset: true,
        })
      : undefined
    const all = [mark, hit, answer, ...(lit?.stages ?? [])]
    return {
      get ready() {
        return all.every((stage) => stage.ready)
      },
      get pending() {
        return all.some((stage) => stage.pending)
      },
      /** The compiled pipelines of the marking, of the own rays' trace and of their answer: read once `ready`. */
      mark: () => mark.pipelineOf(MARK_ENTRY),
      hit: () => hit.pipelineOf(OWN_HIT_ENTRY),
      answer: () => answer.pipelineOf(OWN_ANSWER_ENTRY),
      /** The hit shading of a round, where the stage marks the hits to light again: its pipelines read once `ready`. */
      lit: lit?.kernels,
    }
  },
)

/** @internal The own rays' kernels over the graph masks `programs` (the programs `maskHold.use` returns), for the scene stage that marks the hits
 *  to light again where `lit`. */
export const hardwareOwnRayKernels = (
  device: GPUDevice,
  light: LightAtlasFormat,
  programs: SceneMaskPrograms = NO_SCENE_MASKS,
  lit = false,
) => hardwareOwnKernelsOver(device, hardwareKernelKey(light, lit), programs)

/** The maker of the own rays' kernels for a device and a key of the scene stage (`hardwareKernelKey`), as the mask hold takes it (`maskHold.use`). */
export const hardwareOwnRayMaker = heldMakerOf(hardwareOwnKernelsOver)

type HardwareKey = `${LightAtlasFormat} ${boolean}`
const hardwareKeys = new Map<LightAtlasFormat, readonly [HardwareKey, HardwareKey]>()
/** The key of the scene stage's kernels for a format of the cache's light and whether the hit shading runs: the strings are made once each, the stage asking for its kernels every image. */
export function hardwareKernelKey(light: LightAtlasFormat, lit: boolean): HardwareKey {
  let keys = hardwareKeys.get(light)
  if (!keys) hardwareKeys.set(light, (keys = [`${light} false`, `${light} true`]))
  return keys[lit ? 1 : 0]
}
/** The format of the cache's light and whether the hit shading runs, read back from a key of `hardwareKernelKey`. */
const hardwareKeyParts = (key: HardwareKey) => {
  const [light, lit] = key.split(' ') as [LightAtlasFormat, `${boolean}`]
  return [light, lit === 'true'] as const
}

/** The scene stage over the graph masks `programs` its rays cut the surfaces by (the programs `maskHold.use` returns). */
export const hardwareReflectionKernels = (
  device: GPUDevice,
  light: LightAtlasFormat,
  programs: SceneMaskPrograms = NO_SCENE_MASKS,
  lit = false,
) => hardwareKernelsOver(device, hardwareKernelKey(light, lit), programs)

/** The maker of the scene stage for a device and a key (`hardwareKernelKey`), as the mask hold takes it (`maskHold.use`): one function each, not one an image. */
export const hardwareReflectionMaker = heldMakerOf(hardwareKernelsOver)
