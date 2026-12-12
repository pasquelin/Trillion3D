import { pipelineGroup } from '../../gpu/core/computeBindings.ts'
import { KEEP_ALPHA } from '../../materials/surface/materialBlending.ts'
import { DISPLAY_FORMAT } from '../../scene/targetFormats.ts'
import { retireOrDestroy } from '../../gpu/core/frameRetire.ts'
import { preparedPipeline, UNCULLED_TRIANGLES } from '../../lighting/deferred/fullscreen.ts'
import { loadedColourTarget } from '../../gpu/core/passTargets.ts'
import { screenPassReady } from '../../diagnostic/see/screenPass.ts'
import { swappedPipeline, type LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { autoKernel } from '../../gpu/core/computeStages.ts'
import { boundGroups } from '../../gpu/bind/boundGroups.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../diagnostic/time/stage/passLabels.ts'
import { DEBUG_LINE_FLOATS, type DebugLines } from '../../diagnostic/see/debugLines.ts'
import {
  DEBUG_GPU_LINES,
  DEBUG_LINE_KIND,
  DEBUG_LINES_DRAW_WGSL,
  DEBUG_LINES_GPU_WGSL,
  DEBUG_VIEW_FLOATS,
} from './debugLinesWgsl.ts'

const LABEL = `${HAIR_STRANDS_PASS_PREFIX}debug lines`
/** The width of a line in the display's pixels. */
const LINE_WIDTH = 2

const kernel = (entry: string) => autoKernel(`${LABEL} ${entry}`, DEBUG_LINES_GPU_WGSL, entry)
const KERNELS = {
  frusta: kernel('debugFrusta'),
  macro: kernel('debugMacroBoxes'),
  nodes: kernel('debugNodeBoxes'),
} as const

/** The boxes the GPU holds, each with how many there are and the buffer that describes them: the deep shadows' slots (`viewInfos`), the macro groups
 *  (`aabb`) and the voxel nodes (`nodes`). */
export interface DebugGpuBoxes {
  readonly frusta?: { readonly count: number; readonly viewInfos: GPUBuffer }
  readonly macro?: { readonly count: number; readonly aabb: GPUBuffer }
  readonly nodes?: { readonly count: number; readonly nodes: GPUBuffer }
}

/** Lines a kernel appended in a buffer of its own, and the indirect arguments of the draw that counts them (`../../lighting/surfaceAtlas/sceneDebug/gpuLines.ts`);
 *  `depth` the opaque depth the lines of the world that are depth tested are drawn against. */
export interface DebugAppendedLines {
  readonly lines: GPUBuffer
  readonly args: GPUBuffer
  readonly depth?: GPUTextureView
}

/** What the lines pass binds for a kind of box: the buffer of its description, at the binding the kernel reads it from. */
const BOXES = [
  ['frusta', 2, (box: { viewInfos: GPUBuffer }) => box.viewInfos],
  ['macro', 3, (box: { aabb: GPUBuffer }) => box.aabb],
  ['nodes', 4, (box: { nodes: GPUBuffer }) => box.nodes],
] as const

/** The buffers of the lines pass: the lines, the viewer's block, and a block of counts for each kind of box. */
function createLineBuffers(device: GPUDevice) {
  const make = (label: string, size: number, usage: GPUBufferUsageFlags) =>
    device.createBuffer({
      label: `${LABEL} ${label}`,
      size,
      usage: usage | GPUBufferUsage.COPY_DST,
    })
  return {
    lines: make('lines', DEBUG_GPU_LINES.end * DEBUG_LINE_FLOATS * 4, GPUBufferUsage.STORAGE),
    view: make('view', DEBUG_VIEW_FLOATS * 4, GPUBufferUsage.UNIFORM),
    viewTranslucent: make('view translucent', DEBUG_VIEW_FLOATS * 4, GPUBufferUsage.UNIFORM),
    viewDepthTested: make('view depth tested', DEBUG_VIEW_FLOATS * 4, GPUBufferUsage.UNIFORM),
    counts: BOXES.map(() => make('count', 16, GPUBufferUsage.UNIFORM)),
  }
}

type LineBuffers = ReturnType<typeof createLineBuffers>

/** The compute pass of each kind of box (`BOXES`). */
const BOX_PASSES: readonly GPUComputePassDescriptor[] = BOXES.map(([name]) => ({
  label: `${LABEL} ${name}`,
}))

/** The group of each kind of box's kernel (`BOXES`): its block of counts, the lines and the buffer that describes the boxes, at
 *  the binding the kernel reads it from; kept while they stay (`boundGroups`). */
const boxGroups = () =>
  BOXES.map(([, binding]) =>
    boundGroups<GPUBuffer, GPUBuffer, GPUBuffer>(1, (device, stage, count, lines, described) =>
      device.createBindGroup({
        layout: stage.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: count } },
          { binding: 1, resource: { buffer: lines } },
          { binding, resource: { buffer: described } },
        ],
      }),
    ),
  )

