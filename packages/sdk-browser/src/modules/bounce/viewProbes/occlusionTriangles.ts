import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { isPending, isStarted } from '../../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { dagReadGroupEntries, dagReadResourcesAt } from '../../../geometry/dag/shader/bindings.ts'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import { namedEntries } from '../../../gpu/core/computeBindings.ts'
import { startedTracedKernel } from '../cache/cacheKernels.ts'
import {
  heldMakerOf,
  oncePerDeviceOverPrograms,
  sceneMaskKey,
  type SceneMaskPrograms,
} from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { sceneTraceGroupBinder } from '../../../lighting/rays/sceneTrace/sceneTraceGroup.ts'
import { reflectionLayout } from '../../../lighting/rays/view/layouts.ts'
import {
  sceneRaysOf,
  type SceneRays,
} from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import type { GroupParts } from './groupParts.ts'
import { kernelShapeOf } from './kernels.ts'
import {
  OCCLUSION_TRIANGLES_BINDINGS,
  OCCLUSION_TRIANGLES_ENTRY,
  OCCLUSION_TRIANGLES_LISTED_BINDING,
  OCCLUSION_TRIANGLES_OVERFLOW_BINDING,
  OCCLUSION_TRIANGLES_SCENE,
  occlusionTrianglesEntries,
  occlusionTrianglesProgram,
  occlusionTrianglesSceneEntries,
} from './occlusionTrianglesWgsl.ts'

/** What the kernels of a device are made of, by key (`occlusionTrianglesOf`): kept by the first image to ask, since the key tells everything the kernel is made of; plain data, never the settings it came from. An entry goes when the hold forgets the pass that names it. */
const shapes = new WeakMap<GPUDevice, Map<string, OcclusionTrianglesShape>>()

/**
 * What tells apart the kernels made for the occlusion of `settings`, whatever the programs (`key`), and what the kernel is made of (`shape`, out of the settings, which a maker does not
 * keep): both out of one reading of the settings.
 */
function readOcclusionTriangles(settings: ViewProbeSettings, overflow: boolean) {
  const { occlusion, samples } = kernelShapeOf(settings)
  const rays = settings.occlusionTriangleRays,
    bias = settings.occlusionTriangleBias
  return {
    key: `${samples.join('x')}|${occlusion.downsample}|${occlusion.bentNormal}|${rays}|${bias}${overflow ? '|overflow' : ''}`,
    shape: { occlusion, samples, rays, bias, overflow },
  }
}

type OcclusionTrianglesOf = ReturnType<typeof readOcclusionTriangles>
type OcclusionTrianglesShape = OcclusionTrianglesOf['shape']

/** The reading of each settings object, the first closure's and the overflow's (`readOcclusionTriangles`), made once: an image reads it
 *  and makes nothing. */
const readings = new WeakMap<ViewProbeSettings, [OcclusionTrianglesOf?, OcclusionTrianglesOf?]>()
function occlusionTrianglesOf(settings: ViewProbeSettings, overflow = false) {
  let held = readings.get(settings)
  if (!held) readings.set(settings, (held = []))
  const at = overflow ? 1 : 0
  return (held[at] ??= readOcclusionTriangles(settings, overflow))
}

/**
 * The kernel that casts the near occlusion through the scene's triangles (`occlusionTrianglesWgsl.ts`) for the occlusion of `shape`, compiled off the
 * frame on the first ask and not waited for: until it is `ready` the occlusion is the horizon search's (or the screen's rays'). Its layouts are its group 0 with
 * the cut's tables, the reflection group and the scene trace's.
 */
const occlusionTrianglesKernel = oncePerDeviceOverPrograms(
  (device: GPUDevice, key: string, programs: SceneMaskPrograms) => {
    const { occlusion, samples, rays, bias, overflow } = shapes.get(device)!.get(key)!
    const label = `Trillion3D view probe occlusion TRIANGLES ${key}|${sceneMaskKey(programs)}`
    return startedTracedKernel(
      device,
      label,
      [
        device.createBindGroupLayout({
          label,
          entries: occlusionTrianglesEntries(occlusion.bentNormal, overflow),
        }),
        reflectionLayout(device),
        device.createBindGroupLayout({ label, entries: occlusionTrianglesSceneEntries() }),
      ],
      occlusionTrianglesProgram(occlusion, samples, rays, bias, programs, overflow),
      OCCLUSION_TRIANGLES_ENTRY,
    )
  },
)

const occlusionTrianglesMaker = heldMakerOf(occlusionTrianglesKernel, (device, key) =>
  shapes.get(device)?.delete(key),
)

