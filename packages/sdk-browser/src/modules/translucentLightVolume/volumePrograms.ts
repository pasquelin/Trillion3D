// THE TRANSLUCENT LIGHT VOLUME'S PROGRAMS (`gpu.ts`): the layouts, modules and pipelines of its
// passes, made once a device, as a device's other passes are, and compiled at their first ask. A
// view's volume asks those it binds where it is made (`createTranslucencyResources`) while the
// session has not shown its first image, and starts them after it, no frame held, the volume built
// once they landed; the blended layers lit from it that a session gains compile them before they
// join (`prepareTranslucentLightVolume`): the image they join in, which makes the volume, finds them
// made and holds nothing. A volume let go — every image no surface reads it — leaves them to the
// device: the next one made finds them made.
import {
  cloudShadowLayoutEntries,
  type CloudShadowBindings,
} from '../../lighting/atmosphere/cloudShadowRead.ts'
import {
  computeBufferEntry,
  computeSamplerEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { preparedComputeStage } from '../../gpu/core/computeStages.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { madeOnce as oncePerCall } from '../../gpu/core/madeOnce.ts'
import { askedWhileLoading } from '../../lighting/deferred/compileLedger.ts'
import { ProgramSet } from '../../lighting/deferred/programSet.ts'
import { lightPatternLayoutEntry } from '../../lighting/lightPattern/bindings.ts'
import { FILTER_BINDING, FILTER_PROGRAM } from './filterWgsl.ts'
import { INJECT_BINDING, INJECT_PROGRAM, injectProgram } from './injectWgsl.ts'
import { FOG_BINDING } from '../../lighting/fog/bindings.ts'
import {
  ARGS_BINDING,
  ARGS_PROGRAM,
  CLEAR_BINDING,
  CLEAR_PROGRAM,
  DILATE_BINDING,
  DILATE_PROGRAM,
  GATHER_BINDING,
  GATHER_PROGRAM,
} from '../../lighting/translucency/markWgsl.ts'
import { MARK_FORMAT, VOLUME_FORMAT } from '../../lighting/translucency/layout.ts'
import { resolveSettingsStamped } from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  TRANSLUCENT_LIGHT_VOLUME_RULES,
  type TranslucentLightVolumeValues,
} from '../../../../sdk-core/src/contracts/translucentLightVolumeOptions.ts'
import { translucentLightVolumeOf } from '../../materials/surface/blendLightSource.ts'
import type { BlendedSurface } from '../../blend/pipelines.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { translucentLightVolumeRuns } from './world/gate.ts'

/** Where the injection binds the clouds' shade (`INJECT_BINDING`). */
export const INJECT_CLOUD_SHADOW: CloudShadowBindings = {
  group: 0,
  block: INJECT_BINDING.cloudShadow,
  map0: INJECT_BINDING.cloudShadowMap0,
  map1: INJECT_BINDING.cloudShadowMap1,
  sampler: INJECT_BINDING.cloudShadowSampler,
}

const READ = 'read-only-storage' as const

/** The injection's layout: what `INJECT_BINDING` names, each as its program declares it. */
const injectEntries = (sampled = false): GPUBindGroupLayoutEntry[] => [
  computeBufferEntry(INJECT_BINDING.lights, READ),
  computeUniformEntry(INJECT_BINDING.frame),
  computeBufferEntry(INJECT_BINDING.ranks, READ),
  computeStorageTextureEntry(INJECT_BINDING.injected, VOLUME_FORMAT, 'write-only', '3d'),
  computeBufferEntry(INJECT_BINDING.pageTable, READ),
  computeBufferEntry(INJECT_BINDING.projectionData, READ),
  computeUniformEntry(INJECT_BINDING.shadowUniforms),
  computeBufferEntry(INJECT_BINDING.pool, READ),
  computeUniformEntry(INJECT_BINDING.shadowView),
  lightPatternLayoutEntry(INJECT_BINDING.lightPattern),
  ...cloudShadowLayoutEntries(INJECT_CLOUD_SHADOW, GPUShaderStage.COMPUTE),
  computeBufferEntry(INJECT_BINDING.marked, READ),
  computeBufferEntry(INJECT_BINDING.markedCount, READ),
  computeTextureEntry(INJECT_BINDING.ambientCube, 'float', 'cube'),
  computeSamplerEntry(INJECT_BINDING.ambientCubeSampler),
  computeUniformEntry(INJECT_BINDING.ambientCubeColour),
  // The sampled lighting's volume: its uniform and its samples.
  ...(sampled
    ? [
        computeUniformEntry(FOG_BINDING.mlParams),
        computeStorageTextureEntry(FOG_BINDING.mlSamplesIn, 'r32uint', 'read-only', '3d'),
      ]
    : []),
]