/** The words of a block of counts, written before each is sent. */
const countWords = new Uint32Array(4)

/** Empties the lines the GPU writes and has each kernel of `boxes` write its boxes, in a compute pass each. A kind
 *  with no box asks no kernel: a view's text draws none (`NO_BOXES`), and compiles nothing of them. A kernel is
 *  swapped in (`swappedPipeline`): a kind turned on after the first image holds no frame, its boxes drawn from the
 *  image it landed, which its landing tells `gate`. */
function encodeGpuBoxes(
  device: GPUDevice,
  gate: LandingGate,
  encoder: GPUCommandEncoder,
  { lines, counts }: LineBuffers,
  groups: ReturnType<typeof boxGroups>,
  boxes: DebugGpuBoxes,
) {
  const gpuBytes = (DEBUG_GPU_LINES.end - DEBUG_GPU_LINES.frusta) * DEBUG_LINE_FLOATS * 4
  encoder.clearBuffer(lines, DEBUG_GPU_LINES.frusta * DEBUG_LINE_FLOATS * 4, gpuBytes)
  for (let at = 0; at < BOXES.length; at++) {
    const kind = BOXES[at]!
    const box = boxes[kind[0]]
    if (!box?.count) continue
    const stage = swappedPipeline(device, KERNELS[kind[0]](device), gate)
    if (!stage) continue
    countWords[0] = box.count
    device.queue.writeBuffer(counts[at]!, 0, countWords)
    const pass = encoder.beginComputePass(BOX_PASSES[at])
    pass.setPipeline(stage)
    pass.setBindGroup(
      0,
      groups[at]!(device, stage, counts[at]!, lines, kind[2](box as never), undefined),
    )
    pass.dispatchWorkgroups(1)
    pass.end()
  }
}

/**
 * THE LINES OF THE DEBUG VIEWS OVER THE DISPLAY: the host's lines (`DebugLines`) and the boxes the GPU writes (`DebugGpuBoxes`) in one buffer,
 * drawn as quads of `LINE_WIDTH` pixels with no depth test, over the image. Made when a view is first shown; its pipelines compile off the frame
 * with no image held for them, as a diagnostic view's screen pass (`screenPassReady`): the lines are drawn from the image they landed,
 * which their landing tells `gate`, the frame gate of the runtime that owns the pass, so a view at rest is drawn again with them.
 * Its buffers are retired with the image that may still name them (`dispose`, on the device its owner holds then; destroyed at once where it
 * holds none): an instrument may close its view while an image is encoded.
 */
export function createDebugLinesGpu(device: GPUDevice, gate: LandingGate) {
  const { pipeline, depthPipeline } = linePipelines(device)
  const buffers = createLineBuffers(device)
  const viewWords = new Float32Array(DEBUG_VIEW_FLOATS)
  const groupOf = lineGroups()
  const boxes = boxGroups()
  // The pass over the display, its target written in place by each image.
  const { target, descriptor: over } = loadedColourTarget(LABEL)
  return {
    /**
     * Draws over `target` (`size` display pixels) the lines of `drawn` and the boxes of `boxes`, seen through `viewProjection`
     * (clip from the world relative to the eye), then the lines a kernel `appended`, as many as its arguments count.
     */
    encode(
      encoder: GPUCommandEncoder,
      display: GPUTextureView,
      size: readonly [number, number],
      viewProjection: ArrayLike<number>,
      drawn: DebugLines,
      gpuBoxes: DebugGpuBoxes,
      appended?: DebugAppendedLines,
    ) {
      const draw = screenPassReady(device, pipeline, gate)
      if (!draw) return
      writeViews(device, buffers, viewWords, viewProjection, size)
      device.queue.writeBuffer(buffers.lines, 0, drawn.data, 0, drawn.count * DEBUG_LINE_FLOATS)
      encodeGpuBoxes(device, gate, encoder, buffers, boxes, gpuBoxes)
      target.view = display
      const pass = encoder.beginRenderPass(over)
      pass.setPipeline(draw)
      // One rule for the three ranges (the host's lines, the boxes the GPU writes, those a kernel appended): the translucent lines first (a backdrop),
      // then the opaque ones (text, marks), so no mark is tinted by a fill laid over it.
      for (let at = 0; at < 2; at++) {
        const uniform = at === 0 ? buffers.viewTranslucent : buffers.view
        pass.setBindGroup(0, groupOf[at]!(device, draw, uniform, buffers.lines, undefined))
        if (drawn.count) pass.draw(6, drawn.count, 0, 0)
        pass.draw(6, DEBUG_GPU_LINES.end - DEBUG_GPU_LINES.frusta, 0, DEBUG_GPU_LINES.frusta)
        if (appended) {
          pass.setBindGroup(0, groupOf[2 + at]!(device, draw, uniform, appended.lines, undefined))
          pass.drawIndirect(appended.args, 0)
        }
      }
      if (appended) drawAgainstDepth(device, gate, pass, depthPipeline, groupOf, buffers, appended)
      pass.end()
    },
    /** The buffers retired on `holder`, the device the owner holds now (`retireOrDestroy`). */
    dispose(holder: GPUDevice | undefined) {
      retireOrDestroy(holder, buffers.lines)
      retireOrDestroy(holder, buffers.view)
      retireOrDestroy(holder, buffers.viewTranslucent)
      retireOrDestroy(holder, buffers.viewDepthTested)
      for (const count of buffers.counts) retireOrDestroy(holder, count)
    },
  }
}

