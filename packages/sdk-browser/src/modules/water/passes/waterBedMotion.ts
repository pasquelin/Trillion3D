// The motion of the bed seen through the water (`waterBedMotionWgsl.ts`), written over the water's vectors once its surface is shaded,
// for a temporal pass that draws a display larger than the image.
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { bindableBuffer } from '../../../gpu/core/storageBuffer.ts'
import {
  computeBufferEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  namedEntries,
} from '../../../gpu/core/computeBindings.ts'
import { moduleStageOver } from '../../../gpu/core/computeStages.ts'
import { ComputeRun } from '../../../gpu/core/lazyComputePass.ts'
import { swappedPipeline } from '../../../lighting/deferred/compileLedger.ts'
import { followsLast } from '../../../frame/loop/imageNumber.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { WATER_VELOCITY_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import type { TaaFrameState } from '../../../post/taa/frameState.ts'
import { VECTOR_FORMAT } from '../../../post/taa/velocityWgsl.ts'
import { WATER_TILE_PIXELS } from '../waterLayout.ts'
import type { WaterTargets } from '../waterTargets.ts'
import type { WaterFrame } from './waterFrame.ts'
import { moversTexture, type WaterMovers } from './waterMovers.ts'
import { WATER_BED_BINDINGS, WATER_BED_FORMAT, waterBedMotionWgsl } from './waterBedMotionWgsl.ts'

const LABEL = 'Trillion3D water bed motion'
const PASS: GPUComputePassDescriptor = { label: WATER_VELOCITY_PASS }

const programs = oncePerDevice((device) => {
  const B = WATER_BED_BINDINGS
  const layout = device.createBindGroupLayout({
    label: LABEL,
    entries: [
      computeBufferEntry(B.view, 'uniform'),
      computeBufferEntry(B.since, 'uniform'),
      computeTextureEntry(B.waterDepth, 'depth'),
      computeTextureEntry(B.opaqueDepth, 'depth'),
      computeTextureEntry(B.normals, 'float'),
      computeTextureEntry(B.specular, 'uint'),
      computeTextureEntry(B.last, 'uint'),
      computeStorageTextureEntry(B.now, WATER_BED_FORMAT),
      computeStorageTextureEntry(B.vectors, VECTOR_FORMAT),
      computeBufferEntry(B.tiles, 'read-only-storage'),
      computeBufferEntry(B.args, 'read-only-storage'),
      computeTextureEntry(B.ownVectors, 'uint'),
    ],
  })
  const module = device.createShaderModule({ label: LABEL, code: waterBedMotionWgsl() })
  const stage = (entry: string) => moduleStageOver(device, [layout], module, entry, LABEL)
  return { layout, view: stage('csWaterBedView'), tiles: stage('csWaterBed') }
})

/** What the bed's motion keeps from image to image, beside the water's targets: the water's normals of this image and the last, the
 *  groups that read one and write the other, and the image they were last written for. */
export interface WaterBed {
  textures: readonly GPUTexture[]
  /** The own vectors of what moves under the water. */
  movers: WaterMovers
  since: GPUBuffer
  words: Float32Array<ArrayBuffer>
  held: Uint32Array<ArrayBuffer>
  /** The group that writes each of the two textures, and what both name. */
  groups: GPUBindGroup[]
  named: readonly unknown[]
  /** The texture this image writes. */
  at: number
  /** The view's history and the image the last normals are of, and that image's jitter. */
  state: TaaFrameState | undefined
  image: number
  jitter: Float64Array
}

const makeBed = (device: GPUDevice, { width, height }: WaterTargets): WaterBed => {
  const words = new Float32Array(4)
  const texture = () =>
    device.createTexture({
      label: LABEL,
      size: { width, height },
      format: WATER_BED_FORMAT,
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    })
  return {
    textures: [texture(), texture()],
    movers: { texture: moversTexture(device), drawn: false },
    since: bindableBuffer(device, LABEL, 16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST),
    words,
    held: new Uint32Array(words.buffer),
    groups: [],
    named: [],
    at: 0,
    state: undefined,
    image: 0,
    jitter: new Float64Array(2),
  }
}

/** The groups of `bed`, made again where what they name moved. */
function bedGroups(f: WaterFrame, bed: WaterBed, uniform: GPUBuffer, vectors: GPUTextureView) {
  const { targets, depthView } = f
  const own = bed.movers.texture
  const named = [depthView, vectors, own]
  if (named.every((view, i) => view === bed.named[i])) return bed.groups
  const views = bed.textures.map((texture) => texture.createView())
  bed.named = named
  const ownVectors = own.createView()
  return (bed.groups = [0, 1].map((at) =>
    f.device.createBindGroup({
      label: LABEL,
      layout: programs(f.device).layout,
      entries: namedEntries(WATER_BED_BINDINGS, {
        view: { buffer: uniform },
        since: { buffer: bed.since },
        waterDepth: targets.views.waterDepth,
        opaqueDepth: depthView,
        normals: targets.views.normals,
        specular: targets.views.specular,
        last: views[1 - at],
        now: views[at],
        vectors,
        tiles: { buffer: targets.tileList },
        args: { buffer: targets.tileArgs },
        ownVectors,
      }),
    }),
  ))
}

/** Whether the image is drawn smaller than its display and accumulated: what the bed's motion is for. */
const waterBedFollowed = ({ gpu }: Pick<WebgpuPagesRuntime, 'gpu'>) =>
  !!gpu.temporal?.frame.active &&
  (gpu.targetSize[0]! < gpu.displaySize[0]! || gpu.targetSize[1]! < gpu.displaySize[1]!)

const run = new ComputeRun()

/** The vectors of the water's texels that show its bed, over the listed tiles or the view. Nothing where the water draws no vectors
 *  (`thinWaterVelocityOutputPass: 'none'`), where no temporal pass draws a larger display (`waterBedFollowed`), nor while the program
 *  compiles: no frame waits for it, and its landing draws the view again. Returns the passes encoded. */
export function encodeBedMotion(f: WaterFrame) {
  const { rt, device, encoder, targets } = f
  const velocity = rt.gpu.velocity
  if (f.settings.thinWaterVelocityOutputPass === 'none') return 0
  if (!velocity?.measured || !waterBedFollowed(rt)) return 0
  const { tiles, view } = programs(device)
  const pipeline = swappedPipeline(device, f.listed ? tiles : view, rt.run.gate)
  if (!pipeline) return 0
  const bed = (targets.bed ??= makeBed(device, targets))
  const { frame: state } = velocity
  const group = bedGroups(f, bed, velocity.uniform, velocity.vectors)[bed.at]
  // The jitters shift what the texels show right and up: rows go down.
  bed.words[0] = bed.jitter[0]! - state.jitter[0]!
  bed.words[1] = state.jitter[1]! - bed.jitter[1]!
  bed.held[2] = bed.state === state && followsLast(bed.image, rt.run.viewFrames) ? 1 : 0
  bed.held[3] = bed.movers.drawn ? 1 : 0
  bed.movers.drawn = false
  device.queue.writeBuffer(bed.since, 0, bed.words)
  const pass = run.begin(encoder).pass(PASS)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  if (f.listed) pass.dispatchWorkgroupsIndirect(targets.tileDispatch, 0)
  else
    pass.dispatchWorkgroups(
      ceilDiv(f.width, WATER_TILE_PIXELS),
      ceilDiv(f.height, WATER_TILE_PIXELS),
    )
  run.end()
  bed.at = 1 - bed.at
  bed.state = state
  bed.image = rt.run.viewFrames
  bed.jitter.set(state.jitter)
  return 1
}
