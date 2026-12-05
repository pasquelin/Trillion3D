import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import { dagReadGroupEntries, dagReadResourcesAt } from '../../../geometry/dag/shader/bindings.ts'
import { namedEntries } from '../../../gpu/core/computeBindings.ts'
import { litListGroups } from '../../../lighting/reflections/hitShading/kernels.ts'
import {
  admitLitListResources,
  litMostRays,
  litRunBinder,
  type LitListGroups,
  type LitListResources,
  type LitListRun,
} from '../../../lighting/rays/hit/listPasses.ts'
import { lightProfileBindEntries } from '../../../lighting/lightProfile/profileBindings.ts'
import type { CacheHitShading } from '../cache/cacheHitShaded.ts'
import { rayFogBindEntries } from '../../../lighting/rays/view/rayFog.ts'
import { sceneTraceGroupBinder } from '../../../lighting/rays/sceneTrace/sceneTraceGroup.ts'
import { surfaceHitImprintsEntries } from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import type { SceneRays } from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import { hitShadingProbesRun } from '../../../../../sdk-core/src/contracts/hitShadingOptions.ts'
import { isPending, isSwapped } from '../../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { buffers, type GroupParts } from './groupParts.ts'
import {
  PROBE_LIT_COMPACT,
  PROBE_LIT_DIRECT,
  PROBE_LIT_FINISH,
  PROBE_LIT_HIT,
  PROBE_LIT_HOST,
} from './hitShadedWgsl.ts'
import { kernelShapeOf } from './kernels.ts'
import type { ViewProbeView } from './view.ts'
import {
  probeLitCompactLayout,
  probeLitDirectLayout,
  probeLitFinishKey,
  probeLitFinishLayout,
  probeLitKey,
  probeLitMaker,
  probeLitSceneLayout,
  type ProbeLitKernels,
} from './hitShadedKernels.ts'
import {
  TRACE_TRACED_FOG,
  TRACE_TRACED_SCENE,
} from '../../../lighting/rays/sceneTrace/tracedBindings.ts'

/** Whether the buffers for `rays` rays fit one storage binding of the device. */
const probeLitFits = (device: GPUDevice, rays: number) => rays <= litMostRays(device)

/** The resources the groups of an image name, written over `next` and cut to their count: what moves them is what makes the groups again. */
function nameHitShaded(
  next: unknown[],
  { r, inputs, probe }: GroupParts,
  kernels: ProbeLitKernels,
  rays: SceneRays,
  lit: LitListResources,
  hit: CacheHitShading,
) {
  let n = 0
  next[n++] = kernels
  next[n++] = lit.list
  next[n++] = lit.sorted
  next[n++] = lit.args
  next[n++] = lit.radiance
  next[n++] = r.params
  next[n++] = probe.info
  next[n++] = probe.normal
  next[n++] = r.ray
  next[n++] = r.radiance
  next[n++] = r.hit
  next[n++] = r.pixels
  next[n++] = r.sceneRays
  next[n++] = inputs.blue
  next[n++] = inputs.lights
  next[n++] = inputs.fog.cubemap
  next[n++] = inputs.fog.sampler
  next[n++] = hit.lightPattern
  next[n++] = hit.lightProfile.view
  next[n++] = hit.lightProfile.sampler
  next[n++] = hit.lightGridView
  n = dagReadResourcesAt(rays.views, next, n)
  next[n++] = inputs.hit.tables
  next[n++] = inputs.hit.depth
  next[n++] = inputs.hit.indirect
  next[n++] = inputs.hit.instances
  if (next.length !== n) next.length = n
}

