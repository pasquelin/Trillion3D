import { KEEP_ALPHA } from '../../materials/surface/materialBlending.ts'
import {
  preparedPipeline,
  type PreparedPipeline,
  UNCULLED_TRIANGLES,
} from '../../lighting/deferred/fullscreen.ts'
import { MESH_EDGES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { uniformBlock, type UniformBlock } from '../../gpu/core/uniformBlock.ts'
import { createCachedGroup } from '../../gpu/bind/cachedGroup.ts'
import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { taaRenderJitter } from '../../post/taa/frame.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import type { MeshEdges } from '../../../../sdk-core/src/diagnostic/meshEdges.ts'
import { linearToSrgb } from '../../../../math/src/color/color.ts'
import { walkSlots } from './slotWalk.ts'
import { meshEdgesOf } from './binning.ts'
import { selectionClip } from './selectionMask.ts'
import {
  MESH_EDGES_UNIFORM_FLOATS,
  VIS_EDGES_FRAGMENT,
  VIS_EDGES_VERTEX,
  visEdgesShader,
} from './meshEdgesWgsl.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** What a runtime holds of its edges on its device: the group layout, the program over the
 *  visibility layout it was made for, the uniform, the group, the jitter. */
interface Held {
  readonly device: GPUDevice
  readonly layout: GPUBindGroupLayout
  readonly block: UniformBlock
  readonly group: ReturnType<typeof createCachedGroup>
  readonly jitter: Float64Array
  /** The display's rectangle the clip transform lands on, its size written each image. */
  readonly rect: Float64Array
  /** What the group binds this image — the uniform, the scene's depth —, and its entries, listed
   *  only when the group is made again (a resize gives the depth a new view). */
  readonly bound: [GPUBuffer | undefined, GPUTextureView | undefined]
  readonly entries: () => GPUBindGroupEntry[]
  programFor: GPUBindGroupLayout | undefined
  programClipping: Clipping | undefined
  program: PreparedPipeline<GPURenderPipeline> | undefined
}
const states = new WeakMap<WebgpuPagesRuntime, Held>()

/** The runtime's hold, made again on a device that is not the one it was made on. */
function heldOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  let held = states.get(rt)
  if (held?.device === device) return held
  const fragment = GPUShaderStage.FRAGMENT
  const bound: Held['bound'] = [undefined, undefined]
  held = {
    device,
    bound,
    entries: () => sequentialEntries([{ buffer: bound[0]! }, bound[1]!]),
    layout: device.createBindGroupLayout({
      label: MESH_EDGES_PASS,
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | fragment, buffer: { type: 'uniform' } },
        { binding: 1, visibility: fragment, texture: { sampleType: 'depth' } },
      ],
    }),
    block: uniformBlock(device, MESH_EDGES_PASS, MESH_EDGES_UNIFORM_FLOATS * 4),
    group: createCachedGroup(),
    jitter: new Float64Array(2),
    rect: new Float64Array(4),
    programFor: undefined,
    programClipping: undefined,
    program: undefined,
  }
  states.set(rt, held)
  return held
}

/** The edges' program over the visibility layout `vis`, asked: the frames wait for its compile,
 *  once a layout. Both faces, no depth target — the scene's depth is read in the shader —, the
 *  coverage blended over the display colour. */
function programOf(device: GPUDevice, held: Held, vis: GPUBindGroupLayout, clipping?: Clipping) {
  if (held.programFor !== vis || held.programClipping !== clipping || !held.program) {
    const module = device.createShaderModule({
      label: MESH_EDGES_PASS,
      code: visEdgesShader(clipping),
    })
    held.program = preparedPipeline(device, {
      label: MESH_EDGES_PASS,
      layout: device.createPipelineLayout({ bindGroupLayouts: [vis, held.layout] }),
      vertex: { module, entryPoint: VIS_EDGES_VERTEX },
      fragment: {
        module,
        entryPoint: VIS_EDGES_FRAGMENT,
        targets: [
          {
            format: 'rgba8unorm',
            blend: {
              color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              alpha: KEEP_ALPHA,
            },
          },
        ],
      },
      primitive: UNCULLED_TRIANGLES,
    })
    held.programFor = vis
    held.programClipping = clipping
  }
  return held.program.ask()
}