/** The filters' layout: what `FILTER_BINDING` names. */
const filterEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(FILTER_BINDING.frame),
  computeTextureEntry(FILTER_BINDING.injected, 'float', '3d'),
  computeTextureEntry(FILTER_BINDING.volume, 'float', '3d'),
  computeStorageTextureEntry(FILTER_BINDING.written, VOLUME_FORMAT, 'write-only', '3d'),
  computeTextureEntry(FILTER_BINDING.marks, 'uint', '3d'),
  computeTextureEntry(FILTER_BINDING.historyMarks, 'uint', '3d'),
]

/** The marks' passes' layouts (`markWgsl.ts`): what each program names. */
const WRITE = 'write-only' as const
const RW = 'storage' as const
const clearEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(CLEAR_BINDING.frame),
  computeStorageTextureEntry(CLEAR_BINDING.marks, MARK_FORMAT, WRITE, '3d'),
  computeStorageTextureEntry(CLEAR_BINDING.dilated, MARK_FORMAT, WRITE, '3d'),
  computeStorageTextureEntry(CLEAR_BINDING.injected, VOLUME_FORMAT, WRITE, '3d'),
  computeBufferEntry(CLEAR_BINDING.count, RW),
]
const dilateEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(DILATE_BINDING.frame),
  computeTextureEntry(DILATE_BINDING.marks, 'uint', '3d'),
  computeStorageTextureEntry(DILATE_BINDING.dilated, MARK_FORMAT, WRITE, '3d'),
]
const gatherEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(GATHER_BINDING.frame),
  computeTextureEntry(GATHER_BINDING.dilated, 'uint', '3d'),
  computeBufferEntry(GATHER_BINDING.count, RW),
  computeBufferEntry(GATHER_BINDING.list, RW),
]
const argsEntries = (): GPUBindGroupLayoutEntry[] => [
  computeBufferEntry(ARGS_BINDING.count, READ),
  computeBufferEntry(ARGS_BINDING.args, RW),
]

/** A program of the volume: its layout and its module, which one or more entry points make pipelines of. */
const programOf = (
  device: GPUDevice,
  label: string,
  entries: GPUBindGroupLayoutEntry[],
  code: string,
) => ({
  label,
  layout: device.createBindGroupLayout({ entries }),
  module: device.createShaderModule({ label, code }),
})

/** The stage of `entryPoint` of `program`: its pipeline, compiled off the frame at its first ask or
 *  prepare, and the layout it was made for. */
const stageOf = (
  device: GPUDevice,
  { label, layout, module }: ReturnType<typeof programOf>,
  entryPoint: string,
) => ({
  layout,
  pipeline: preparedComputeStage(
    device,
    device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    module,
    entryPoint,
    undefined,
    `${label} ${entryPoint}`,
  ),
})

/** A stage of the volume (`stageOf`). */
type VolumeStage = ReturnType<typeof stageOf>

/** The marks' four passes' stages (`markWgsl.ts`). */
function markStages(device: GPUDevice) {
  const pass = (label: string, entries: GPUBindGroupLayoutEntry[], code: string, entry: string) =>
    stageOf(
      device,
      programOf(device, `Trillion3D translucent light volume ${label}`, entries, code),
      entry,
    )
  return {
    clear: pass('mark clear', clearEntries(), CLEAR_PROGRAM, 'clearMain'),
    dilate: pass('mark dilate', dilateEntries(), DILATE_PROGRAM, 'dilateMain'),
    gather: pass('mark gather', gatherEntries(), GATHER_PROGRAM, 'gatherMain'),
    args: pass('mark args', argsEntries(), ARGS_PROGRAM, 'argsMain'),
  }
}

/** The volume's stages, made once a device and compiled at their first ask or prepare: the
 *  injection, the temporal filter and the blur; and, made at their first call, the injection that
 *  lights the local lights from the samples the fog's volume drew (`injectProgram(true)`), and the
 *  marked cells' (`translucentLightVolumeMarkVoxels`): the injection over the list and the marks' four
 *  passes. */