/** The finishing pass's group: the shaded hits written back into the rays, with the height fog where the view has it. */
function hitShadedFinish(
  { device, r, inputs, features }: GroupParts,
  lists: { litList: GPUBuffer; litSorted: GPUBuffer; litRadiance: GPUBuffer },
  records: GroupParts['common'] & GroupParts['probe'],
) {
  return device.createBindGroup({
    layout: probeLitFinishLayout(
      device,
      probeLitFinishKey({ heightFog: features.heightFog, light: features.light }),
    ),
    entries: [
      ...namedEntries(PROBE_LIT_FINISH.at, {
        ...records,
        ray: r.ray,
        radiance: r.radiance,
        blue: inputs.blue,
        ...buffers({ pixels: r.pixels, ...lists }),
      }),
      ...surfaceHitImprintsEntries(PROBE_LIT_HIT, inputs.hit),
      ...(features.heightFog
        ? [{ binding: TRACE_TRACED_FOG.lights, resource: { buffer: inputs.lights } }]
        : []),
      ...rayFogBindEntries(TRACE_TRACED_FOG, features.heightFog, inputs.fog),
    ],
  })
}

/** The groups of the hit shading over the resources of an image, `scene` the scene trace's. */
function hitShadedGroups(
  g: GroupParts,
  rays: SceneRays,
  lit: LitListResources,
  hit: CacheHitShading,
  scene: GPUBindGroup,
): LitListGroups {
  const { device, r, inputs, common, probe } = g
  const group = (layout: GPUBindGroupLayout, entries: GPUBindGroupEntry[]) =>
    device.createBindGroup({ layout, entries })
  const L = PROBE_LIT_COMPACT.at
  const D = PROBE_LIT_DIRECT.at
  const lists = {
    litList: lit.list,
    litSorted: lit.sorted,
    litRadiance: lit.radiance,
  }
  const records = { ...common, ...probe }
  return {
    scene,
    compact: group(probeLitCompactLayout(device), [
      ...namedEntries(L, {
        ...records,
        radiance: r.radiance,
        hit: r.hit,
        ...buffers({ sceneRays: r.sceneRays, litList: lit.list }),
      }),
    ]),
    ...litListGroups(device, lit, r.radiance),
    direct: group(probeLitDirectLayout(device), [
      ...namedEntries(D, {
        ...records,
        ray: r.ray,
        blue: inputs.blue,
        ...buffers({ pixels: r.pixels, lights: inputs.lights, ...lists }),
      }),
      ...dagReadGroupEntries(rays.views),
      { binding: PROBE_LIT_HOST.lightPattern.atlas, resource: hit.lightPattern },
      ...lightProfileBindEntries(PROBE_LIT_HOST.lightProfile, hit.lightProfile),
      { binding: PROBE_LIT_HOST.lightGrid, resource: hit.lightGridView },
    ]),
    finish: hitShadedFinish(g, lists, records),
  }
}

/**
 * The binder of the view probes' hit shading over a view's `GroupParts`: `(kernels, rays, resources, hit, bucket)` the run of the image, whose groups over the kernels' layouts, the scene trace of the image and the lists are made again
 * only where a resource they name moved. The run is one object the binder keeps, written over each image.
 */
export function hitShadedBinder(g: GroupParts) {
  const { device } = g
  const identity = createWebgpuBindIdentity()
  const sceneGroup = sceneTraceGroupBinder(device)
  const runOf = litRunBinder<ProbeLitKernels>(TRACE_TRACED_SCENE.group)
  let groups: LitListGroups | undefined
  return (
    kernels: ProbeLitKernels,
    rays: SceneRays,
    lit: LitListResources,
    hit: CacheHitShading,
  ) => {
    // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
    // next write made one, at each image.
    nameHitShaded(identity.next, g, kernels, rays, lit, hit)
    const scene = sceneGroup(probeLitSceneLayout(device), rays.sceneTrace, TRACE_TRACED_SCENE.first)
    if (identity.moved() || !groups) groups = hitShadedGroups(g, rays, lit, hit, scene)
    else groups.scene = scene
    const run = runOf(kernels, lit, groups, hit.settings.bucket)
    run.grid = hit.lightGrid
    return run
  }
}

