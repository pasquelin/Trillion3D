/**
 * THE VIEWS OF THE REFLECTIONS' STATE over the display image, drawn after the image is composed (`debugViewWgsl.ts`): the stage that
 * answered each texel's ray (`'reflection-stages'`) and the state of each pixel's history (`'reflection-history'`). An image that draws one
 * composes into the display colour, which is then presented (`reflectionDebugDrawn`, `composesOnCanvas`): composed onto the canvas alone, or
 * kept for its slot, the view's pass wrote a display colour nobody showed. Nothing is made, nothing runs, while neither is drawn: the
 * programs are compiled on the first image that asks one, off the frame, and an image whose reflections made no grid draws none.
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { drawScreenPass, screenPassPipeline } from '../../diagnostic/see/screenPass.ts'
import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import {
  REFLECTION_DEBUG_BINDING as D,
  REFLECTION_DEBUG_WGSL,
  REFLECTION_FRONT_DEBUG_WGSL,
  REFLECTION_HISTORY_ENTRY,
  REFLECTION_STAGES_ENTRY,
} from './debugViewWgsl.ts'
import type { ReflectionGrids } from './grids.ts'
import { reflectionLightView } from '../rays/view/group.ts'
import type { TraceInputs } from '../../modules/reflections/engine.ts'
import { REFLECTION_LIGHT_VIEW_BINDING, REFLECTION_VIEW_BINDING } from '../rays/view/viewLayout.ts'
import { reflectionDebugDrawn } from './frame.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'
import { gpuDeviceLedgerOf } from '../../gpu/core/deviceLedger.ts'

const LABEL = 'Trillion3D reflection views'
const FRAGMENT = 2

/** The layouts, the uniform of the render pixels a display pixel spans and the two pipelines, once a device. */
export const reflectionViewPrograms = oncePerDevice((device: GPUDevice) => {
  const texture = (binding: number, sampleType: GPUTextureSampleType = 'uint') => ({
    binding,
    visibility: FRAGMENT,
    texture: { sampleType },
  })
  const uniform = (binding: number) => ({
    binding,
    visibility: FRAGMENT,
    buffer: { type: 'uniform' as const },
  })
  const own = device.createBindGroupLayout({
    label: LABEL,
    entries: [
      texture(D.flags),
      texture(D.normals, 'unfilterable-float'),
      texture(D.lobes),
      texture(D.fresh),
      texture(D.history),
      texture(D.last),
      uniform(D.shown),
    ],
  })
  const view = device.createBindGroupLayout({
    label: `${LABEL} view`,
    entries: [uniform(REFLECTION_VIEW_BINDING), uniform(REFLECTION_LIGHT_VIEW_BINDING)],
  })
  const pipeline = (entry: string, front = false) =>
    screenPassPipeline(
      device,
      `${LABEL} ${entry}${front ? ' front' : ''}`,
      front ? REFLECTION_FRONT_DEBUG_WGSL : REFLECTION_DEBUG_WGSL,
      entry,
      [own, view],
    )
  return {
    own,
    view,
    // Held by design for the device's life, made once: a session's close sweeps it as such, never as forgotten.
    shown: heldByDesign(device, uniformBuffer(device, LABEL, 16)),
    stages: pipeline(REFLECTION_STAGES_ENTRY),
    history: pipeline(REFLECTION_HISTORY_ENTRY),
    front: {
      stages: pipeline(REFLECTION_STAGES_ENTRY, true),
      history: pipeline(REFLECTION_HISTORY_ENTRY, true),
    },
  }
})
/** `buffer`, declared to `device`'s ledger as held by design. */
function heldByDesign(device: GPUDevice, buffer: GPUBuffer) {
  gpuDeviceLedgerOf(device)?.declareHeld(buffer)
  return buffer
}
type Programs = ReturnType<typeof reflectionViewPrograms>

/** The groups a surface's grids are drawn with: its own, one for each parity of its history's turn about, and the views' over the
 *  reflection's view and the lighting's, all made again when a resource they name is another (`createWebgpuBindIdentity`). */
