import { namedEntries } from '../../../gpu/core/computeBindings.ts'
import { TRACE_SCENE_HIT } from '../viewProbes/traceSceneWgsl.ts'
import { surfaceHitEntries, type SurfaceHitReads } from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import type { TranslucentBounceState } from './gpu.ts'
import type { TranslucentBounceKernels } from './kernels.ts'
import { TRACE_GI_BINDINGS, TRACE_GI_LIGHT, TRACE_GI_PROBES } from './traceWgsl.ts'

/** What the trace reads beyond the volume's own: the view probes' parameters, the cascades' uniform and atlas, the lights, the blue noise, the
 *  probe cache's maps and the distance field and surface atlas the rays are marched through. */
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
  state: TranslucentBounceState,
  kernels: TranslucentBounceKernels,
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
  // The field and the generation of its resources, which it makes again in place (a new shape, a
  // field let go and made again: `GlobalFieldRead.readGeneration`), the old ones destroyed once the
  // image that named them is submitted. Held by the field alone, the group went on naming the old
  // page atlas after it was destroyed, wherever the hit's stand-ins moved nothing — no surface atlas
  // read yet, the first view's load —: a frame submitted over a destroyed buffer, the device lost
  // (#1599).
  next[n++] = i.reads.field
  next[n++] = i.reads.field.readGeneration
  // The hit's resources, one by one: the object holding them is written in place each image (`hitImprints.ts`).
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
    label: 'Trillion3D translucent bounce trace',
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
