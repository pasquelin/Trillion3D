import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { namedEntries } from '../../../gpu/core/computeBindings.ts'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import type { ReflectionSettings } from '../../../../../sdk-core/src/contracts/reflectionOptions.ts'
import type { TraceInputs, TraceResources } from '../trace/traceGroups.ts'
import { rayFogBindEntries } from '../../../lighting/rays/view/rayFog.ts'
import {
  REFLECTION_FOG_BINDINGS,
  REFLECTION_TRACE_BINDINGS,
} from '../../../lighting/reflections/trace/traceBindings.ts'
import { probeCacheKernels } from './kernels.ts'
import { programSwapped } from '../../../lighting/deferred/compileLedger.ts'
import {
  PROBE_CACHE_BINDINGS,
  PROBE_CACHE_PROBES,
} from '../../../lighting/reflections/probeCache/wgsl.ts'

/** The two dispatches of the probe cache in the trace's passes (`encodeReflectionTrace`): `limits` before the screen stage, `reads` after the scene stage,
 *  each over the opaque surface's tracing tiles. */
export interface ProbeCacheStage {
  limits(pass: GPUComputePassEncoder, tiles: GPUBuffer): void
  reads(pass: GPUComputePassEncoder, tiles: GPUBuffer): void
}

/** A view's group, the identity of what it names, the kernels of its image and the stage that dispatches them, made once a view. */
interface Bound {
  readonly ids: ReturnType<typeof createWebgpuBindIdentity>
  group?: GPUBindGroup
  kernels?: ReturnType<typeof probeCacheKernels>
  stage?: ProbeCacheStage
}

/** Each view's `Bound`, by the view's trace groups. */
const bound = new WeakMap<object, Bound>()

/** What the probe cache holds of the view whose trace is `trace` forgotten — its group, the
 *  identity of the grids and inputs it named, its stage —: the traced reflections module's stop
 *  (`releaseReflections`), which retires those grids. The next image that reads the cache makes
 *  them again. */
export const releaseProbeCacheStage = (trace: object) => void bound.delete(trace)

/** The kernel `entry` of `held`'s image over the list `tiles`. */
function dispatchCache(
  pass: GPUComputePassEncoder,
  tiles: GPUBuffer,
  held: Bound,
  entry: 'cacheLimits' | 'cacheReads',
) {
  pass.setPipeline(held.kernels!.pipeline(entry))
  pass.setBindGroup(0, held.group!)
  pass.dispatchWorkgroupsIndirect(tiles, 0)
}

/** The stage of a view, dispatching what `held` holds at each image: made once, not one an image. */
const stageOver = (held: Bound): ProbeCacheStage => ({
  limits: (pass, tiles) => dispatchCache(pass, tiles, held, 'cacheLimits'),
  reads: (pass, tiles) => dispatchCache(pass, tiles, held, 'cacheReads'),
})

/**
 * THE REFLECTIONS' PROBE CACHE of this image (`reflectionProbeCache`, `../../../lighting/reflections/probeCache/wgsl.ts`): its two kernels over the world's cache, none while the
 * setting is off, the view is not the main one's, the view probes made no cache this image or the program is still compiling — the rays then go their
 * whole length. The program is swapped in (`programSwapped`): the session's first image waits for it, an image after it draws without it while a page's
 * read waits for it (`swapsSettled`), and its landing draws the view again, a still one too.
 */
export function probeCacheStage(
  rt: WebgpuPagesRuntime,
  reflection: TraceResources,
  inputs: TraceInputs,
  settings: ReflectionSettings,
): ProbeCacheStage | undefined {
  if (!settings.probeCache || !settings.enabled) return undefined
  const probes = rt.bounce.probes
  const cache = probes?.cache.views
  const screen = rt.gpu.viewProbes
  const params = screen?.indirect && screen.resources.params
  if (!probes || !cache || !params) return undefined
  const kernels = probeCacheKernels(reflection.device, cache.light)
  if (!programSwapped(reflection.device, kernels.programs, rt.run.gate)) return undefined
  const { grids, device } = reflection
  const who = reflection.trace
  let held = bound.get(who)
  if (!held) bound.set(who, (held = { ids: createWebgpuBindIdentity() }))
  const { ids } = held
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  const { next } = ids
  let n = 0
  next[n++] = kernels.layout
  next[n++] = grids
  next[n++] = inputs.flags
  next[n++] = inputs.normals
  next[n++] = inputs.lobes
  next[n++] = inputs.lights
  next[n++] = inputs.blue
  next[n++] = inputs.fog.cubemap
  next[n++] = inputs.fog.sampler
  next[n++] = params
  next[n++] = probes.uniform
  next[n++] = probes.table
  next[n++] = cache.final
  next[n++] = cache.raw
  next[n++] = cache.sky
  if (next.length !== n) next.length = n
  const moved = ids.moved()
  if (!held.group || moved) {
    const C = PROBE_CACHE_BINDINGS.at
    held.group = device.createBindGroup({
      label: 'Trillion3D reflection probe cache',
      layout: kernels.layout,
      entries: [
        ...namedEntries(REFLECTION_TRACE_BINDINGS, {
          flags: inputs.flags,
          normals: inputs.normals,
          lobes: inputs.lobes,
          rays: grids.rays,
          tiles: { buffer: grids.tracing },
          lights: { buffer: inputs.lights },
          blue: inputs.blue,
          traceOut: grids.fresh,
        }),
        ...rayFogBindEntries(REFLECTION_FOG_BINDINGS, true, inputs.fog),
        ...namedEntries(C, {
          params: { buffer: params },
          bounceGrid: { buffer: probes.uniform },
          cacheFinal: cache.final,
          cacheRaw: cache.raw,
          cacheSky: cache.sky,
        }),
        { binding: PROBE_CACHE_PROBES, resource: probes.table },
      ],
    })
  }
  held.kernels = kernels
  return (held.stage ??= stageOver(held))
}
