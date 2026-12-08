// The engine side of the shadow descent's cell proof (`descent-pages.gpu.ts`): a lit wall and, before
// it, a field of small casters, one that moves and one at a lamp, under two shadowed suns of two
// light groups and a shadowed point lamp — some four thousand four hundred placements, so the
// placement tree takes several cells above its groups. The same play runs on two engines, each on a
// device of its own: one as it ships, whose shadow views visit a cell only where a page they draw can
// need what it holds (`traversalWgsl.ts`, `pagedShadowDescentCellDraws`), and one under the diagnostic GPU
// variant `descent-cells-untested`, whose class kernels are never dispatched — every cell untested, the
// descent of before. Neither opens a world: the proof draws each frame itself. Both draw at one
// fixed exposure, on one phase of the noise: the automatic exposure adapts by the world's time
// between two images, the wall clock where the engine has no world (`takeGraphClocks`), so each
// engine's image would show where its adaptation stood when it held, and a noise follows the
// image's number, which the hold of each may reach apart. (The prefiltered distant shadow redraws
// its suns' maps every frame and its history never holds, so no held image compares two engines:
// its levels' cell test is proved on its shipped text, `descentCellPages.test.ts`.) After
// each step both read their pages back by their virtual address: what the pool holds under each
// mapped page of the table, both layers, to the bit, the image, and the cells their shadow views
// rejected (the descent's rejection count, its placements' and nodes' left out on both engines).
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { createSceneLightStore } from '../../../packages/sdk-core/src/scene/light/store.ts'
import { Matrix4 } from '../../../packages/sdk-core/src/world/math/matrix4.ts'
import type { Engine } from '../../../packages/sdk-browser/src/session/engine/types.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import {
  PAGED_SHADOW_PAGE_TEXELS,
  PAGED_SHADOW_POOL_SLICES,
} from '../../../packages/sdk-browser/src/lighting/shadows/pagedShadow/constants.ts'
import { OUT_FRUSTUM_REJECTED } from '../../../packages/sdk-browser/src/geometry/dag/layout.ts'
import { createHash } from 'node:crypto'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'
import { HELD_WITHIN, image, untilHeld } from '../../kit/device/sceneImageProof.ts'
import { runtimeKeepingEngine } from '../../kit/device/pagesRuntime.ts'
import * as K from '../../kit/device/sharedSceneProof.ts'
import { untag } from '../../kit/fakeDevice/fakeWebgpuDevice.ts'

/** The descent's count of what it rejects, and its test of a cell (`placementTreeWgsl.ts`): both
 *  engines count the cells alone (`countCells`); the wide boxes' proof counts its own
 *  (`descentWidePage.ts`). */
export const COUNTED = 'atomicAdd(&out.frustumRejected,1u);'
const CELL_TEST = 'if(pagedShadowDescentCellOutside(t,lo,hi)){'
/** The descent's text made to count the cells alone. */
const countCells = (code: string) =>
  code.replaceAll(COUNTED, '').replace(CELL_TEST, CELL_TEST + COUNTED)

const VIEWPORT: [number, number] = [256, 256]
/** The casters' grid: `SIDE` × `SIDE` squares of half-side `HALF`, `GAP` apart, `LIFT` before the
 *  wall — more than a cell's groups' placements (`TREE_SPAN`²). */
const SIDE = 66,
  HALF = 0.03,
  GAP = 0.094,
  LIFT = 0.3
/** The mover's frames, its step a frame along x, and the frames read once it stops (its cache state
 *  turns among them). */
const MOVES = 4,
  STEP = 0.14,
  STILL = 3
/** The point lamp, and the caster at it (its box across the lamp's near plane). */
const LAMP: [number, number, number] = [0.6, -0.4, 1.1]
/** The light groups: the first alone (the default), the second alone, both. */
const FIRST = { channel0: true, channel1: false, channel2: false },
  SECOND = { channel0: false, channel1: true, channel2: false },
  BOTH = { channel0: true, channel1: true, channel2: false }

/** The words of a pool page, and the bits of a table entry (`pageTableWgsl.ts`). */
const PAGE_WORDS = PAGED_SHADOW_PAGE_TEXELS * PAGED_SHADOW_PAGE_TEXELS,
  ENTRY_MAPPED = 1 << 31,
  ENTRY_COARSER = 0x3f << 20

/** The scene: the wall (both channels), the casters — a third in each channel, a third in both —,
 *  the mover (named) and the caster at the lamp. */
