import type { GuideSet } from './guideSet.ts'
import { GUIDE_CORNER_FLOATS, GUIDE_INSTANCE_FLOATS } from './guidePack.ts'
import { GUIDE_UNIFORM_FLOATS, GUIDE_WGSL, writeGuideView } from './guideShaders.ts'
import { preparedPipeline } from '../lighting/deferred/fullscreen.ts'
import { GUIDE_PASS } from '../diagnostic/time/stage/passLabels.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  sequentialEntries,
} from '../gpu/core/computeBindings.ts'
import { createWebgpuBindIdentity } from '../gpu/bind/bindIdentity.ts'
import { heldBuffers } from '../gpu/core/heldBuffers.ts'
import { preparedPipelines } from '../gpu/core/preparedPipelines.ts'
import { releaseSized, sizedTexture, type SizedTexture } from '../gpu/core/sizedTexture.ts'
import { DEPTH_FORMAT } from '../scene/targetFormats.ts'
import { DEPTH_CLEAR } from '../camera/depthConvention.ts'

/** Label of the guide pass: its GPU time is read under this name, apart from the beauty passes. */

const STRIDE = GUIDE_INSTANCE_FLOATS * 4,
  CORNER_STRIDE = GUIDE_CORNER_FLOATS * 4

/** The vertex layouts: a segment an instance, a face's corner a vertex. */
const SEGMENTS: GPUVertexBufferLayout = {
  arrayStride: STRIDE,
  stepMode: 'instance',
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' },
    { shaderLocation: 1, offset: 12, format: 'float32x3' },
    { shaderLocation: 2, offset: 24, format: 'unorm8x4' },
    { shaderLocation: 3, offset: 28, format: 'float32' },
  ],
}
const CORNERS: GPUVertexBufferLayout = {
  arrayStride: CORNER_STRIDE,
  stepMode: 'vertex',
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' },
    { shaderLocation: 1, offset: 12, format: 'unorm8x4' },
  ],
}

/** A way a guide is drawn: segments or `faces`, in the scene or in the `front`. */
type Way = { faces: boolean; front: boolean }

/** The guide pass's group layout and its programs, each compiled off the frame once a guide asks
 *  for it, the frames waiting for it: the segments of the scene at once (`askGuidePass`), the
 *  faces and the foreground's at their first guide. */
function createGuidePrograms(device: GPUDevice) {
  const module = device.createShaderModule({ label: GUIDE_PASS, code: GUIDE_WGSL })
  const layout = device.createBindGroupLayout({
    label: GUIDE_PASS,
    entries: [
      computeBufferEntry(0, 'uniform', GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT),
      computeTextureEntry(1, 'depth', '2d', GPUShaderStage.FRAGMENT),
    ],
  })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const made = preparedPipelines(
    ({ faces, front }: Way) =>
      preparedPipeline(device, {
        label: `${GUIDE_PASS}${faces ? ' faces' : ''}${front ? ' foreground' : ''}`,
        layout: pipelineLayout,
        vertex: {
          module,
          entryPoint: faces ? 'faceMain' : 'vertexMain',
          buffers: [faces ? CORNERS : SEGMENTS],
        },
        fragment: {
          module,
          entryPoint: front ? 'foregroundMain' : 'fragmentMain',
          targets: [{ format: 'rgba8unorm' }],
        },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        // The foreground's own depth: its guides hide one another, nothing of the scene does.
        depthStencil: front
          ? { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'greater' }
          : undefined,
      }),
    ({ faces, front }) => Number(faces) + 2 * Number(front),
  )
  /** The program of `way`, asked: none while it compiles. */
  const program = (faces: boolean, front: boolean) => made.of({ faces, front }).ask().get()
  program(false, false)
  return { layout, program }
}

const guideTarget = { loadOp: 'load', storeOp: 'store' } as GPURenderPassColorAttachment
const GUIDE: GPURenderPassDescriptor = { label: GUIDE_PASS, colorAttachments: [guideTarget] }
const frontDepth: GPURenderPassDepthStencilAttachment = {
  view: undefined as never,
  depthLoadOp: 'clear',
  depthClearValue: DEPTH_CLEAR,
  depthStoreOp: 'discard',
}
/** The foreground's depth: at the display's size, made while a guide of it is shown. */
const frontDepthSpec = () => ({
  label: `${GUIDE_PASS} foreground depth`,
  format: DEPTH_FORMAT,
  usage: GPUTextureUsage.RENDER_ATTACHMENT,
})
const FRONT: GPURenderPassDescriptor = {
  label: `${GUIDE_PASS} foreground`,
  colorAttachments: [guideTarget],
  depthStencilAttachment: frontDepth,
}

