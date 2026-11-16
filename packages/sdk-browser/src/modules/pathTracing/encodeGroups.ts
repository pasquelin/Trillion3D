import { dagReadGroupEntries, dagReadResourcesAt } from '../../geometry/dag/shader/bindings.ts'
import { createCachedGroup } from '../../gpu/bind/cachedGroup.ts'
import { entriesIdentity } from '../../gpu/bind/entriesIdentity.ts'
import { shadeBindEntries } from '../../gpu/bind/bindEntries.ts'
import {
  sceneTraceGroupEntries,
  sceneTraceResourcesAt,
} from '../../lighting/rays/sceneTrace/sceneTraceGroup.ts'
import type { SceneRays } from '../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import { PT_AIR_BINDINGS } from './airMediumWgsl.ts'
import { cloudResources, shifted, type PathTracingClouds } from './cloudFrame.ts'
import { PT_CLOUD_BINDINGS } from './cloudMediumWgsl.ts'
import { PT_ARGS_BINDINGS } from './argsProgram.ts'
import { PT_FINISH_BINDINGS } from './finishWgsl.ts'
import type { PathTracingGpu } from './gpuState.ts'
import type { PathTracingPipelines } from './pipelines.ts'
import { PT_SHADE_RESOURCE_BINDINGS, type hitShadePipelinesOf } from './shadeHitPipelines.ts'
import { PT_SHADE_PATHS } from './shadeHitWgsl.ts'
import { PT_TRACE_STAGE_BINDINGS } from './traceBounceWgsl.ts'
import { PT_TRACE_BINDINGS, PT_TRACE_SCENE } from './traceProgram.ts'
import { PT_VIEW } from './viewWgsl.ts'

/** What the groups of an image are made of. */
export interface PathTracingGroupInputs {
  readonly device: GPUDevice
  readonly gpu: PathTracingGpu
  readonly pipelines: PathTracingPipelines
  readonly rays: SceneRays
  /** The first level of the error chain of the image before, which the trace reads each pixel's samples from. */
  readonly variance: GPUTextureView
  /** The entries of the resolve's group 0 of the hits' shade, as `ensureWebgpuShadeBindings` lists them. */
  readonly resolve: GPUBindGroupEntry[]
  readonly shade: ReturnType<typeof hitShadePipelinesOf>
  /** The clouds the paths trace in this image, none where they are not: the first group of the trace and of the finish also binds the cloud material, the clouds' block and the acceleration map. */
  readonly clouds: PathTracingClouds | undefined
}

/** The bind groups of an image's bounces. */
export interface PathTracingGroups {
  trace0: GPUBindGroup
  trace1: GPUBindGroup
  finish0: GPUBindGroup
  finish1: GPUBindGroup
  shade0: GPUBindGroup
  shade1: GPUBindGroup
  argsView: GPUBindGroup
  argsOut: GPUBindGroup
}

/** No clouds' resources. */
const NO_RESOURCES: readonly unknown[] = []

/**
 * The bind groups of the path tracer's bounces: held across images, made again where a resource moved. The groups and the lists of
 * the resources they name are kept and written in place by each image; the entries of a group are listed only when it is made, by
 * functions made once that read the image's inputs.
 */