function scene() {
  const builder = K.batisseur()
  const wall = builder.place(
    G.standardSurface({ color: 0xbbbbbb, roughness: 0.8 }),
    'exact-clusters',
    4,
  )
  wall.lightGroups = BOTH
  const paint = G.standardSurface({ color: 0x8090a0, roughness: 0.7 })
  const channels = [FIRST, SECOND, BOTH]
  for (let i = 0; i < SIDE; i++)
    for (let j = 0; j < SIDE; j++)
      builder.place(paint, 'exact-clusters', HALF, [
        (i - (SIDE - 1) / 2) * GAP,
        (j - (SIDE - 1) / 2) * GAP,
        LIFT,
      ]).lightGroups = channels[(i + j) % 3]!
  builder.place(paint, 'exact-clusters', 0.2, [-0.3, 0.1, 0.6]).name = 'mover'
  builder.place(paint, 'exact-clusters', 0.1, [LAMP[0] + 0.05, LAMP[1], LAMP[2]])
  return builder.fini()
}

/** The words of `buffer`, copied back. */
async function readWords(device: GPUDevice, buffer: GPUBuffer) {
  const staging = device.createBuffer({
    size: buffer.size,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  })
  const encoder = device.createCommandEncoder()
  encoder.copyBufferToBuffer(buffer, 0, staging, 0, buffer.size)
  device.queue.submit([encoder.finish()])
  await staging.mapAsync(GPUMapMode.READ)
  const words = new Uint32Array(staging.getMappedRange().slice(0))
  staging.destroy()
  return words
}

/** The digest of what `runtime`'s pool holds under each page its table maps, by the page's place in
 *  the table, both layers; none before the shadows run. */
async function pagesDigest(device: GPUDevice, runtime: WebgpuPagesRuntime | undefined) {
  const res = runtime?.lights.pagedShadow?.res
  if (!res) return 'none'
  const read = (buffer: GPUBuffer) => readWords(device, buffer)
  const table = await read(res.current.pageTable)
  const slices = []
  for (let s = 0; s < PAGED_SHADOW_POOL_SLICES; s++) slices.push(await read(res.pagePool[s]!))
  const hash = createHash('sha256')
  let mapped = 0
  for (let at = 0; at < table.length; at++) {
    const entry = table[at]!
    if ((entry & ENTRY_MAPPED) === 0 || (entry & ENTRY_COARSER) !== 0) continue
    mapped++
    // The pool lays a slice page by page (`pagedShadowPoolTexelIndexWgsl`): page (x, y) is the run of words
    // `(y << poolRowShift) | x` pages in.
    const page = (((entry >>> 10) & 0x3ff) << res.layout.poolRowShift) | (entry & 0x3ff)
    hash.update(Uint32Array.of(at))
    for (const slice of slices)
      hash.update(slice.subarray(page * PAGE_WORDS, (page + 1) * PAGE_WORDS))
  }
  return `${mapped}:${hash.digest('hex').slice(0, 16)}`
}

/** What a step left: its pages' digest, its image's, and the cells its shadow views rejected. */
type Step = { pages: string; image: string; cells: number }

/** A device's engine: the descent modules it patched, its descent's latest readout
 *  (`pagedShadow.descent.out`), and the diagnostic GPU variant it opens under, none as it ships. */
type DescentEngine = {
  patched: number
  out?: GPUBuffer
  variant?: 'descent-cells-untested'
}

/** `device` made an engine's, under `variant`: its descent's modules rewritten by `rewrite`, which
 *  counts the cells alone (`COUNTED`) unless a proof counts its own; its descent's readout kept as
 *  it is made, known by its label without the session's tag (`sessionHandle.ts` joins it to every
 *  label the engine writes). */
function patchDevice(
  device: GPUDevice,
  variant?: DescentEngine['variant'],
  rewrite = countCells,
): DescentEngine {
  const engine: DescentEngine = { patched: 0, variant }
  const create = device.createShaderModule.bind(device)
  device.createShaderModule = (descriptor) => {
    if (!descriptor.code.includes(CELL_TEST)) return create(descriptor)
    engine.patched++
    return create({ ...descriptor, code: rewrite(descriptor.code) })
  }
  const buffer = device.createBuffer.bind(device)
  device.createBuffer = (descriptor) => {
    const made = buffer(descriptor)
    if (untag(descriptor.label) === 'pagedShadow.descent.out') engine.out = made
    return made
  }
  return engine
}

/** One play on `device` (`engine`): the view held, a slide that asks pages beside the cached ones,
 *  the mover's frames and those after it stops, the view held again. */