const volumeStages = oncePerDevice((device: GPUDevice) => {
  const injection = programOf(
    device,
    'Trillion3D translucent light volume inject',
    injectEntries(),
    INJECT_PROGRAM,
  )
  const filters = programOf(
    device,
    'Trillion3D translucent light volume filter',
    filterEntries(),
    FILTER_PROGRAM,
  )
  return {
    inject: stageOf(device, injection, 'injectMain'),
    temporal: stageOf(device, filters, 'temporalMain'),
    blur: stageOf(device, filters, 'spatialMain'),
    sampledInject: oncePerCall(() => {
      const sampled = programOf(
        device,
        'Trillion3D translucent light volume sampled inject',
        injectEntries(true),
        injectProgram(true),
      )
      return {
        inject: stageOf(device, sampled, 'injectMain'),
        injectMarked: stageOf(device, sampled, 'injectMarkedMain'),
      }
    }),
    markedPipelines: oncePerCall(() => ({
      injectMarked: stageOf(device, injection, 'injectMarkedMain'),
      ...markStages(device),
    })),
  }
})

/** `stages` compiled from now on, off the frame, `failed` hearing a refusal: where the volume binds
 *  them (`held`), asked while the session of `device` has not shown its first image — that image
 *  waits for those still compiling, none for those made — and started after it, no frame held
 *  (`askedWhileLoading`); only started where another serves until they land. */
function askedStages<S extends Record<string, VolumeStage>>(
  device: GPUDevice,
  stages: S,
  failed: (error: unknown) => void,
  held = true,
) {
  for (const { pipeline } of Object.values(stages)) {
    if (held) askedWhileLoading(device, pipeline)
    else pipeline.start()
    pipeline.prepare().catch(failed)
  }
  return stages
}

/** The volume's stages a view's volume binds (`askedStages`), `failed` hearing a refusal: the
 *  injection, the temporal filter and the blur at once, and the set they are swapped in as
 *  (`programs`: the volume is built once all three landed, `compiledOrSwapped`); the marked cells'
 *  at their first call, once the setting is on — every cell lit until they landed, the same light
 *  —; the sampled injection started at its first call, no frame waiting for it — the plain one
 *  serves until it is `ready`. */
export function askVolumeStages(device: GPUDevice, failed: (error: unknown) => void) {
  const stages = volumeStages(device)
  const { inject, temporal, blur } = stages
  return {
    ...askedStages(device, { inject, temporal, blur }, failed),
    programs: new ProgramSet('translucent light volume', [
      inject.pipeline,
      temporal.pipeline,
      blur.pipeline,
    ]),
    sampledInject: oncePerCall(() => askedStages(device, stages.sampledInject(), failed, false)),
    markedPipelines: oncePerCall(() => askedStages(device, stages.markedPipelines(), failed)),
  }
}

/** The volume's settings as a joining layer reads them: one object, rewritten. */
const joining = {} as TranslucentLightVolumeValues

/**
 * The volume's stages compiled for the blended `layers` about to join where one is lit from it
 * (`translucentLightVolumeOf`) and the settings make it (`translucentLightVolume`) — the marked cells' too
 * where the settings mark them —, no frame waiting: the image they join in makes the volume
 * (`askTranslucentLightVolume`) and finds them made (`prepareJoiningStages`). None where none is lit
 * from it, nor where the translucent light volume module was switched off while its code was fetched
 * (`translucentLightVolumeRuns`).
 */
export function prepareTranslucentLightVolume(
  rt: WebgpuPagesRuntime,
  layers: readonly BlendedSurface[],
) {
  const device = rt.gpu.device
  if (!device || !translucentLightVolumeOf(layers)) return undefined
  if (!translucentLightVolumeRuns(rt.context)) return undefined
  const settings = resolveSettingsStamped(TRANSLUCENT_LIGHT_VOLUME_RULES, rt.context, joining)
  if (!settings.translucentLightVolume) return undefined
  const stages = volumeStages(device),
    marked = settings.translucentLightVolumeMarkVoxels
      ? Object.values(stages.markedPipelines())
      : []
  const bound = [stages.inject, stages.temporal, stages.blur, ...marked]
  return Promise.all(bound.map(({ pipeline }) => pipeline.prepare()))
}