/**
 * @internal Writes the edges' uniform (`MeshEdgesView`) into `held`'s words: the clip transform
 * that takes the jitter `jitter` off — the scene drawn into the top-left `scene` texels of its
 * target —, onto the whole `display` (`selectionClip`), the jitter, the scene's size and its
 * texels per display pixel, whether each surface's colour is drawn, the colour and the opacity of
 * `edges`.
 */
export function writeMeshEdgesView(
  held: Pick<Held, 'block' | 'rect'>,
  edges: MeshEdges,
  jitter: ArrayLike<number>,
  scene: readonly number[],
  display: readonly number[],
) {
  const { f, u } = held.block.words
  held.rect[2] = display[0]!
  held.rect[3] = display[1]!
  selectionClip(f, jitter, scene, display, held.rect)
  f[4] = jitter[0]!
  f[5] = jitter[1]!
  f[6] = scene[0]!
  f[7] = scene[1]!
  f[8] = scene[0]! / display[0]!
  f[9] = scene[1]! / display[1]!
  const { color } = edges
  u[10] = color ? 0 : 1
  // As the display shows it: the edges are laid on display values.
  for (let c = 0; c < 3; c++) f[12 + c] = color ? linearToSrgb(color[c]!) : 1
  f[15] = edges.opacity
}

/** Frees what the runtime holds of its edges, its uniform: the session closed. */
export function disposeMeshEdges(rt: WebgpuPagesRuntime) {
  states.get(rt)?.block.buffer.destroy()
  states.delete(rt)
}

/** Both halves, the main pass's first. */
const HALVES = [false, true] as const

const edgesTarget = frameRecord({
  loadOp: 'load',
  storeOp: 'store',
} as GPURenderPassColorAttachment)
const EDGES: GPURenderPassDescriptor = { label: MESH_EDGES_PASS, colorAttachments: [edgesTarget] }

/**
 * THE MESH EDGES over the display colour (`meshEdgesWgsl.ts`), after the composition and before the
 * guides: what the GPU cut submitted this image — the visibility's indirect slots, both halves, the
 * software raster's rows among them, as the x-ray view walks them (`walkSlots`) — drawn again as
 * edges, unjittered, at the display's resolution, where the scene's depth shows them. Only where
 * edges are asked (`meshEdgesOf`) and the image drew its visibility (`run.depthDrawn`); never in a
 * view drawn for a capture of the lit image (`post` off: a sky light's or a reflection's faces).
 * Nothing is made before the first image that asks it; its program compiles off the frame, the
 * frames waiting for it. Whether it encoded.
 */
export function encodeMeshEdges(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  const { gpu, vis, run } = rt
  const edges = meshEdgesOf(rt)
  if (!edges || !run.depthDrawn || !rt.views.active.overrides.post) return false
  if (!gpu.displayView || !gpu.depthView || !vis.visBindGroupLayout) return false
  const held = heldOf(rt, device)
  const program = programOf(device, held, vis.visBindGroupLayout, rt.setup.clipping).get()
  if (!program) return false
  writeMeshEdgesView(held, edges, taaRenderJitter(rt, held.jitter), gpu.targetSize, gpu.displaySize)
  held.block.send()
  held.bound[0] = held.block.buffer
  held.bound[1] = gpu.depthView
  const group = held.group(device, held.layout, held.bound, held.entries)
  edgesTarget.view = gpu.displayView
  const pass = encoder.beginRenderPass(EDGES)
  pass.setViewport(0, 0, gpu.displaySize[0], gpu.displaySize[1], 0, 1)
  pass.setPipeline(program)
  pass.setBindGroup(1, group)
  for (const rest of HALVES)
    run.gpuDrawCalls += walkSlots(rt, device, pass, rest, undefined, true).draws
  pass.end()
  return true
}