async function play(device: GPUDevice, events: unknown[], engine: DescentEngine) {
  engine.out = undefined
  const prepared = scene()
  const sceneLights = createSceneLightStore()
  sceneLights.add({
    ...{ id: 'sun', kind: 'directional', direction: [-0.35, 0.25, -1], color: [1, 1, 1] },
    ...{ intensity: 3, angularRadius: 0.01, castsShadow: true },
  })
  sceneLights.add({
    ...{ id: 'sun2', kind: 'directional', direction: [0.3, -0.2, -1], color: [0.6, 0.7, 1] },
    ...{ intensity: 1.5, angularRadius: 0.01, castsShadow: true, lightGroups: SECOND },
  })
  sceneLights.add({
    ...{ id: 'lamp', kind: 'point', position: LAMP, color: [1, 0.9, 0.8] },
    ...{ intensity: 6, range: 3, castsShadow: true },
  })
  const { factory, runtime } = runtimeKeepingEngine()
  const { backend, canvas } = K.engine(
    prepared,
    device,
    (e) => void events.push(e),
    {
      sceneLights,
      pixelError: 1,
      maxResidentPages: 100000,
      viewport: [...VIEWPORT],
      shadowMaxPoolPages: 1024,
      diagnosticGpuVariant: engine.variant,
      // One exposure and one phase of the noise on both engines, whenever each holds.
      exposureMethod: 'manual',
      exposureApplyPhysicalCamera: false,
      freezeTemporalSequences: true,
    } as Parameters<typeof K.engine>[3],
    factory,
  )
  const camera = K.cameraFace()
  const steps: Record<string, Step> = {}
  const keep = async (name: string, pixels: ArrayLike<number>) => {
    steps[name] = {
      pages: await pagesDigest(device, runtime()),
      image: createHash('sha256').update(Uint8Array.from(pixels)).digest('hex').slice(0, 16),
      cells: engine.out ? (await readWords(device, engine.out))[OUT_FRUSTUM_REJECTED]! : -1,
    }
  }
  const held = async (name: string) => {
    const frame = await untilHeld(backend, camera, undefined, HELD_WITHIN)
    if (!frame.held) throw new Error(`${name}: the view never held`)
    await keep(name, frame.settled)
  }
  const frame = async (name: string) => keep(name, (await image(backend, camera)).pixels)
  try {
    await backend.prepare()
    await held('opened')
    // A slide: the pages it asks lie beside those the first view drew, which stay cached.
    camera.position.set(0.9, 0, 3)
    camera.lookAt(0.9, 0, 0)
    camera.updateMatrixWorld(true)
    await frame('slid')
    await held('slid, held')
    await moveFrames(backend, frame)
    for (let k = 1; k <= STILL; k++) await frame(`still ${k}`)
    await held('stopped, held')
    return { steps, patched: engine.patched, variant: engine.variant }
  } finally {
    await K.release(backend, canvas, prepared)
  }
}

/** The mover's frames: moved along x a step a frame, each frame read. */
async function moveFrames(backend: Engine, frame: (name: string) => Promise<void>) {
  if (!backend.setTransform) throw new Error('the backend has no setTransform')
  for (let k = 1; k <= MOVES; k++) {
    backend.setTransform(
      'mover',
      K.toApiMatrix(new Matrix4().makeTranslation(-0.3 + k * STEP, 0.1, 0.6)),
    )
    await frame(`moved ${k}`)
  }
}

/** A play's steps, its descent modules patched to count cells, and the variant its engine opened under. */
export type DescentPlay = {
  steps: Record<string, Step>
  patched: number
  variant: DescentEngine['variant']
}
export type DescentPagesProof = {
  /** The engine as it ships, and the one whose class kernels are never dispatched. */
  cells: DescentPlay
  untested: DescentPlay
}

/** The patch of a device (`patchDevice`'s arguments past the device): its variant, its rewrite. */
type Patch = [variant?: DescentEngine['variant'], rewrite?: (code: string) => string]

/** The play on two engines, each on a device of its own (a compiled kernel is the device's), the
 *  first on `device` patched by `first`, the second patched by `second`. */
export async function playBoth(device: GPUDevice, events: unknown[], first: Patch, second: Patch) {
  const shipped = patchDevice(device, ...first)
  const other = await openGpuDevice()
  if (!other) throw new Error('no second device')
  try {
    const before = patchDevice(other.device, ...second)
    return [await play(device, events, shipped), await play(other.device, events, before)] as const
  } finally {
    await other.fermer()
  }
}

/** Both engines, the second's class kernels never dispatched. */
export const run = () =>
  runOnDevice<DescentPagesProof>(async (device, events, result) => {
    ;[result.cells, result.untested] = await playBoth(
      device,
      events,
      [],
      ['descent-cells-untested'],
    )
  })
