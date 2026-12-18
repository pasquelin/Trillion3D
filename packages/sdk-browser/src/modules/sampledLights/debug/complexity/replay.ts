/**
 * THE GPU SIDE OF THE LIGHT COMPLEXITY VIEW, run inside the sampling's own compute pass (`sampledLights.ts`) where the view asks: the replay of the weighing for the pixel under the cursor
 * (`replayWgsl.ts`, one group), and the cost of sampling every pixel (`costWgsl.ts`, a thread a pixel). Both are compiled when first asked, off the frame, and run when compiled.
 */
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import {
  computeBufferEntry,
  computeStorageTextureEntry,
} from '../../../../gpu/core/computeBindings.ts'
import { startedComputeProgram } from '../../../../gpu/core/computeStages.ts'
import { swappedPipeline, type LandingGate } from '../../../../lighting/deferred/compileLedger.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { variantLabel, type ContractKey } from '../../../../lighting/deferred/contractCuts.ts'
import { DEFERRED_BINDINGS } from '../../../../lighting/deferred/bindings.ts'
import { createPassGroup } from '../../../../lighting/deferred/passGroup.ts'
import { SAMPLED_BINDINGS } from '../../../../lighting/lightSampling/bindings.ts'
import { SAMPLED_GROUP } from '../../../../lighting/lightSampling/layout.ts'
import { COMPLEXITY_ENTRY_WORDS, COMPLEXITY_MAX_LIGHTS } from './entries.ts'
import { COST_ENTRY, costWgsl } from './costWgsl.ts'
import { REPLAY_ENTRY, replayWgsl } from './replayWgsl.ts'
import { geometryLayoutEntries } from '../../geometryLayout.ts'

const B = SAMPLED_BINDINGS
const D = DEFERRED_BINDINGS

/** The texture format the cost is written in. */
export const COMPLEXITY_COST_FORMAT: GPUTextureFormat = 'r32float'

/** What the replay and the cost read of the image the sampling lit. */
export interface ComplexityImage {
  readonly key: ContractKey
  /** Whether the image is the nearest translucent layer's, and whether the rectangle lights' pictures are read. */
  readonly front: boolean
  readonly textured: boolean
  /** The layout entries the sampling's kernels start with and end with (the pixel's layers, the lights, the light grid, the uniform; the guide, the noise, the vectors, the thin and lobe targets), with
   *  the resources they bind: the names that tell a group from another, and the entries made when one is to be made. */
  readonly layoutEntries: readonly GPUBindGroupLayoutEntry[]
  readonly groupKeys: readonly unknown[]
  readonly groupEntries: () => GPUBindGroupEntry[]
  /** What the cost reads: the words, the depth, the view, the lights, the light grid, the suns' ranks and the uniform. */
  readonly cost: {
    readonly words: GPUTextureView
    readonly depth: GPUTextureView
    readonly view: GPUBuffer
    readonly lights: GPUBuffer
    readonly tiles: GPUBuffer
    readonly sunRanks: GPUBuffer
    readonly params: GPUBuffer
    readonly size: readonly [number, number]
  }
}

/** What the view asks of an image: the pixel to replay and where the result goes, and where the cost goes. */
export interface ComplexityRequest {
  readonly cursor: readonly [number, number]
  readonly result?: GPUBuffer
  readonly cost?: GPUTextureView
  /** Told which part was encoded this image: the replay of the pixel, or the cost of every pixel. */
  readonly encoded: (part: 'replay' | 'cost') => void
}

const costLayoutEntries = (): GPUBindGroupLayoutEntry[] => [
  ...geometryLayoutEntries(),
  computeBufferEntry(D.tiles, 'read-only-storage'),
  computeBufferEntry(D.sunRanks, 'read-only-storage'),
  computeBufferEntry(B.params, 'uniform'),
  computeStorageTextureEntry(B.complexityCost, COMPLEXITY_COST_FORMAT, 'write-only'),
]

/** The replay's pipeline for an image, cut for its program, with the label it was cut for and its groups. */
type ReplayProgram = ReturnType<typeof startedComputeProgram> & {
  label: string
  group: ReturnType<typeof createPassGroup>
}

/** What the view holds on a device, made once: the request's buffer and words, the entries, the cost's program and groups, and the
 *  replay's, cut for the last image's program. */
interface ComplexityHeld {
  readonly device: GPUDevice
  readonly failed: (error: unknown) => void
  readonly requestBuffer: GPUBuffer
  readonly entries: GPUBuffer
  /** The cursor's words, rewritten for each replay. */
  readonly requestWords: Uint32Array<ArrayBuffer>
  readonly costProgram: ReturnType<typeof startedComputeProgram>
  readonly costGroup: ReturnType<typeof createPassGroup>
  replay: ReplayProgram | undefined
}