/** The two pipelines of the lines (`createDebugLinesGpu`), compiling off the frame, started, none
 *  asked — no image waits for a debug view's lines —: one for the lines over everything, one for
 *  those drawn against the opaque depth. */
function linePipelines(device: GPUDevice) {
  const module = device.createShaderModule({ label: LABEL, code: DEBUG_LINES_DRAW_WGSL })
  const pipelineOf = (fragment: string) =>
    preparedPipeline(device, {
      label: `${LABEL} ${fragment}`,
      layout: 'auto',
      vertex: { module, entryPoint: 'debugLineVs' },
      fragment: {
        module,
        entryPoint: fragment,
        // A colour of less than full alpha is laid over the image (the tiles' fill).
        // Written out, not STRAIGHT_OVER_ALPHA_KEPT: the slot census golden that would record the explicit
        // `operation` is held by another branch (#1527 takes it once that branch lands).
        targets: [
          {
            format: DISPLAY_FORMAT,
            blend: {
              color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
              alpha: KEEP_ALPHA,
            },
          },
        ],
      },
      primitive: UNCULLED_TRIANGLES,
    }).start()
  return { pipeline: pipelineOf('debugLineFs'), depthPipeline: pipelineOf('debugLineDepthFs') }
}

/** A group for each range drawn (`createDebugLinesGpu`): the host's and the kernel's, each under
 *  the translucent and the opaque uniform, then the depth tested ones — a view's uniform, the
 *  lines, and the opaque depth for the last. Made again only where what they name moved
 *  (`boundGroups`). */
const lineGroups = () =>
  Array.from({ length: 5 }, () =>
    boundGroups<GPUBuffer, GPUBuffer, GPUTextureView | undefined>(
      1,
      (device, pipeline, uniform, lines, depth) =>
        pipelineGroup(
          device,
          pipeline,
          depth
            ? [{ buffer: uniform }, { buffer: lines }, depth]
            : [{ buffer: uniform }, { buffer: lines }],
        ),
    ),
  )

/** The view's uniform of each kind of line — opaque, translucent, depth tested —, seen through
 *  `viewProjection` on `size` display pixels, written through `viewWords`. */
function writeViews(
  device: GPUDevice,
  buffers: LineBuffers,
  viewWords: Float32Array<ArrayBuffer>,
  viewProjection: ArrayLike<number>,
  size: readonly [number, number],
) {
  viewWords.set(viewProjection)
  viewWords[16] = size[0]
  viewWords[17] = size[1]
  viewWords[18] = LINE_WIDTH
  viewWords[19] = DEBUG_LINE_KIND.opaque
  device.queue.writeBuffer(buffers.view, 0, viewWords)
  viewWords[19] = DEBUG_LINE_KIND.translucent
  device.queue.writeBuffer(buffers.viewTranslucent, 0, viewWords)
  viewWords[19] = DEBUG_LINE_KIND.depthTested
  device.queue.writeBuffer(buffers.viewDepthTested, 0, viewWords)
}

/** Then the lines a kernel `appended` against the depth: those the opaque depth hides are dropped
 *  by the pixel. None while that pipeline compiles or where the kernel gave no depth. */
function drawAgainstDepth(
  device: GPUDevice,
  gate: LandingGate,
  pass: GPURenderPassEncoder,
  depthPipeline: ReturnType<typeof linePipelines>['depthPipeline'],
  groupOf: ReturnType<typeof lineGroups>,
  buffers: LineBuffers,
  appended: DebugAppendedLines,
) {
  const againstDepth = screenPassReady(device, depthPipeline, gate)
  if (!againstDepth || !appended.depth) return
  pass.setPipeline(againstDepth)
  pass.setBindGroup(
    0,
    groupOf[4]!(device, againstDepth, buffers.viewDepthTested, appended.lines, appended.depth),
  )
  pass.drawIndirect(appended.args, 0)
}

/** The lines pass of the debug views (`createDebugLinesGpu`). */
export type DebugLinesGpu = ReturnType<typeof createDebugLinesGpu>