/** The binder of the groups 0 and 2 of the kernel, over the image's surfaces and the scene trace of the image (`SceneRays`): each made again only where a resource it names moved. */
export function occlusionTrianglesBinder(g: GroupParts) {
  const { device, r, inputs, common, surface } = g
  const identity = createWebgpuBindIdentity()
  const sceneGroup = sceneTraceGroupBinder(device)
  let group: GPUBindGroup | undefined
  // The pair answered, written over at each call: the caller reads it before the next.
  const pair: [GPUBindGroup, GPUBindGroup] = [undefined!, undefined!]
  return (
    layouts: readonly GPUBindGroupLayout[],
    rays: SceneRays,
  ): readonly [GPUBindGroup, GPUBindGroup] => {
    const { views } = rays
    identity.next[0] = layouts[0]
    const n = dagReadResourcesAt(views, identity.next, 1)
    identity.next[n] = g.overflow?.buffer
    if (identity.moved())
      group = device.createBindGroup({
        label: 'Trillion3D view probe occlusion triangles',
        layout: layouts[0],
        entries: [
          ...namedEntries(OCCLUSION_TRIANGLES_BINDINGS.at, {
            ...common,
            ...surface,
            occlusion: r.occlusion,
            blue: inputs.blue,
          }),
          // A closure past the first over its overflow tiles, the first over the tiles of the occlusion the placement listed.
          g.overflow
            ? { binding: OCCLUSION_TRIANGLES_OVERFLOW_BINDING, resource: g.overflow }
            : {
                binding: OCCLUSION_TRIANGLES_LISTED_BINDING,
                resource: { buffer: r.occlusionList },
              },
          ...dagReadGroupEntries(views),
        ],
      })
    const scene = sceneGroup(
      layouts[OCCLUSION_TRIANGLES_SCENE.group],
      rays.sceneTrace,
      OCCLUSION_TRIANGLES_SCENE.first,
    )
    pair[0] = group!
    pair[1] = scene
    return pair
  }
}

/** The occlusion's pass through the scene's triangles of an image, ready to dispatch: the scene trace it is made for, the pipeline and the groups 0 and 2. */
export interface OcclusionTrianglesStage {
  rays: SceneRays
  pipeline: GPUComputePipeline
  groups: readonly [GPUBindGroup, GPUBindGroup]
  /** The pass over the overflow tiles of the closures past the first, once compiled: its pipeline and the groups 0 and 2 of each closure, over the closure's own textures and its region of the closure tiles' list (none for a closure whose region is not there). */
  overflow?: OverflowStage
}

/** The overflow tiles' pass of an image (`OcclusionTrianglesStage.overflow`). */
interface OverflowStage {
  pipeline: GPUComputePipeline
  readonly closures: (readonly [GPUBindGroup, GPUBindGroup] | undefined)[]
}

type Binder = ReturnType<typeof occlusionTrianglesBinder>

/** The stage each first closure's binder answers, and the overflow pass beside it, written over at each image: none made per image. */
const stages = new WeakMap<Binder, { stage: OcclusionTrianglesStage; overflow: OverflowStage }>()
function stageRecordOf(bind: Binder) {
  let held = stages.get(bind)
  if (!held)
    stages.set(
      bind,
      (held = {
        stage: { rays: undefined!, pipeline: undefined!, groups: undefined!, overflow: undefined },
        overflow: { pipeline: undefined!, closures: [] },
      }),
    )
  return held
}

/** No closure past the first. */
const NO_CLOSURES: readonly (Binder | undefined)[] = []

/**
 * Whether this image casts its near occlusion through the scene's triangles (`viewProbeNearOcclusionHardwareRayTracing`), and the stage that does: the
 * lighting made the scene trace for the image (`sceneRaysOf`) and the program is compiled; none otherwise.
 */
export function occlusionTrianglesStageOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  settings: ViewProbeSettings,
  bind: Binder,
  closureBinds: readonly (Binder | undefined)[] = NO_CLOSURES,
): OcclusionTrianglesStage | undefined {
  if (!settings.occlusionTriangles) return undefined
  const rays = sceneRaysOf(rt.surfaceAtlas?.lighting, rt.run.frame)
  if (!rays) return undefined
  const { key, shape } = occlusionTrianglesOf(settings)
  let ofDevice = shapes.get(device)
  if (!ofDevice) shapes.set(device, (ofDevice = new Map()))
  if (!ofDevice.has(key)) ofDevice.set(key, shape)
  const kernel = rays.sceneTrace.maskHold.use(
    'screen occlusion',
    key,
    occlusionTrianglesMaker(device, key),
    isStarted,
    isPending,
  )?.kernel
  if (!kernel?.ready) return undefined
  const held = stageRecordOf(bind)
  const { stage } = held
  stage.rays = rays
  stage.pipeline = kernel.pipeline()
  stage.groups = bind(kernel.layouts, rays)
  stage.overflow = overflowStageOf(device, settings, rays, closureBinds, held.overflow)
  return stage
}

/** The pass over the overflow tiles of the closures past the first, where the view has any (`closureBinds`) and its kernel is compiled: asked beside the first closure's, and not waited for (until it is ready those closures' occlusion is the horizon search's). */
function overflowStageOf(
  device: GPUDevice,
  settings: ViewProbeSettings,
  rays: SceneRays,
  closureBinds: readonly (Binder | undefined)[],
  into: OverflowStage,
): OverflowStage | undefined {
  if (!closureBinds.length) return undefined
  const { key, shape } = occlusionTrianglesOf(settings, true)
  const ofDevice = shapes.get(device)!
  if (!ofDevice.has(key)) ofDevice.set(key, shape)
  const kernel = rays.sceneTrace.maskHold.use(
    'screen occlusion overflow',
    key,
    occlusionTrianglesMaker(device, key),
    isStarted,
    isPending,
  )?.kernel
  if (!kernel?.ready) return undefined
  into.pipeline = kernel.pipeline()
  const { closures } = into
  closures.length = closureBinds.length
  // Each closure's binder answers its own pair, written over at its next call.
  for (let at = 0; at < closureBinds.length; at++)
    closures[at] = closureBinds[at]?.(kernel.layouts, rays)
  return into
}