export function createPathTracingGroups() {
  const caches = Object.fromEntries(
    ['trace0', 'trace1', 'finish0', 'finish1', 'shade0', 'shade1', 'argsView', 'argsOut'].map(
      // The first group of the trace and of the finish names the cloud map image, which takes turns with the one before it: a group for each.
      (name) => [name, createCachedGroup(name === 'trace0' || name === 'finish0' ? 2 : 1)],
    ),
  ) as Record<keyof PathTracingGroups, ReturnType<typeof createCachedGroup>>
  const groups = {} as PathTracingGroups
  /** The inputs of the image whose groups are asked: what the entries read when a group is made. */
  let input!: PathTracingGroupInputs
  const B = PT_TRACE_BINDINGS
  const first = PT_TRACE_SCENE.first
  const view = () => ({ buffer: input.gpu.blocks, size: PT_VIEW.words * 4 })
  const paths = () => {
    const { gpu, rays, clouds } = input
    return [
      { binding: B.view, resource: view() },
      ...dagReadGroupEntries(rays.views),
      { binding: B.states, resource: { buffer: gpu.states } },
      { binding: B.queue, resource: { buffer: gpu.queue } },
      { binding: PT_AIR_BINDINGS.atmosphere, resource: { buffer: gpu.atmosphere } },
      { binding: PT_AIR_BINDINGS.depth, resource: gpu.airDepthView },
      ...(clouds
        ? [
            { binding: PT_CLOUD_BINDINGS.params, resource: { buffer: gpu.cloud } },
            { binding: PT_CLOUD_BINDINGS.map, resource: gpu.cloudMapViews[gpu.cloudWritten]! },
            ...shifted(clouds.entries, PT_CLOUD_BINDINGS.material),
          ]
        : []),
    ]
  }
  const sceneEntries = () => sceneTraceGroupEntries(input.rays.sceneTrace, first)
  const trace0 = () => [...paths(), { binding: B.variance, resource: input.variance }]
  const trace1 = () => [
    ...sceneEntries(),
    {
      binding: first + PT_TRACE_STAGE_BINDINGS.placements,
      resource: { buffer: input.gpu.placements },
    },
    { binding: first + PT_TRACE_STAGE_BINDINGS.hits, resource: { buffer: input.gpu.hits } },
  ]
  const finish0 = () => {
    const { gpu } = input
    return [
      ...paths(),
      { binding: B.lights, resource: { buffer: gpu.lights } },
      { binding: B.gridParams, resource: { buffer: gpu.gridParams } },
      { binding: B.grid, resource: gpu.gridView },
      { binding: B.gridData, resource: gpu.gridDataView },
      { binding: B.skyTexture, resource: gpu.sky.radianceView },
      { binding: B.skyPdf, resource: gpu.sky.pdfView },
    ]
  }
  const finish1 = () => [
    ...sceneEntries(),
    { binding: first + PT_FINISH_BINDINGS.hits, resource: { buffer: input.gpu.hits } },
    { binding: first + PT_FINISH_BINDINGS.materials, resource: { buffer: input.gpu.materials } },
  ]
  const shade0 = () => input.resolve
  const shade1 = () => {
    const { gpu, shade } = input
    return [
      { binding: PT_SHADE_PATHS.view, resource: view() },
      { binding: PT_SHADE_PATHS.queue, resource: { buffer: gpu.queue } },
      { binding: PT_SHADE_PATHS.hits, resource: { buffer: gpu.hits } },
      { binding: PT_SHADE_PATHS.materials, resource: { buffer: gpu.materials } },
      ...(shade.weighted
        ? [
            { binding: PT_SHADE_PATHS.states, resource: { buffer: gpu.states } },
            { binding: PT_SHADE_PATHS.lights, resource: { buffer: gpu.lights } },
          ]
        : []),
    ]
  }
  const argsView = () => [
    { binding: PT_ARGS_BINDINGS.view, resource: view() },
    { binding: PT_ARGS_BINDINGS.queue, resource: { buffer: input.gpu.queue } },
  ]
  const argsOut = () => [{ binding: PT_ARGS_BINDINGS.out, resource: { buffer: input.gpu.args } }]
  // The resources each group names, for its identity: a list a group, its cache copies it as it is
  // asked, each written in place and cut to its count — one list emptied by `length = 0` before each
  // group gave its store back and the next write made one, six times an image.
  const named = {
    trace0: [] as unknown[],
    trace1: [] as unknown[],
    finish0: [] as unknown[],
    finish1: [] as unknown[],
    shade0: [] as unknown[],
    shade1: [] as unknown[],
    argsView: [] as unknown[],
    argsOut: [] as unknown[],
  }
  return (next: PathTracingGroupInputs) => {
    input = next
    const { device, gpu, pipelines, rays, resolve, shade, variance, clouds } = next
    const cloudList = clouds ? cloudResources(gpu, clouds) : NO_RESOURCES
    let list = named.trace0,
      n = 0
    list[n++] = gpu.blocks
    list[n++] = gpu.states
    list[n++] = gpu.queue
    list[n++] = gpu.atmosphere
    list[n++] = gpu.airDepthView
    list[n++] = variance
    n = dagReadResourcesAt(rays.views, list, n)
    for (let k = 0; k < cloudList.length; k++) list[n++] = cloudList[k]
    if (list.length !== n) list.length = n
    groups.trace0 = caches.trace0(device, pipelines.traceLayouts[0], list, trace0)
    list = named.trace1
    n = sceneTraceResourcesAt(rays.sceneTrace, list, 0)
    list[n++] = gpu.placements
    list[n++] = gpu.hits
    if (list.length !== n) list.length = n
    groups.trace1 = caches.trace1(device, pipelines.traceLayouts[1], list, trace1)
    list = named.finish0
    n = 0
    list[n++] = gpu.blocks
    list[n++] = gpu.states
    list[n++] = gpu.queue
    list[n++] = gpu.lights
    list[n++] = gpu.gridParams
    list[n++] = gpu.gridView
    list[n++] = gpu.gridDataView
    list[n++] = gpu.sky.radianceView
    list[n++] = gpu.sky.pdfView
    list[n++] = gpu.atmosphere
    list[n++] = gpu.airDepthView
    n = dagReadResourcesAt(rays.views, list, n)
    for (let k = 0; k < cloudList.length; k++) list[n++] = cloudList[k]
    if (list.length !== n) list.length = n
    groups.finish0 = caches.finish0(device, pipelines.finishLayouts[0], list, finish0)
    list = named.finish1
    n = sceneTraceResourcesAt(rays.sceneTrace, list, 0)
    list[n++] = gpu.hits
    list[n++] = gpu.materials
    if (list.length !== n) list.length = n
    groups.finish1 = caches.finish1(device, pipelines.finishLayouts[1], list, finish1)
    list = named.shade0
    n = entriesIdentity(resolve, list)
    if (list.length !== n) list.length = n
    groups.shade0 = caches.shade0(device, shade.layouts[0], list, shade0)
    list = named.shade1
    n = 0
    list[n++] = gpu.blocks
    list[n++] = gpu.queue
    list[n++] = gpu.hits
    list[n++] = gpu.materials
    if (shade.weighted) {
      list[n++] = gpu.states
      list[n++] = gpu.lights
    }
    if (list.length !== n) list.length = n
    groups.shade1 = caches.shade1(device, shade.layouts[1], list, shade1)
    list = named.argsView
    list[0] = gpu.blocks
    list[1] = gpu.queue
    groups.argsView = caches.argsView(device, pipelines.argsLayouts[0], list, argsView)
    named.argsOut[0] = gpu.args
    groups.argsOut = caches.argsOut(device, pipelines.argsLayouts[1], named.argsOut, argsOut)
    return groups
  }
}

/** The entries of the resolve's group 0 the hits' shade keeps, from the resolve's own list (`shadeBindEntries`). */
export const hitShadeResolveEntries = (all: ReturnType<typeof shadeBindEntries>) =>
  all.filter((entry) => PT_SHADE_RESOURCE_BINDINGS.has(entry.binding))