type Packed = ReturnType<GuideSet['pack']>

/** A layer's instances and corners, each grown to the next power of two, the outgrown one retired,
 *  and uploaded only when the layer packed anew. */
function layerVertices(device: GPUDevice, label: string) {
  let instances: GPUBuffer | undefined, corners: GPUBuffer | undefined, uploaded: unknown
  const held = heldBuffers()
  const usage = GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
  return {
    upload(packed: Packed) {
      if (uploaded === packed) return
      if (packed.count) {
        instances = held.grow(device, label, packed.count * STRIDE, usage)
        device.queue.writeBuffer(instances, 0, packed.data)
      }
      if (packed.corners) {
        corners = held.grow(device, `${label} faces`, packed.corners * CORNER_STRIDE, usage)
        device.queue.writeBuffer(corners, 0, packed.faces)
      }
      uploaded = packed
    },
    get instances() {
      return instances!
    },
    get corners() {
      return corners!
    },
    drop() {
      held.drop(device, label)
      held.drop(device, `${label} faces`)
      instances = corners = uploaded = undefined
    },
  }
}

/** The segments and faces of `packed` drawn over `pass`'s target with `drawn`'s programs. */
function drawLayer(
  pass: GPURenderPassEncoder,
  group: GPUBindGroup,
  vertices: ReturnType<typeof layerVertices>,
  packed: Packed,
  drawn: Programs,
) {
  pass.setBindGroup(0, group)
  if (drawn.segments) {
    pass.setPipeline(drawn.segments)
    pass.setVertexBuffer(0, vertices.instances)
    pass.draw(6, packed.count)
  }
  if (drawn.faces) {
    pass.setPipeline(drawn.faces)
    pass.setVertexBuffer(0, vertices.corners)
    pass.draw(packed.corners)
  }
}

/**
 * One layer's buffers — its uniform (the view, at its own anchor), its instances and corners
 * (`layerVertices`), and the group binding the uniform and the scene depth.
 */
function createLayerBuffers(device: GPUDevice, layout: GPUBindGroupLayout, label: string) {
  let uniform: GPUBuffer | undefined, group: GPUBindGroup | undefined
  const view = new Float32Array(GUIDE_UNIFORM_FLOATS)
  /** The group binds the uniform and the depth target, made again when one moved — a resize gives
   *  the depth a new view (`createWebgpuBindIdentity`). */
  const bound = createWebgpuBindIdentity()
  const vertices = layerVertices(device, label)
  return {
    /** The uniform made at the first image, the vertices uploaded, the group bound to `depth`,
     *  the view written (`writeGuideView`) at the layer's anchor. */
    prepare(packed: Packed, depth: GPUTextureView, write: ViewWriter) {
      uniform ??= device.createBuffer({
        label,
        size: GUIDE_UNIFORM_FLOATS * 4,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      })
      vertices.upload(packed)
      bound.next[0] = uniform
      bound.next[1] = depth
      if (bound.moved())
        group = device.createBindGroup({
          layout,
          entries: sequentialEntries([{ buffer: uniform }, depth]),
        })
      write(view, packed.anchor)
      device.queue.writeBuffer(uniform, 0, view)
    },
    /** Its segments and faces drawn over the pass's target with `drawn`'s programs. */
    draw: (pass: GPURenderPassEncoder, packed: Packed, drawn: Programs) =>
      drawLayer(pass, group!, vertices, packed, drawn),
    dispose() {
      uniform?.destroy()
      vertices.drop()
      uniform = group = undefined
    },
  }
}

type Programs = { segments: GPURenderPipeline | null; faces: GPURenderPipeline | null }

/** The programs a layer's `packed` draws with, in the foreground or not; none while one compiles. */
function programsOf(
  programs: ReturnType<typeof createGuidePrograms>,
  packed: Packed,
  front: boolean,
) {
  const segments = packed.count ? programs.program(false, front) : null,
    faces = packed.corners ? programs.program(true, front) : null
  if (segments === undefined || faces === undefined) return undefined
  return { segments, faces }
}

