/**
 * THE VIEWS OF THE REFLECTIONS' STATE over the display image, drawn after the image is composed (`debugViewWgsl.ts`): the stage that
 * answered each texel's ray (`'reflection-stages'`) and the state of each pixel's history (`'reflection-history'`). Nothing is made,
 * nothing runs, while neither is drawn: the programs are compiled on the first image that asks one, off the frame, and an image whose
 * reflections made no grid draws none.
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { drawScreenPass, screenPassPipeline } from '../../diagnostic/see/screenPass.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import {
  REFLECTION_DEBUG_BINDING as D,
  REFLECTION_DEBUG_WGSL,
  REFLECTION_HISTORY_ENTRY,
  REFLECTION_STAGES_ENTRY,
} from './debugViewWgsl.ts'
import type { ReflectionGrids } from './grids.ts'
import { REFLECTION_VIEW_BINDING } from './viewLayout.ts'

const LABEL = 'Trillion3D reflection views'
const FRAGMENT = 2

/** The layouts, the uniform of the render pixels a display pixel spans and the two pipelines, once a device. */
const programs = oncePerDevice((device: GPUDevice) => {
  const texture = (binding: number): GPUBindGroupLayoutEntry => ({
    binding,
    visibility: FRAGMENT,
    texture: { sampleType: 'uint' },
  })
  const own = device.createBindGroupLayout({
    label: LABEL,
    entries: [
      texture(D.fresh),
      texture(D.history),
      { binding: D.shown, visibility: FRAGMENT, buffer: { type: 'uniform' } },
    ],
  })
  const view = device.createBindGroupLayout({
    label: `${LABEL} view`,
    entries: [
      { binding: REFLECTION_VIEW_BINDING, visibility: FRAGMENT, buffer: { type: 'uniform' } },
    ],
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

/** The groups of a surface's grids, one for each parity of its history's turn about, and of a view's uniform, kept for them. */
const ownGroups = new WeakMap<ReflectionGrids, GPUBindGroup[]>()
const viewGroups = new WeakMap<GPUBuffer, GPUBindGroup>()

function ownGroup(device: GPUDevice, made: Programs, grids: ReflectionGrids, parity: number) {
  let held = ownGroups.get(grids)
  if (!held) {
    held = grids.history.map((history) =>
      device.createBindGroup({
        label: LABEL,
        layout: made.own,
        entries: [
          { binding: D.fresh, resource: grids.fresh },
          { binding: D.history, resource: history },
          { binding: D.shown, resource: { buffer: made.shown } },
        ],
      }),
    )
    ownGroups.set(grids, held)
  }
  return held[parity]!
}

function viewGroup(device: GPUDevice, made: Programs, uniform: GPUBuffer) {
  let held = viewGroups.get(uniform)
  if (!held) {
    held = device.createBindGroup({
      label: `${LABEL} view`,
      layout: made.view,
      entries: [{ binding: REFLECTION_VIEW_BINDING, resource: { buffer: uniform } }],
    })
    viewGroups.set(uniform, held)
  }
  return held
}

/** The render pixels a display pixel spans, written to the views' uniform. */
const shown = new Float32Array(4)

/** Draws the view of the reflections' state `rt` shows (`'reflection-stages'`, `'reflection-history'`) over its display image: the opaque
 *  surface's fresh texels and the history its accumulation wrote this image (`trace.parity`). */
export function encodeReflectionDebug(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  const mode = rt.run.diagnostic
  if (mode !== 'reflection-stages' && mode !== 'reflection-history') return
  const { gpu } = rt
  const reflection = gpu.reflection
  if (!reflection?.gridsMade || !gpu.displayView) return
  const made = programs(device)
  const pipeline = (mode === 'reflection-stages' ? made.stages : made.history).get()
  if (!pipeline) return
  shown[0] = gpu.targetSize[0] / gpu.displaySize[0]
  shown[1] = gpu.targetSize[1] / gpu.displaySize[1]
  device.queue.writeBuffer(made.shown, 0, shown)
  drawScreenPass(encoder, `${LABEL} ${mode}`, pipeline, gpu.displayView, [
    ownGroup(device, made, reflection.grids, reflection.trace.parity),
    viewGroup(device, made, reflection.uniform),
  ])
}
