// The engine side of the shadow descent's cell proof (`descent-pages.gpu.ts`): a lit wall and, before
// it, a field of small casters and one that moves, under a shadowed sun — some three hundred
// placements, so the placement tree takes cells and groups. The same play runs on two engines, each
// on a device of its own: one as it ships, whose shadow views visit a cell only where a page they
// draw can need what it holds (`traversalWgsl.ts`, `vsmDescentCellDraws`), and one whose classes are
// never made — its shader module's word that says them made is never written, every cell untested,
// the descent of before. After each step both read their pages back by their virtual address: what
// the pool holds under each mapped page of the table, both layers, to the bit, and the image.
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { createSceneLightStore } from '../../../packages/sdk-core/src/scene/light/store.ts'
import { Matrix4 } from '../../../packages/sdk-core/src/world/math/matrix4.ts'
import type { Engine } from '../../../packages/sdk-browser/src/session/engine/types.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import {
  VSM_PAGE_TEXELS,
  VSM_POOL_SLICES,
} from '../../../packages/sdk-browser/src/lighting/shadows/vsm/constants.ts'
import { createHash } from 'node:crypto'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'
import { HELD_WITHIN, image, untilHeld } from '../../kit/device/sceneImageProof.ts'
import { runtimeKeepingEngine } from '../../kit/device/pagesRuntime.ts'
import * as K from '../../kit/device/sharedSceneProof.ts'

/** The statement of the descent's classes kernel that says this frame made them: the engine without
 *  it judges every cell untested. */
export const CLASSES_MADE = 'atomicStore(&work[classBase()],1u);'

const VIEWPORT: [number, number] = [256, 256]
/** The casters' grid: `SIDE` × `SIDE` squares of half-side `HALF`, `GAP` apart, `LIFT` before the wall. */
const SIDE = 17,
  HALF = 0.06,
  GAP = 0.36,
  LIFT = 0.3
/** The mover's frames, and its step a frame along x. */
const MOVES = 8,
  STEP = 0.07

/** The words of a pool page, and the bits of a table entry (`pageTableWgsl.ts`). */
const PAGE_WORDS = VSM_PAGE_TEXELS * VSM_PAGE_TEXELS,
  ENTRY_MAPPED = 1 << 31,
  ENTRY_COARSER = 0x3f << 20

/** The scene: the wall, the casters, the mover (named). */
function scene() {
  const builder = K.batisseur()
  builder.place(G.standardSurface({ color: 0xbbbbbb, roughness: 0.8 }), 'exact-clusters', 4)
  const paint = () => G.standardSurface({ color: 0x8090a0, roughness: 0.7 })
  for (let i = 0; i < SIDE; i++)
    for (let j = 0; j < SIDE; j++)
      builder.place(paint(), 'exact-clusters', HALF, [
        (i - (SIDE - 1) / 2) * GAP,
        (j - (SIDE - 1) / 2) * GAP,
        LIFT,
      ])
  builder.place(paint(), 'exact-clusters', 0.2, [-0.3, 0.1, 0.6]).name = 'mover'
  return builder.fini()
}

/** The digest of what `runtime`'s pool holds under each page its table maps, by the page's place in
 *  the table, both layers; none before the shadows run. */
async function pagesDigest(device: GPUDevice, runtime: WebgpuPagesRuntime | undefined) {
  const res = runtime?.lights.vsm?.res
  if (!res) return 'none'
  const read = async (buffer: GPUBuffer) => {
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
  const table = await read(res.current.pageTable)
  const slices = []
  for (let s = 0; s < VSM_POOL_SLICES; s++) slices.push(await read(res.pagePool[s]!))
  const hash = createHash('sha256')
  let mapped = 0
  for (let at = 0; at < table.length; at++) {
    const entry = table[at]!
    if ((entry & ENTRY_MAPPED) === 0 || (entry & ENTRY_COARSER) !== 0) continue
    mapped++
    // The pool lays a slice page by page (`vsmPoolTexelIndexWgsl`): page (x, y) is the run of words
    // `(y << poolRowShift) | x` pages in.
    const page = (((entry >>> 10) & 0x3ff) << res.layout.poolRowShift) | (entry & 0x3ff)
    hash.update(Uint32Array.of(at))
    for (const slice of slices)
      hash.update(slice.subarray(page * PAGE_WORDS, (page + 1) * PAGE_WORDS))
  }
  return `${mapped}:${hash.digest('hex').slice(0, 16)}`
}

/** What a step left: its pages' digest and its image's. */
type Step = { pages: string; image: string }

/** One play on `device`: the view held, a slide that asks pages beside the cached ones, the mover's
 *  frames, the view held again. `classes` false: the engine whose classes are never made. */
async function play(device: GPUDevice, events: unknown[], classes: boolean) {
  let patched = 0
  if (!classes) {
    const create = device.createShaderModule.bind(device)
    device.createShaderModule = (descriptor) => {
      if (!descriptor.code.includes(CLASSES_MADE)) return create(descriptor)
      patched++
      return create({ ...descriptor, code: descriptor.code.replace(CLASSES_MADE, '') })
    }
  }
  const prepared = scene()
  const sceneLights = createSceneLightStore()
  sceneLights.add({
    ...{ id: 'sun', kind: 'directional', direction: [-0.35, 0.25, -1], color: [1, 1, 1] },
    ...{ intensity: 3, angularRadius: 0.01, castsShadow: true },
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
      shadowMaxPhysicalPages: 512,
    } as Parameters<typeof K.engine>[3],
    factory,
  )
  const camera = K.cameraFace()
  const steps: Record<string, Step> = {}
  const keep = async (name: string, pixels: ArrayLike<number>) => {
    steps[name] = {
      pages: await pagesDigest(device, runtime()),
      image: createHash('sha256').update(Uint8Array.from(pixels)).digest('hex').slice(0, 16),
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
    await held('stopped, held')
    return { steps, patched }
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

export type DescentPagesProof = {
  /** The engine as it ships, and the one whose classes are never made. */
  cells: { steps: Record<string, Step>; patched: number }
  untested: { steps: Record<string, Step>; patched: number }
}

/** Both plays, each on a device of its own: a compiled kernel is the device's. */
export const run = () =>
  runOnDevice<DescentPagesProof>(async (device, events, result) => {
    result.cells = await play(device, events, true)
    const other = await openGpuDevice()
    if (!other) throw new Error('no second device')
    try {
      result.untested = await play(other.device, events, false)
    } finally {
      await other.fermer()
    }
  })