type Groups = { own: GPUBindGroup[]; view: GPUBindGroup }
const kept = new WeakMap<
  ReflectionGrids,
  { identity: ReturnType<typeof createWebgpuBindIdentity>; groups: Groups }
>()

/** The surface a view's pass reads: its flags, normals and lobes, as its trace's group binds them. */
type DebugSurface = Pick<TraceInputs, 'flags' | 'normals' | 'lobes'>

function groupsOf(
  device: GPUDevice,
  made: Programs,
  grids: ReflectionGrids,
  inputs: DebugSurface,
  uniform: GPUBuffer,
  light: GPUBuffer,
): Groups {
  const held = kept.get(grids)
  const identity = held?.identity ?? createWebgpuBindIdentity()
  identity.next.length = 0
  identity.next.push(inputs.flags, inputs.normals, inputs.lobes, uniform, light)
  if (!identity.moved() && held) return held.groups
  const groups: Groups = {
    own: grids.history.map((history, p) =>
      device.createBindGroup({
        label: LABEL,
        layout: made.own,
        entries: [
          { binding: D.flags, resource: inputs.flags },
          { binding: D.normals, resource: inputs.normals },
          { binding: D.lobes, resource: inputs.lobes },
          { binding: D.fresh, resource: grids.fresh },
          { binding: D.history, resource: history },
          { binding: D.last, resource: grids.history[1 - p]! },
          { binding: D.shown, resource: { buffer: made.shown } },
        ],
      }),
    ),
    view: device.createBindGroup({
      label: `${LABEL} view`,
      layout: made.view,
      entries: [
        { binding: REFLECTION_VIEW_BINDING, resource: { buffer: uniform } },
        { binding: REFLECTION_LIGHT_VIEW_BINDING, resource: { buffer: light } },
      ],
    }),
  }
  kept.set(grids, { identity, groups })
  return groups
}

/** The render pixels a display pixel spans, written to the views' uniform. */
const shown = new Float32Array(4)

/** Draws the view of the reflections' state `rt` shows (`'reflection-stages'`, `'reflection-history'`) over its display image: the opaque
 *  surface's fresh texels where this image cast their rays, and the history its accumulation wrote this image (`trace.parity`) beside
 *  the one it read; then, where this image traced the transparents' front surface, the front's own, over the pixels where it reflects. */
export function encodeReflectionDebug(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  const { gpu } = rt
  const reflection = gpu.reflection
  const light = reflectionLightView(rt)
  // Grids made: an image traced, its surface bound into the inputs before (`traceReflections`).
  if (!reflection || !reflectionDebugDrawn(rt) || !light || !gpu.displayView) return
  const made = reflectionViewPrograms(device)
  const stages = rt.run.diagnostic === 'reflection-stages'
  const pipeline = (stages ? made.stages : made.history).get()
  if (!pipeline) return
  shown[0] = gpu.targetSize[0] / gpu.displaySize[0]
  shown[1] = gpu.targetSize[1] / gpu.displaySize[1]
  device.queue.writeBuffer(made.shown, 0, shown)
  const { inputs, grids, trace } = reflection.traced
  const groups = groupsOf(device, made, grids, inputs, reflection.uniform, light)
  drawScreenPass(encoder, `${LABEL} ${rt.run.diagnostic}`, pipeline, gpu.displayView, [
    groups.own[trace.parity]!,
    groups.view,
  ])
  // The front surface's, over it where a front pixel reflects, where this image traced the front: a glass shows its own state, not the
  // state of the surface behind it.
  const front = reflection.frame.front ? reflection.front : undefined
  const frontPipeline = front && (stages ? made.front.stages : made.front.history).get()
  if (!front || !frontPipeline) return
  const frontGroups = groupsOf(device, made, front.grids, front.views, reflection.uniform, light)
  drawScreenPass(encoder, `${LABEL} ${rt.run.diagnostic} front`, frontPipeline, gpu.displayView, [
    frontGroups.own[trace.parity]!,
    frontGroups.view,
  ])
}
