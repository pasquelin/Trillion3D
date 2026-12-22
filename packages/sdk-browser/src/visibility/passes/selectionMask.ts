import {
  preparedPipeline,
  type PreparedPipeline,
  stageSwapped,
  UNCULLED_TRIANGLES,
} from '../../lighting/deferred/fullscreen.ts'
import { clearedAttachment } from '../../gpu/core/passTargets.ts'
import { OUTLINE_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { uniformBlock, type UniformBlock } from '../../gpu/core/uniformBlock.ts'
import { sizedBuffer } from '../../gpu/core/sizedBuffer.ts'
import { createCachedGroup } from '../../gpu/bind/cachedGroup.ts'
import {
  bufferEntries,
  computeBufferEntries,
  sequentialEntries,
} from '../../gpu/core/computeBindings.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { taaRenderJitter } from '../../post/taa/frame.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import { DEPTH_FORMAT, sceneDepthState } from '../../scene/targetFormats.ts'
import { DEPTH_CLEAR } from '../../camera/depthConvention.ts'
import { visGroupFor } from './visGroup.ts'
import {
  SELECTION_ROWS_CLAMP,
  SELECTION_ROWS_ENTRY,
  SELECTION_ROWS_HEAD,
  SELECTION_HEAD_WGSL,
  SELECTION_ROWS_HEADER,
  SELECTION_ROWS_WGSL,
} from './selectionRowsWgsl.ts'
import {
  VIS_SELECTION_FRAGMENT,
  VIS_SELECTION_VERTEX,
  visSelectionShader,
} from './selectionMaskWgsl.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { preparedComputeStage } from '../../gpu/core/computeStages.ts'

/** The selection mask's format: nothing, hidden by the scene or shown (`SELECTION_HIDDEN`). */
const SELECTION_MASK_FORMAT: GPUTextureFormat = 'r8unorm'

/** Bytes of the selection's uniform, the `Selection` struct (`visSelectionWgsl`), which the row
 *  kernel reads too. */
const SELECTION_UNIFORM_BYTES = 64

/** The mask's side is a multiple of `MASK_STEP` with `MASK_ROOM` to spare, made again to grow, or
 *  once it holds `MASK_SHRINK` times the rectangle asked: a moving selection does not remake it each
 *  image, and a small one after a large one does not clear and store the large one's pixels. */
const MASK_STEP = 64,
  MASK_ROOM = 1.25,
  MASK_SHRINK = 4

/** The most batches the list holds: a selection's rows, whatever the list of visible clusters can
 *  hold (`cutMaxVisibleClusters`); past them an instance draws nothing (`selectionBatch`). A
 *  million batches are far more than an editor's selection draws, in 4 MB. */
const SELECTION_BATCHES = 1 << 20

/** Bytes of the rows' dispatch the head writes: x, y, z and a spare word. */
const ROWS_ARGS_BYTES = 16

/**
 * The clip transform of the selection's vertices into `out` (`Selection.clip`): the image's jitter
 * `jitter`, in the pixels of the target `target` the matrix was shifted for (`jitterViewProjection`:
 * `x += 2·jx/w·w`, `y += 2·jy/h·w`), taken off, then the display `display` cropped to the rectangle
 * `rect` (`x0, y0, x1, y1` in display pixels, y down): a clip position `p` lands at
 * `p.xy·out.xy + out.zw·p.w`, the rectangle's own clip square.
 */
export function selectionClip(
  out: Float32Array | Float64Array,
  jitter: ArrayLike<number>,
  target: ArrayLike<number>,
  display: ArrayLike<number>,
  rect: ArrayLike<number>,
) {
  const width = rect[2]! - rect[0]!,
    height = rect[3]! - rect[1]!
  const sx = display[0]! / width,
    sy = display[1]! / height
  const ox = (display[0]! - 2 * rect[0]!) / width - 1,
    oy = 1 - (display[1]! - 2 * rect[1]!) / height
  out[0] = sx
  out[1] = sy
  out[2] = ox - ((2 * jitter[0]!) / target[0]!) * sx
  out[3] = oy - ((2 * jitter[1]!) / target[1]!) * sy
  return out
}

/** What one outline of the chain holds of its mask: its uniform, uploaded before the image's
 *  commands run — one each, so no outline's rectangle overwrites another's —, and its two groups. */
interface Outlined {
  readonly block: UniformBlock
  /** Its mask and the mask's depth: each outline's own, sized to its rectangle. */
  mask: GPUTexture | undefined
  maskView: GPUTextureView | undefined
  depth: GPUTexture | undefined
  depthView: GPUTextureView | undefined
  readonly headGroup: ReturnType<typeof createCachedGroup>
  readonly rowsGroup: ReturnType<typeof createCachedGroup>
  readonly drawGroup: ReturnType<typeof createCachedGroup>
  /** What each group names, rewritten in place each image. */
  readonly headInputs: GPUBuffer[]
  readonly rowsInputs: GPUBuffer[]
  readonly drawInputs: unknown[]
}

/** What a runtime holds of its selection masks on its device `device`: the programs and their
 *  layouts, each outline's own, the list of rows (grown only) and the rows' dispatch, the image's
 *  jitter. */
interface Held {
  readonly device: GPUDevice
  readonly headLayout: GPUBindGroupLayout
  readonly rowsLayout: GPUBindGroupLayout
  readonly drawLayout: GPUBindGroupLayout
  readonly head: PreparedPipeline<GPUComputePipeline>
  readonly rows: PreparedPipeline<GPUComputePipeline>
  readonly clamp: PreparedPipeline<GPUComputePipeline>
  readonly outlines: Outlined[]
  readonly jitter: Float64Array
  drawFor: GPUBindGroupLayout | undefined
  drawClipping: Clipping | undefined
  draw: PreparedPipeline<GPURenderPipeline> | undefined
  list: GPUBuffer | undefined
  args: GPUBuffer | undefined
}
const states = new WeakMap<WebgpuPagesRuntime, Held>()

const LABEL = `${OUTLINE_PASS} selection`

/** A compute layout of `types`, and a kernel of `module` at its entry `entryPoint` over it. */
function kernelOf(device: GPUDevice, module: GPUShaderModule, types: GPUBufferBindingType[]) {
  const group = device.createBindGroupLayout({ label: LABEL, entries: computeBufferEntries(types) })
  const layout = device.createPipelineLayout({ bindGroupLayouts: [group] })
  const kernel = (entryPoint: string) =>
    preparedComputeStage(device, layout, module, entryPoint, undefined, LABEL)
  return { group, kernel }
}

/** The runtime's hold, made again on a device that is not the one it was made on. */
function heldOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  let held = states.get(rt)
  if (held?.device === device) return held
  const fragment = GPUShaderStage.FRAGMENT
  const head = kernelOf(
    device,
    device.createShaderModule({ label: LABEL, code: SELECTION_HEAD_WGSL }),
    ['read-only-storage', 'storage', 'uniform', 'storage'],
  )
  const rows = kernelOf(
    device,
    device.createShaderModule({ label: LABEL, code: SELECTION_ROWS_WGSL }),
    ['read-only-storage', 'read-only-storage', 'read-only-storage', 'storage', 'uniform'],
  )
  held = {
    device,
    headLayout: head.group,
    rowsLayout: rows.group,
    drawLayout: device.createBindGroupLayout({
      label: LABEL,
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
    outlines: [],
    jitter: new Float64Array(2),
    drawFor: undefined,
    drawClipping: undefined,
    draw: undefined,
    list: undefined,
    args: undefined,
  }
  states.set(rt, held)
  return held
}

/** The selection's draw over the visibility group layout `vis`, prepared once a layout. Both faces;
 *  the nearest selected surface of a pixel kept. */
function drawProgram(device: GPUDevice, held: Held, vis: GPUBindGroupLayout, clipping?: Clipping) {
  if (held.drawFor !== vis || held.drawClipping !== clipping || !held.draw) {
    const module = device.createShaderModule({ label: LABEL, code: visSelectionShader(clipping) })
    held.draw = preparedPipeline(device, {
      label: LABEL,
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
function readyDraw(rt: WebgpuPagesRuntime, device: GPUDevice, vis: GPUBindGroupLayout) {
  const { gate } = rt.run,
    held = heldOf(rt, device),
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

/** The mask's side for `asked` pixels: a step's multiple with room, the device's widest at most. */
const maskSide = (asked: number, widest: number) =>
  clampLowWins(MASK_STEP * ceilDiv(asked * MASK_ROOM, MASK_STEP), asked, widest)

/** The outline's mask and its depth for a `width × height` rectangle, made again to grow or to
 *  shrink (`MASK_SHRINK`). */
function targetsOf(device: GPUDevice, held: Outlined, width: number, height: number) {
  const { mask } = held
  const fits = !!mask && mask.width >= width && mask.height >= height
  if (fits && mask.width * mask.height <= MASK_SHRINK * width * height) return
  if (mask) retire(device, mask)
  if (held.depth) retire(device, held.depth)
  const widest = device.limits.maxTextureDimension2D
  const size = { width: maskSide(width, widest), height: maskSide(height, widest) }
  const usage = GPUTextureUsage.RENDER_ATTACHMENT
  held.mask = device.createTexture({
    label: LABEL,
    size,
    format: SELECTION_MASK_FORMAT,
    usage: usage | GPUTextureUsage.TEXTURE_BINDING,
  })
  held.depth = device.createTexture({ label: LABEL, size, format: DEPTH_FORMAT, usage })
  held.maskView = held.mask.createView()
  held.depthView = held.depth.createView()
}

/** The outline `nth`'s own uniform and groups. */
const outlinedOf = (device: GPUDevice, held: Held, nth: number) =>
  (held.outlines[nth] ??= {
    block: uniformBlock(device, LABEL, SELECTION_UNIFORM_BYTES),
    mask: undefined,
    maskView: undefined,
    depth: undefined,
    depthView: undefined,
    headGroup: createCachedGroup(),
    rowsGroup: createCachedGroup(),
    drawGroup: createCachedGroup(),
    headInputs: [],
    rowsInputs: [],
    drawInputs: [],
  })

/** Writes an outline's uniform: the clip transform, the jitter, the scene's size and texels per
 *  display pixel, the rectangle's corner, the batches of a row. */
function writeUniform(
  rt: WebgpuPagesRuntime,
  held: Held,
  block: UniformBlock,
  rect: ArrayLike<number>,
) {
  const { targetSize, displaySize } = rt.gpu,
    { corners, perRow } = rt.vis.gpuBins!
  const jitter = taaRenderJitter(rt, held.jitter)
  const { f, u } = block.words
  selectionClip(f, jitter, targetSize, displaySize, rect)
  f[4] = jitter[0]!
  f[5] = jitter[1]!
  f[6] = targetSize[0]!
  f[7] = targetSize[1]!
  f[8] = targetSize[0]! / displaySize[0]!
  f[9] = targetSize[1]! / displaySize[1]!
  f[10] = rect[0]!
  f[11] = rect[1]!
  u[12] = perRow
  u[13] = corners
  block.send()
}

const maskTarget = clearedAttachment()
const maskDepth: GPURenderPassDepthStencilAttachment = {
  view: undefined as never,
  depthLoadOp: 'clear',
  depthClearValue: DEPTH_CLEAR,
  depthStoreOp: 'discard',
}
const MASK_PASS: GPURenderPassDescriptor = frameRecord({
  label: OUTLINE_PASS,
  colorAttachments: [maskTarget],
  depthStencilAttachment: maskDepth,
})
const ROWS_PASS: GPUComputePassDescriptor = { label: OUTLINE_PASS }

/** The command's head and the rows' dispatch (`SELECTION_HEAD_WGSL`), then the rows of the chosen
 *  roots (`SELECTION_ROWS_WGSL`), a thread a row the image listed: one pass, each dispatch seeing
 *  the one before's writes; `inputs` the visible list, the page table, the chosen roots, the list and
 *  the rows' dispatch. */
function encodeRows(
  device: GPUDevice,
  held: Held,
  outlined: Outlined,
  encoder: GPUCommandEncoder,
  [visible, pages, chosen, list, args]: readonly GPUBuffer[],
) {
  const { buffer } = outlined.block
  const headed = outlined.headInputs
  headed[0] = visible!
  headed[1] = list!
  headed[2] = buffer
  headed[3] = args!
  const inputs = outlined.rowsInputs
  inputs[0] = visible!
  inputs[1] = pages!
  inputs[2] = chosen!
  inputs[3] = list!
  inputs[4] = buffer
  const compute = encoder.beginComputePass(ROWS_PASS)
  compute.setBindGroup(
    0,
    outlined.headGroup(device, held.headLayout, headed, () => bufferEntries(headed)),
  )
  compute.setPipeline(held.head.get()!)
  compute.dispatchWorkgroups(1)
  compute.setBindGroup(
    0,
    outlined.rowsGroup(device, held.rowsLayout, inputs, () => bufferEntries(inputs)),
  )
  compute.setPipeline(held.rows.get()!)
  compute.dispatchWorkgroupsIndirect(args!, 0)
  // The instances held to the list's room.
  compute.setPipeline(held.clamp.get()!)
  compute.dispatchWorkgroups(1)
  compute.end()
}

/** The listed rows drawn into the mask over `rect` (`draw` over the visibility group `group`);
 *  `inputs` the list, the scene's depth and identifiers, the chosen roots. */
function encodeDraw(
  device: GPUDevice,
  held: Held,
  outlined: Outlined,
  encoder: GPUCommandEncoder,
  draw: GPURenderPipeline,
  group: GPUBindGroup,
  [list, depth, ids, chosen]: readonly [GPUBuffer, GPUTextureView, GPUTextureView, GPUBuffer],
  rect: ArrayLike<number>,
) {
  const { buffer } = outlined.block
  const drawn = outlined.drawInputs
  drawn[0] = buffer
  drawn[1] = list
  drawn[2] = depth
  drawn[3] = ids
  drawn[4] = chosen
  maskTarget.view = outlined.maskView!
  maskDepth.view = outlined.depthView!
  const pass = encoder.beginRenderPass(MASK_PASS)
  pass.setViewport(0, 0, rect[2]! - rect[0]!, rect[3]! - rect[1]!, 0, 1)
  pass.setPipeline(draw)
  pass.setBindGroup(0, group)
  pass.setBindGroup(
    1,
    outlined.drawGroup(device, held.drawLayout, drawn, () =>
      sequentialEntries([{ buffer }, { buffer: list }, depth, ids, { buffer: chosen }]),
    ),
  )
  pass.drawIndirect(list, 0)
  pass.end()
}

/**
 * THE SELECTION'S MASK of the outline `nth` this image (`visSelectionWgsl`): the rows of the roots whose bits `chosen` sets, listed from the image's own
 * decode (`SELECTION_ROWS_WGSL`), drawn again over the rectangle `rect` of the display (its pixels,
 * `x0, y0, x1, y1`) with the camera's matrix, the jitter taken off (`selectionClip`), each pixel the
 * selection covers set, and whether the scene shows it. Returns the mask, its rectangle's corner at
 * its texel `(0, 0)`; none when the image drew no visibility, or while a program compiles
 * (`readyDraw`).
 */
function drawSelectionMask(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  chosen: GPUBuffer,
  rect: ArrayLike<number>,
  nth: number,
) {
  const { gpu, vis, run } = rt,
    { device, depthView } = gpu,
    { visView, pageTable, visBindGroupLayout, gpuBins: bins } = vis
  const visible = run.gpuSelection?.visible
  if (!run.depthDrawn || !device || !depthView || !visible || !bins) return undefined
  if (!visView || !pageTable || !visBindGroupLayout) return undefined
  const held = heldOf(rt, device)
  const draw = readyDraw(rt, device, visBindGroupLayout)
  const group = visGroupFor(rt, device, 0)
  if (!draw || !group) return undefined
  const list = (held.list = sizedBuffer(
    device,
    held.list,
    4 * (SELECTION_ROWS_HEADER + Math.min(bins.cap * bins.perRow, SELECTION_BATCHES)),
    GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT,
    `${LABEL} rows`,
  ))
  const args = (held.args = sizedBuffer(
    device,
    held.args,
    ROWS_ARGS_BYTES,
    GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT,
    `${LABEL} dispatch`,
  ))
  const outlined = outlinedOf(device, held, nth)
  targetsOf(device, outlined, rect[2]! - rect[0]!, rect[3]! - rect[1]!)
  writeUniform(rt, held, outlined.block, rect)
  encodeRows(device, held, outlined, encoder, [visible, pageTable, chosen, list, args])
  encodeDraw(device, held, outlined, encoder, draw, group, [list, depthView, visView, chosen], rect)
  run.gpuDrawCalls++
  return outlined.maskView
}

/** The bytes the selection masks hold: each outline's mask and depth, the list, the uniforms. */
function selectionBytes(rt: WebgpuPagesRuntime) {
  const held = states.get(rt)
  if (!held) return 0
  let bytes = (held.list?.size ?? 0) + (held.args?.size ?? 0)
  for (const outlined of held.outlines) {
    const { mask } = outlined
    bytes += SELECTION_UNIFORM_BYTES + (mask ? mask.width * mask.height * (1 + 4) : 0)
  }
  return bytes
}

/** The masks, depths and uniforms of the outlines from the `count`th on retired: the chain holds
 *  `count` outlines now. */
function trimSelection(rt: WebgpuPagesRuntime, count: number) {
  const held = states.get(rt)
  if (!held || held.outlines.length <= count) return
  for (const { mask, depth, block } of held.outlines.splice(count))
    for (const made of [mask, depth, block.buffer]) if (made) retire(held.device, made)
}

/** The selection masks given up: every outline's (`trimSelection`), the list and the rows' dispatch
 *  retired, made again by the next outline that asks. */
function releaseSelection(rt: WebgpuPagesRuntime) {
  const held = states.get(rt)
  if (!held) return
  trimSelection(rt, 0)
  for (const made of [held.list, held.args]) if (made) retire(held.device, made)
  held.list = held.args = undefined
}

/** What the outline draws its selection's mask with (`OverlayFrame.selection`): one a runtime. */
export type SelectionMasks = {
  /** The mask of the `nth` outline (`drawSelectionMask`). */
  draw(
    encoder: GPUCommandEncoder,
    chosen: GPUBuffer,
    rect: ArrayLike<number>,
    nth: number,
  ): GPUTextureView | undefined
  /** The bytes its masks hold. */
  readonly bytes: number
  /** Gives back the masks of the outlines from the `count`th on. */
  trim(count: number): void
  /** Gives every mask back. */
  release(): void
}
const masks = new WeakMap<WebgpuPagesRuntime, SelectionMasks>()

/** The runtime's selection masks (`SelectionMasks`), made once. */
export function selectionMasksOf(rt: WebgpuPagesRuntime): SelectionMasks {
  let made = masks.get(rt)
  if (!made) {
    made = {
      draw: (encoder, chosen, rect, nth) => drawSelectionMask(rt, encoder, chosen, rect, nth),
      get bytes() {
        return selectionBytes(rt)
      },
      trim: (count) => trimSelection(rt, count),
      release: () => releaseSelection(rt),
    }
    masks.set(rt, made)
  }
  return made
}
