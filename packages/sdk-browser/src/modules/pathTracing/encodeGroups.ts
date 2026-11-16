import {
  dagReadGroupEntries,
  dagReadResourcesInto,
} from '../../geometry/dag/shader/bindings.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { createCachedGroup } from '../../gpu/bind/cachedGroup.ts'
import { entriesIdentity } from '../../gpu/bind/entriesIdentity.ts'
import { shadeBindEntries } from '../../gpu/bind/bindEntries.ts'
import {
  sceneTraceGroupEntries,
  sceneTraceGroupResources,
} from '../../lighting/rays/sceneTrace/sceneTraceGroup.ts'
import type { SceneRays } from '../../lighting/surfaceCache/lighting/surfaceLighting.ts'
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
  // The resources a group names, for its identity: one list, written for each group in turn — its cache copies it as it is asked.
  const named: unknown[] = []
  return (next: PathTracingGroupInputs) => {
    input = next
    const { device, gpu, pipelines, rays, resolve, shade, variance, clouds } = next
    const cloudList = clouds ? cloudResources(gpu, clouds) : NO_RESOURCES
    named.length = 0
    named.push(gpu.blocks, gpu.states, gpu.queue, gpu.atmosphere, gpu.airDepthView, variance)
    appendAll(dagReadResourcesInto(rays.views, named), cloudList)
    groups.trace0 = caches.trace0(device, pipelines.traceLayouts[0], named, trace0)
    sceneTraceGroupResources(rays.sceneTrace, named).push(gpu.placements, gpu.hits)
    groups.trace1 = caches.trace1(device, pipelines.traceLayouts[1], named, trace1)
    named.length = 0
    named.push(
      gpu.blocks,
      gpu.states,
      gpu.queue,
      gpu.lights,
      gpu.gridParams,
      gpu.gridView,
      gpu.gridDataView,
      gpu.sky.radianceView,
      gpu.sky.pdfView,
      gpu.atmosphere,
      gpu.airDepthView,
    )
    appendAll(dagReadResourcesInto(rays.views, named), cloudList)
    groups.finish0 = caches.finish0(device, pipelines.finishLayouts[0], named, finish0)
    sceneTraceGroupResources(rays.sceneTrace, named).push(gpu.hits, gpu.materials)
    groups.finish1 = caches.finish1(device, pipelines.finishLayouts[1], named, finish1)
    named.length = entriesIdentity(resolve, named)
    groups.shade0 = caches.shade0(device, shade.layouts[0], named, shade0)
    named.length = 0
    named.push(gpu.blocks, gpu.queue, gpu.hits, gpu.materials)
    if (shade.weighted) named.push(gpu.states, gpu.lights)
    groups.shade1 = caches.shade1(device, shade.layouts[1], named, shade1)
    named.length = 0
    named.push(gpu.blocks, gpu.queue)
    groups.argsView = caches.argsView(device, pipelines.argsLayouts[0], named, argsView)
    named.length = 0
    named.push(gpu.args)
    groups.argsOut = caches.argsOut(device, pipelines.argsLayouts[1], named, argsOut)
    return groups
  }
}

/** The entries of the resolve's group 0 the hits' shade keeps, from the resolve's own list (`shadeBindEntries`). */
export const hitShadeResolveEntries = (all: ReturnType<typeof shadeBindEntries>) =>
  all.filter((entry) => PT_SHADE_RESOURCE_BINDINGS.has(entry.binding))