/** The replay's and the cost's pipelines and resources of a device, made when the view first asks. */
export function createLightComplexity(device: GPUDevice, failed: (error: unknown) => void) {
  const requestBuffer = device.createBuffer({
    label: 'Trillion3D light complexity request',
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const entries = device.createBuffer({
    label: 'Trillion3D light complexity entries',
    size: COMPLEXITY_MAX_LIGHTS * COMPLEXITY_ENTRY_WORDS * 4,
    usage: GPUBufferUsage.STORAGE,
  })
  const costProgram = startedComputeProgram(
    device,
    failed,
    'Trillion3D light complexity cost',
    costLayoutEntries(),
    costWgsl(),
    COST_ENTRY,
  )
  const held: ComplexityHeld = {
    device,
    failed,
    requestBuffer,
    entries,
    requestWords: new Uint32Array(4),
    costProgram,
    costGroup: createPassGroup(device, costProgram.layout),
    replay: undefined,
  }
  return {
    /** Encodes what `request` asks of `image` into the compute pass `pass`: nothing for a part whose pipeline compiles, swapped in
     *  meanwhile (`programSwapped`): asked for the session's first image, which waits for it, started after it, no frame held, a page's
     *  read waiting for it and its landing telling `gate`. */
    encode(
      pass: GPUComputePassEncoder,
      image: ComplexityImage,
      request: ComplexityRequest,
      gate: LandingGate,
    ) {
      encodeReplay(held, pass, image, request, gate)
      encodeCost(held, pass, image, request, gate)
    },
    /** Gives the buffers back, each retired with the image that may still name it, and forgets the groups. */
    release() {
      retire(held.device, held.requestBuffer)
      retire(held.device, held.entries)
      held.replay?.group.release()
      held.costGroup.release()
    },
  }
}

/** The replay's pipeline for the image, made again when the program it is cut for changes. */
function replayFor(held: ComplexityHeld, image: ComplexityImage) {
  const label = `${variantLabel(image.key)}${image.front ? '_FRONT' : ''}${image.textured ? '' : '_PLAIN'}`
  if (held.replay?.label === label) return held.replay
  held.replay?.group.release()
  const program = startedComputeProgram(
    held.device,
    held.failed,
    `Trillion3D light complexity replay ${label}`,
    [
      ...image.layoutEntries,
      computeBufferEntry(B.complexityRequest, 'uniform'),
      computeBufferEntry(B.complexityEntries, 'storage'),
      computeBufferEntry(B.complexity, 'storage'),
    ],
    wgslModule(replayWgsl(image.key, image.front, image.textured)),
    REPLAY_ENTRY,
  )
  return (held.replay = { label, ...program, group: createPassGroup(held.device, program.layout) })
}

/** The weighing replayed for the pixel under the cursor into `request.result`, one group, where asked and compiled. */
function encodeReplay(
  held: ComplexityHeld,
  pass: GPUComputePassEncoder,
  image: ComplexityImage,
  request: ComplexityRequest,
  gate: LandingGate,
) {
  const { result } = request
  if (!result) return
  const made = replayFor(held, image)
  const stage = swappedPipeline(held.device, made.pipeline, gate)
  if (!stage) return
  const { requestBuffer, entries, requestWords } = held
  requestWords[0] = request.cursor[0]
  requestWords[1] = request.cursor[1]
  held.device.queue.writeBuffer(requestBuffer, 0, requestWords)
  const group = made.group.get([...image.groupKeys, requestBuffer, entries, result], () => [
    ...image.groupEntries(),
    { binding: B.complexityRequest, resource: { buffer: requestBuffer } },
    { binding: B.complexityEntries, resource: { buffer: entries } },
    { binding: B.complexity, resource: { buffer: result } },
  ])
  pass.setPipeline(stage)
  pass.setBindGroup(0, group)
  pass.dispatchWorkgroups(1)
  request.encoded('replay')
}

/** The cost of sampling every pixel into `request.cost`, a thread a pixel, where asked and compiled. */
function encodeCost(
  held: ComplexityHeld,
  pass: GPUComputePassEncoder,
  image: ComplexityImage,
  request: ComplexityRequest,
  gate: LandingGate,
) {
  const { cost } = request
  const costPipeline = cost && swappedPipeline(held.device, held.costProgram.pipeline, gate)
  if (!cost || !costPipeline) return
  const c = image.cost
  const group = held.costGroup.get(
    [c.words, c.depth, c.view, c.lights, c.tiles, c.sunRanks, c.params, cost],
    () => [
      { binding: D.words, resource: c.words },
      { binding: D.depth, resource: c.depth },
      { binding: D.view, resource: { buffer: c.view } },
      { binding: D.lights, resource: { buffer: c.lights } },
      { binding: D.tiles, resource: { buffer: c.tiles } },
      { binding: D.sunRanks, resource: { buffer: c.sunRanks } },
      { binding: B.params, resource: { buffer: c.params } },
      { binding: B.complexityCost, resource: cost },
    ],
  )
  pass.setPipeline(costPipeline)
  pass.setBindGroup(0, group)
  pass.dispatchWorkgroups(ceilDiv(c.size[0], SAMPLED_GROUP), ceilDiv(c.size[1], SAMPLED_GROUP))
  request.encoded('cost')
}