/** What writes a layer's view uniform at its anchor (`writeGuideView`). */
type ViewWriter = (into: Float32Array, anchor: Float64Array) => void
const viewWriter =
  (
    camera: { viewProjection: ArrayLike<number> },
    [width, height]: readonly number[],
    pixelRatio: number,
    jitter: ArrayLike<number>,
    scene?: ArrayLike<number>,
  ): ViewWriter =>
  (into, anchor) =>
    writeGuideView(into, camera.viewProjection, anchor, width!, height!, pixelRatio, jitter, scene)

/** One layer drawn in a pass of its own over the target: the scene's, or the foreground's on its
 *  own depth `front` (`FRONT`). */
function drawLayerPass(
  encoder: GPUCommandEncoder,
  layer: ReturnType<typeof createLayerBuffers>,
  packed: Packed,
  drawn: Programs,
  [depth, write]: readonly [GPUTextureView, ViewWriter],
  front: SizedTexture | undefined,
) {
  layer.prepare(packed, depth, write)
  if (front) frontDepth.view = front.view
  const pass = encoder.beginRenderPass(front ? FRONT : GUIDE)
  layer.draw(pass, packed, drawn)
  pass.end()
}

/** Whether a layer packed anything to draw. */
const drawsAny = (packed: Packed) => packed.count + packed.corners > 0

/**
 * The WebGPU guide pass. Nothing exists until a guide is shown: the frame entry that first finds
 * one makes the pass (`../frame/loop/framePipelines.ts`), whose pipeline compiles off the frame
 * from then, the frame held on it; its buffers are made by the first image it draws. It draws on
 * the display colour target, AFTER temporal accumulation and composition, with the camera's
 * unjittered view-projection: the guides never enter the history the next image reprojects, so a
 * moving camera cannot smear them, and a still one does not make them shimmer. It reads the opaque
 * depth as a texture and tests against it in the shader, the scene's depth carried along its slopes
 * to the guide's own point (`guideDepthLimit`, `guideShaders.ts`): the scene was drawn jittered and
 * maybe smaller, the guides are not, and a guide lying on a surface compares the same every image.
 * Then the guides of the foreground, packed and uploaded apart, in a pass of their own over
 * everything, ordered by a depth of their own the size of the display, made while one is shown —
 * as Unreal draws its editor's gizmos after the image (`SDPG_Foreground`,
 * `RenderForegroundEditorPrimitives`).
 */
export function createWebgpuGuidePass(device: GPUDevice) {
  const programs = createGuidePrograms(device)
  const layers = [
    createLayerBuffers(device, programs.layout, GUIDE_PASS),
    createLayerBuffers(device, programs.layout, `${GUIDE_PASS} foreground`),
  ] as const
  let front: SizedTexture | undefined
  return {
    /**
     * Draws the visible guides over `color`, tested against `depth`, seen through the camera's
     * own view-projection — never the jittered one — at the host's `pixelRatio`; `jitter` is the
     * pixel offset `depth` was drawn with, `scene` the size it was drawn at, the display's by
     * default; then those of the foreground over everything. Returns false, and encodes nothing,
     * when none is shown, or none of its layers' programs is compiled yet (asked: the frames wait
     * for them); a layer whose program compiles is left out meanwhile, the other drawn.
     */
    encode(
      encoder: GPUCommandEncoder,
      guides: GuideSet,
      color: GPUTextureView,
      depth: GPUTextureView,
      camera: { viewProjection: ArrayLike<number> },
      size: readonly number[],
      pixelRatio: number,
      jitter: ArrayLike<number>,
      scene?: ArrayLike<number>,
    ) {
      const packs = [guides.pack(), guides.pack(true)] as const
      // Each layer's programs first, before anything of it is uploaded: a layer whose program
      // compiles waits for it (asked: the frames wait), the other drawn meanwhile.
      const drawn = packs.map((packed, k) =>
        drawsAny(packed) ? programsOf(programs, packed, k === 1) : null,
      )
      if (!drawn[0] && !drawn[1]) return false
      guideTarget.view = color
      front = drawsAny(packs[1])
        ? sizedTexture(device, front, [size[0]!, size[1]!], frontDepthSpec())
        : releaseSized(device, front)
      const write = viewWriter(camera, size, pixelRatio, jitter, scene)
      for (const k of [0, 1] as const)
        if (drawn[k] && (k === 0 || front))
          drawLayerPass(
            encoder,
            layers[k],
            packs[k],
            drawn[k]!,
            [depth, write],
            k ? front : undefined,
          )
      return true
    },
    dispose() {
      for (const layer of layers) layer.dispose()
      front = releaseSized(device, front)
    },
  }
}

export type WebgpuGuidePass = ReturnType<typeof createWebgpuGuidePass>