/** The head of the list of the hits to light, emptied for an image (the count is its first word), on the commands of `encoder`. */
export function resetProbeHitShading(encoder: GPUCommandEncoder, run: LitListRun) {
  encoder.clearBuffer(run.resources.list, 0, 4)
}

/** Gives back the hit shading a view kept, where its option is off, refused or the rays are no longer cast through the triangles. */
export function releaseProbeHitShaded(state: Pick<ViewProbeView, 'hitShaded'>) {
  state.hitShaded?.dispose()
  state.hitShaded = undefined
}

/** What the refusals said, by device: said again only when the rays' count changes. */
const refused = new WeakMap<GPUDevice, number>()

/** The key of the kernels each settings object last asked for, with the format it was made for: the shape of the kernels is worked out when the settings or the format change, not each image. */
const keys = new WeakMap<ViewProbeSettings, { light: unknown; key: string }>()
const litKeyOf = (settings: ViewProbeSettings, light: Parameters<typeof kernelShapeOf>[1]) => {
  const held = keys.get(settings)
  if (held && held.light === light) return held.key
  const key = probeLitKey(kernelShapeOf(settings, light))
  keys.set(settings, { light, key })
  return key
}

/** The label of the view's lists in the device's ledger. */
const LIT_LABEL = 'Trillion3D view probe hit shading'

/**
 * THE HIT SHADING OF THIS IMAGE'S PROBES where it runs: the settings light the hits (`hit`, none where they do not: `bounceHitShadingOf`), the scene has acceleration structures (`rays`), the buffers fit one storage binding of the device (else the option is refused with
 * a line in the console and the hits are lit from the imprints), the device's budget leaves room for them (`admitLitListResources`, else the same) and the kernels over the held set of graph masks are compiled (the stage that marks the hits among them, so that it and the passes
 * run on one set). The view keeps its resources (`ViewProbeView.hitShaded`), made again where the rays of the view moved, and gives them back whenever the hit shading does not run this image except while the kernels compile, which the mode being on and the resources
 * being the next image's the same ones makes worth the wait. The run's `kernels.traced` is the stage that marks the hits, ready for the image's groups.
 */
export function probeHitShadedOf(
  device: GPUDevice,
  state: Pick<ViewProbeView, 'resources' | 'hitShaded'>,
  settings: ViewProbeSettings,
  hit: CacheHitShading | undefined,
  rays: SceneRays,
  light: Parameters<typeof kernelShapeOf>[1],
  bind: ReturnType<typeof hitShadedBinder>,
): LitListRun<ProbeLitKernels> | undefined {
  if (!hit || !hitShadingProbesRun(hit.settings)) {
    releaseProbeHitShaded(state)
    return undefined
  }
  const g = state.resources.geometry
  const capacity = (g.uniform + g.maxAdaptive) * g.tracing * g.tracing
  if (!probeLitFits(device, capacity)) {
    releaseProbeHitShaded(state)
    if (refused.get(device) !== capacity) {
      refused.set(device, capacity)
      console.warn(
        `view probe hit shading refused: ${capacity} rays need more than the storage binding of this device holds (min of maxStorageBufferBindingSize and maxBufferSize); the hits are lit from the surface atlas`,
      )
    }
    return undefined
  }
  const key = litKeyOf(settings, light)
  const kernels = rays.sceneTrace.maskHold.use(
    'screen hit shading',
    key,
    probeLitMaker(device, key),
    isSwapped,
    isPending,
  )?.kernel
  if (!kernels?.ready) return undefined
  // The budget refusing the lists leaves the hits lit from the imprints (the held lists are given back either way).
  const resources = (state.hitShaded = admitLitListResources(
    device,
    state.hitShaded,
    LIT_LABEL,
    capacity,
  ))
  return resources && bind(kernels, rays, resources, hit)
}
