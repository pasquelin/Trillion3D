import { namedEntries } from '../../../gpu/core/computeBindings.ts'
import { TRACE_SCENE_HIT } from '../screen/traceSceneWgsl.ts'
import { surfaceHitEntries, type SurfaceHitReads } from '../../../lighting/surfaceCache/hitWgsl.ts'
import type { TranslucencyGiState } from './gpu.ts'
import type { TranslucencyGiKernels } from './kernels.ts'
import { TRACE_GI_BINDINGS, TRACE_GI_LIGHT, TRACE_GI_PROBES } from './traceWgsl.ts'

/** What the trace reads beyond the volume's own: the screen probes' parameters, the cascades' uniform and atlas, the lights, the blue noise, the
 *  radiance cache's maps and the distance field and surface cache the rays are marched through. */
export interface GiTraceInputs {
  params: GPUBuffer
  bounceGrid: GPUBuffer
  probes: GPUTextureView
  lights: GPUBuffer
  blue: GPUTextureView
  cacheFinal: GPUTextureView
  cacheRaw: GPUTextureView
  cacheSky: GPUTextureView
  reads: SurfaceHitReads
}

/** The trace's group: made again only when what it names moved. */
export function traceGroupOf(
  device: GPUDevice,
  state: TranslucencyGiState,
  kernels: TranslucencyGiKernels,
  i: GiTraceInputs,
) {
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the next
  // write made one, at each image.
  const { next } = state.trace
  let n = 0
  next[n++] = state.resources!.frame
  next[n++] = state.resources!.cones[0]
  next[n++] = kernels.trace.layout
  next[n++] = i.params
  next[n++] = i.bounceGrid
  next[n++] = i.probes
  next[n++] = i.lights
  next[n++] = i.blue
  next[n++] = i.cacheFinal
  next[n++] = i.cacheRaw
  next[n++] = i.cacheSky
  next[n++] = i.reads.field
  // The hit's resources, one by one: the object holding them is written in place each image (`hitCards.ts`).
  next[n++] = i.reads.hit.tables
  next[n++] = i.reads.hit.depth
  next[n++] = i.reads.hit.final
  next[n++] = i.reads.hit.feedback
  next[n++] = i.reads.hit.grid
  next[n++] = i.reads.hit.instances
  if (next.length !== n) next.length = n
  // Asked every time: the identity takes what it saw, so that a group made again after the resources were replaced is not made twice.
  const moved = state.trace.moved()
  if (state.traceGroup && !moved) return state.traceGroup
  const { frame, cones } = state.resources!
  return (state.traceGroup = device.createBindGroup({
    label: 'Trillion3D translucency GI trace',
    layout: kernels.trace.layout,
    entries: [
      ...namedEntries(TRACE_GI_BINDINGS.at, {
        params: { buffer: i.params },
        frame: { buffer: frame },
        bounceGrid: { buffer: i.bounceGrid },
        lights: { buffer: i.lights },
        blue: i.blue,
        cacheFinal: i.cacheFinal,
        cacheRaw: i.cacheRaw,
        cacheSky: i.cacheSky,
      }),
      { binding: TRACE_GI_LIGHT, resource: cones[0] },
      { binding: TRACE_GI_PROBES, resource: i.probes },
      ...surfaceHitEntries(TRACE_SCENE_HIT, i.reads.field, i.reads.hit),
    ],
  }))
}
