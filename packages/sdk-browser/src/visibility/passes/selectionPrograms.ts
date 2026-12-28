/**
 * THE PROGRAMS OF THE SELECTION'S MASK (`./selectionMask.ts`): the rows' kernels and the draw, with
 * the layouts of their groups, one set a runtime. Apart from the mask, so that a frame's entry starts
 * them as it sees an outline (`KIND_RULES.outline.ask`), before any image draws one.
 */
import {
  preparedPipeline,
  type PreparedPipeline,
  stageSwapped,
  UNCULLED_TRIANGLES,
} from '../../lighting/deferred/fullscreen.ts'
import { OUTLINE_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { computeBufferEntries } from '../../gpu/core/computeBindings.ts'
import { preparedComputeStage } from '../../gpu/core/computeStages.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import { sceneDepthState } from '../../scene/targetFormats.ts'
import {
  SELECTION_HEAD_WGSL,
  SELECTION_ROWS_CLAMP,
  SELECTION_ROWS_ENTRY,
  SELECTION_ROWS_HEAD,
  SELECTION_ROWS_WGSL,
} from './selectionRowsWgsl.ts'
import {
  VIS_SELECTION_FRAGMENT,
  VIS_SELECTION_VERTEX,
  visSelectionShader,
} from './selectionMaskWgsl.ts'

/** The selection mask's format: nothing, hidden by the scene or shown (`SELECTION_HIDDEN`). */
export const SELECTION_MASK_FORMAT: GPUTextureFormat = 'r8unorm'

/** The label of all the selection's mask makes. */
export const SELECTION_LABEL = `${OUTLINE_PASS} selection`

/** A runtime's programs on `device`; the draw over the visibility group layout `drawFor`. */
interface SelectionPrograms {
  readonly device: GPUDevice
  readonly headLayout: GPUBindGroupLayout
  readonly rowsLayout: GPUBindGroupLayout
  readonly drawLayout: GPUBindGroupLayout
  readonly head: PreparedPipeline<GPUComputePipeline>
  readonly rows: PreparedPipeline<GPUComputePipeline>
  readonly clamp: PreparedPipeline<GPUComputePipeline>
  drawFor: GPUBindGroupLayout | undefined
  drawClipping: Clipping | undefined
  draw: PreparedPipeline<GPURenderPipeline> | undefined
}
const made = new WeakMap<WebgpuPagesRuntime, SelectionPrograms>()

/** A compute layout of `types`, and a kernel of `module` at its entry `entryPoint` over it. */
function kernelOf(device: GPUDevice, module: GPUShaderModule, types: GPUBufferBindingType[]) {
  const group = device.createBindGroupLayout({
    label: SELECTION_LABEL,
    entries: computeBufferEntries(types),
  })
  const layout = device.createPipelineLayout({ bindGroupLayouts: [group] })
  const kernel = (entryPoint: string) =>
    preparedComputeStage(device, layout, module, entryPoint, undefined, SELECTION_LABEL)
  return { group, kernel }
}

/** The runtime's programs, made again on a device that is not the one they were made on. */
export function selectionPrograms(rt: WebgpuPagesRuntime, device: GPUDevice) {
  let held = made.get(rt)
  if (held?.device === device) return held
  const fragment = GPUShaderStage.FRAGMENT
  const head = kernelOf(
    device,
    device.createShaderModule({ label: SELECTION_LABEL, code: SELECTION_HEAD_WGSL }),
    ['read-only-storage', 'storage', 'uniform', 'storage'],
  )
  const rows = kernelOf(
    device,
    device.createShaderModule({ label: SELECTION_LABEL, code: SELECTION_ROWS_WGSL }),
    ['read-only-storage', 'read-only-storage', 'read-only-storage', 'storage', 'uniform'],
  )
  held = {
    device,
    headLayout: head.group,
    rowsLayout: rows.group,
    drawLayout: device.createBindGroupLayout({
      label: SELECTION_LABEL,
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | fragment, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: fragment, texture: { sampleType: 'depth' } },
        { binding: 3, visibility: fragment, texture: { sampleType: 'uint' } },
        { binding: 4, visibility: fragment, buffer: { type: 'read-only-storage' } },
      ],
    }),
    head: head.kernel(SELECTION_ROWS_HEAD),
    rows: rows.kernel(SELECTION_ROWS_ENTRY),
    clamp: rows.kernel(SELECTION_ROWS_CLAMP),
    drawFor: undefined,
    drawClipping: undefined,
    draw: undefined,
  }
  made.set(rt, held)
  return held
}

/** The selection's draw over the visibility group layout `vis`, prepared once a layout. Both faces;
 *  the nearest selected surface of a pixel kept. */
function drawProgram(
  device: GPUDevice,
  held: SelectionPrograms,
  vis: GPUBindGroupLayout,
  clipping?: Clipping,
) {
  if (held.drawFor !== vis || held.drawClipping !== clipping || !held.draw) {
    const module = device.createShaderModule({
      label: SELECTION_LABEL,
      code: visSelectionShader(clipping),
    })
    held.draw = preparedPipeline(device, {
      label: SELECTION_LABEL,
      layout: device.createPipelineLayout({ bindGroupLayouts: [vis, held.drawLayout] }),
      vertex: { module, entryPoint: VIS_SELECTION_VERTEX },
      fragment: {
        module,
        entryPoint: VIS_SELECTION_FRAGMENT,
        targets: [{ format: SELECTION_MASK_FORMAT }],
      },
      primitive: UNCULLED_TRIANGLES,
      depthStencil: sceneDepthState(true, 'greater'),
    })
    held.drawFor = vis
    held.drawClipping = clipping
  }
  return held.draw
}

/** The selection's draw once every program of the mask is compiled, none before: each missing one
 *  is swapped in (`stageSwapped`), all of them at once, the image drawn without the outline until
 *  they land. */
export function readyDraw(rt: WebgpuPagesRuntime, device: GPUDevice, vis: GPUBindGroupLayout) {
  const { gate } = rt.run,
    held = selectionPrograms(rt, device),
    draw = drawProgram(device, held, vis, rt.setup.clipping)
  let ready = stageSwapped(device, draw, gate)
  ready = stageSwapped(device, held.head, gate) && ready
  ready = stageSwapped(device, held.rows, gate) && ready
  ready = stageSwapped(device, held.clamp, gate) && ready
  return ready ? draw.get() : undefined
}

/** At a frame's entry (`KIND_RULES.outline.ask`): the programs of the selection's mask started beside
 *  the outline's own, not at the first image that draws it. */
export function askSelectionMask(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { visBindGroupLayout } = rt.vis
  if (visBindGroupLayout) readyDraw(rt, device, visBindGroupLayout)
}
