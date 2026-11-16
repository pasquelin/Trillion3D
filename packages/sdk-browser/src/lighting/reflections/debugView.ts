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
  REFLECTION_HISTORY_ENTRY,
  REFLECTION_STAGES_ENTRY,
} from './debugViewWgsl.ts'
import type { ReflectionGrids } from './grids.ts'
import { reflectionLightView } from './group.ts'
import type { TraceInputs } from './trace/traceGroups.ts'
import { REFLECTION_LIGHT_VIEW_BINDING, REFLECTION_VIEW_BINDING } from './viewLayout.ts'

const LABEL = 'Trillion3D reflection views'
const FRAGMENT = 2

/** The layouts, the uniform of the render pixels a display pixel spans and the two pipelines, once a device. */
const programs = oncePerDevice((device: GPUDevice) => {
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
  const layout = device.createPipelineLayout({ bindGroupLayouts: [own, view] })
  const pipeline = (entry: string) =>
    screenPassPipeline(device, `${LABEL} ${entry}`, REFLECTION_DEBUG_WGSL, entry, layout)
  return {
    own,
    view,
    shown: device.createBuffer({
      label: LABEL,
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    stages: pipeline(REFLECTION_STAGES_ENTRY),
    history: pipeline(REFLECTION_HISTORY_ENTRY),
  }
})
type Programs = ReturnType<typeof programs>

/** The groups a surface's grids are drawn with: its own, one for each parity of its history's turn about, and the views' over the
 *  reflection's view and the lighting's, all made again when a resource they name is another (`createWebgpuBindIdentity`). */
type Groups = { own: GPUBindGroup[]; view: GPUBindGroup }
const kept = new WeakMap<
  ReflectionGrids,
  { identity: ReturnType<typeof createWebgpuBindIdentity>; groups: Groups }
>()

function groupsOf(
  device: GPUDevice,
  made: Programs,
  grids: ReflectionGrids,
  inputs: TraceInputs,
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

/** Whether the image draws a view of the reflections' state over it (`encodeReflectionDebug`): its mode is one of the two and an image
 *  that traced made the grids it reads. Read where the image's target is chosen: such an image composes into the display colour, which
 *  is presented once the view is drawn over it. */
export const reflectionDebugDrawn = ({ run, gpu }: Pick<WebgpuPagesRuntime, 'run' | 'gpu'>) =>
  (run.diagnostic === 'reflection-stages' || run.diagnostic === 'reflection-history') &&
  !!gpu.reflection?.gridsMade

/** The render pixels a display pixel spans, written to the views' uniform. */
const shown = new Float32Array(4)

/** Draws the view of the reflections' state `rt` shows (`'reflection-stages'`, `'reflection-history'`) over its display image: the opaque
 *  surface's fresh texels where this image cast their rays, and the history its accumulation wrote this image (`trace.parity`) beside
 *  the one it read. */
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
  const made = programs(device)
  const pipeline = (rt.run.diagnostic === 'reflection-stages' ? made.stages : made.history).get()
  if (!pipeline) return
  shown[0] = gpu.targetSize[0] / gpu.displaySize[0]
  shown[1] = gpu.targetSize[1] / gpu.displaySize[1]
  device.queue.writeBuffer(made.shown, 0, shown)
  const { inputs, grids, uniform, trace } = reflection
  const groups = groupsOf(device, made, grids, inputs, uniform, light)
  drawScreenPass(encoder, `${LABEL} ${rt.run.diagnostic}`, pipeline, gpu.displayView, [
    groups.own[trace.parity]!,
    groups.view,
  ])
}
