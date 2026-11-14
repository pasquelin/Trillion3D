// A view's per-image log (`--view-log <images>`, #1598): from the world's first image, one line an
// image, `[bench] view-image <i> …`, printed by the bench from what it reaches — the world's frame
// metrics and image sequences, the engine's registry of worlds (the resource each mesh is drawn
// from, the seats' epoch), the WebGPU calls it sees (the cut's tables made and let go, the
// composition's passes, the programs asked and landed) — and the image's colours over each
// instanced mesh's pixels (`viewMask.ts`). In the motion view (`taa-motion`) red is how far the
// vector the history follows moves a pixel, full from 16 render pixels an image; green the
// pixel's animated flag; blue the reprojection's edge. Nothing waits on the log: each image is
// read back as it is drawn and summed once it lands, the frames going on meanwhile, so a play on
// the page's clock keeps a browser's order of answers.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { multiplyMatrix4 } from '../../../packages/math/src/matrix/matrix4.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import type { FrameMetrics } from '../../../packages/sdk-core/src/contracts/metrics.ts'
import {
  COMPOSE_ROOTS_PASS,
  COMPOSE_ROWS_PASS,
} from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import { readTexture } from '../../../tests/kit/device/computeReadback.ts'
import type { BenchGpu } from '../machine/device.ts'
import type { BenchBrowser } from '../page/dom.ts'
import { hookAfter, onMade, type Proto } from '../page/hook.ts'
import { cameraMatrices, cameraRecord } from '../truth/depthView.ts'
import type { BenchClock } from './frames.ts'
import { phaseOf } from './phase.ts'
import { ownedColours, ownerGrid, type InstancedShot } from './viewMask.ts'

/** The pixels between two samples of the log's grid, each way. */
const STRIDE = 2
/** The labels of the cut's placement tables (`WORLD_TABLE`, `PREVIOUS_POSES`), of the encoder that
 *  keeps the previous poses (`poseCopies.ts`). */
const WORLDS = 'Trillion3D DAG worlds'
const PREVIOUS = 'Trillion3D DAG previous poses'

/** The WebGPU calls an image made that the log counts, from the image before's end: the cut's
 *  tables made and let go (`worldsMade`, `worldsLeft`), the previous poses' tables made, the
 *  previous poses kept (`keeps`, their copy's encoders), the composition's passes (`roots`,
 *  `rows`), the programs asked and those asked aside that landed. */
const tally = {
  open: false,
  worldsMade: 0,
  worldsLeft: 0,
  previousMade: 0,
  keeps: 0,
  roots: 0,
  rows: 0,
  asked: 0,
  landed: 0,
}
type Counted = Exclude<keyof typeof tally, 'open'>
const count = (key: Counted) => void (tally.open && tally[key]++)
let hooked = false

/** Hooks the WebGPU calls the log counts, once a process; each returns at once while no log is
 *  open. */
function hookTally() {
  if (hooked) return
  hooked = true
  const g = globalThis as unknown as Record<string, { prototype: Proto } | undefined>
  const label = (descriptor: unknown) => (descriptor as { label?: string } | undefined)?.label ?? ''
  const device = g.GPUDevice?.prototype
  hookAfter(device, 'createTexture', (_self, [d]) => {
    if (label(d).startsWith(WORLDS)) count('worldsMade')
    else if (label(d).startsWith(PREVIOUS)) count('previousMade')
  })
  hookAfter(g.GPUTexture?.prototype, 'destroy', (self) => {
    if (label(self).startsWith(WORLDS)) count('worldsLeft')
  })
  hookAfter(device, 'createCommandEncoder', (_self, [d]) => {
    if (label(d) === PREVIOUS) count('keeps')
  })
  hookAfter(g.GPUCommandEncoder?.prototype, 'beginComputePass', (_self, [d]) => {
    if (label(d) === COMPOSE_ROOTS_PASS) count('roots')
    else if (label(d) === COMPOSE_ROWS_PASS) count('rows')
  })
  for (const make of ['createRenderPipeline', 'createComputePipeline'])
    hookAfter(device, make, () => count('asked'))
  for (const make of ['createRenderPipelineAsync', 'createComputePipelineAsync'])
    hookAfter(device, make, (_self, _args, made) => {
      if (!tally.open) return
      count('asked')
      onMade(made, () => count('landed'))
    })
}

/** The counts of the image just drawn, and the next image's from zero. */
function takeTally() {
  const { worldsMade, worldsLeft, previousMade, keeps, roots, rows, asked, landed } = tally
  Object.assign(tally, { worldsMade: 0, worldsLeft: 0, previousMade: 0, keeps: 0, roots: 0 })
  Object.assign(tally, { rows: 0, asked: 0, landed: 0 })
  return [
    `worlds=+${worldsMade}/-${worldsLeft}`,
    `previous=+${previousMade}`,
    `keeps=${keeps}`,
    `compose=${roots}/${rows}`,
    `programs=${asked}/${landed}`,
  ].join(' ')
}

/** An instanced mesh as the log reads it. */
type Instanced = {
  isInstancedMesh?: boolean
  name?: string
  count: number
  instanceMatrix: { array: Float32Array }
  matrixWorld: { elements: ArrayLike<number> }
  geometry: { attributes: { position?: { array: ArrayLike<number>; itemSize?: number } } }
}

/** The box of each geometry, measured once from its positions. */
const boxes = new WeakMap<object, Pick<InstancedShot, 'min' | 'max'>>()
function boxOf(geometry: Instanced['geometry']) {
  const known = boxes.get(geometry)
  if (known) return known
  const { array, itemSize = 3 } = geometry.attributes.position ?? { array: [] }
  const min = [Infinity, Infinity, Infinity] as [number, number, number]
  const max = [-Infinity, -Infinity, -Infinity] as [number, number, number]
  for (let i = 0; i + 2 < array.length; i += itemSize)
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], array[i + a])
      max[a] = Math.max(max[a], array[i + a])
    }
  const box = { min, max }
  boxes.set(geometry, box)
  return box
}

/** The scene's instanced meshes, in the order it walks them. */
function instancedOf(world: World) {
  const found: Instanced[] = []
  const scene = world.scene as unknown as { traverse(visit: (node: Instanced) => void): void }
  scene.traverse((node) => void (node.isInstancedMesh && found.push(node)))
  return found
}

/** `meshes` as the image about to be drawn places them: copies, which the page writes over. */
const shotsOf = (meshes: readonly Instanced[]): InstancedShot[] =>
  meshes.map((mesh) => ({
    world: Float64Array.from(mesh.matrixWorld.elements),
    matrices: mesh.instanceMatrix.array.slice(0, mesh.count * 16),
    count: mesh.count,
    ...boxOf(mesh.geometry),
  }))

/** The engine's registry of worlds, as the page's engine holds it (`session.ts`); none where it
 *  cannot be read. */
async function registryOf(root: string) {
  type Registry = { drawnFromIn(world: object, mesh: never): object | undefined }
  const file = join(root, 'packages', 'sdk-browser', 'src', 'session', 'world', 'session.ts')
  return (import(pathToFileURL(file).href) as Promise<Registry>).catch(() => null)
}

/** What the log reads an image through. */
export type ViewLogRig = {
  world: World
  gpu: BenchGpu
  browser: BenchBrowser
  clock: BenchClock
  /** Whether the canvas is readable: a play that captures nothing gives no colour. */
  captures: boolean
  /** Where each image's samples are written as a PNG, none where not given. */
  stem?: string
}

/** The canvas's image just drawn, its samples read back as they land: RGBA, a grid every `STRIDE`
 *  pixels, with the camera that drew it (world to clip); none where the canvas cannot be read. */
function readImage({ world, gpu, browser, captures }: ViewLogRig) {
  const context = browser.canvases[0]?.getContext('webgpu') as { current: GPUTexture | null }
  const texture = context?.current,
    device = gpu.held.device
  if (!captures || !texture || !device) return null
  const { width, height, format } = texture
  const camera = cameraRecord(world.camera, width / height, 1)
  const { view, projection } = cameraMatrices(camera, width, height)
  const viewProjection = new Float64Array(16)
  multiplyMatrix4(viewProjection, projection, view)
  const rows = gpu.quiet(() => readTexture(device, texture, 4))
  // The samples are kept as soon as the image lands, the whole image let go.
  const sampled = rows.then((bytes) => {
    const columns = ceilDiv(width, STRIDE),
      lines = ceilDiv(height, STRIDE)
    const rgba = new Uint8Array(columns * lines * 4)
    const [r, b] = format.startsWith('bgra') ? [2, 0] : [0, 2]
    for (let y = 0; y < lines; y++)
      for (let x = 0; x < columns; x++) {
        const from = (y * STRIDE * width + x * STRIDE) * 4,
          to = (y * columns + x) * 4
        rgba[to] = bytes[from + r]
        rgba[to + 1] = bytes[from + 1]
        rgba[to + 2] = bytes[from + b]
        rgba[to + 3] = 255
      }
    return { rgba, columns, lines }
  })
  // A read that fails is said on its line, when the log reaches it: never a rejection unheard.
  sampled.catch(() => {})
  return { width, height, viewProjection, sampled }
}

/** The colours of `read` over each of `shots`, then the rest, as the log's words, its samples
 *  written as `png` where named. */
async function colourWords(
  read: NonNullable<ReturnType<typeof readImage>>,
  shots: readonly InstancedShot[],
  png?: string,
) {
  const { rgba, columns, lines } = await read.sampled
  if (png) writeFileSync(png, encodePng(columns, lines, rgba))
  const grid = ownerGrid(shots, read.viewProjection, read.width, read.height, STRIDE)
  return ownedColours(grid, rgba, shots.length)
    .map(({ samples, rgb, full }, k) =>
      [
        `| ${k < shots.length ? `inst${k}` : 'rest'}`,
        `n=${samples}`,
        `rgb=${rgb ? rgb.map((c) => c.toFixed(1)).join('/') : '-'}`,
        `full=${full.toFixed(3)}`,
      ].join(' '),
    )
    .join(' ')
}

/** Opens `rig`'s view log for its next `images` images: one line each, `[bench] view-image`. */
export async function openViewLog(rig: ViewLogRig, root: string, { images }: { images: number }) {
  hookTally()
  const registry = await registryOf(root)
  const { world, clock } = rig
  // Each resource numbered as first met: a weak map has no size to count them by.
  const resources = new WeakMap<object, number>()
  let resourcesMet = 0
  const resourceOf = (mesh: Instanced) => {
    const drawn = registry?.drawnFromIn(world, mesh as never)
    if (!drawn) return '-'
    if (!resources.has(drawn)) resources.set(drawn, ++resourcesMet)
    return `r${resources.get(drawn)}`
  }
  let index = 0,
    meshes: Instanced[] = [],
    shots: InstancedShot[] = [],
    printing = Promise.resolve()
  tally.open = true
  // The poses the image about to be drawn takes, read before it: the page's hooks after it write
  // the next image's.
  const offBefore = world.beforeFrame(() => void (shots = shotsOf((meshes = instancedOf(world)))))
  /** The line of image `i`, its colours to come: what the image drew, read as it is drawn. */
  const line = (i: number, metrics: FrameMetrics) => {
    const drawn = shots
    const placed = (mesh: Instanced, k: number) =>
      `inst${k}:count=${drawn[k]?.count ?? '-'},from=${resourceOf(mesh)}`
    const head = [
      `[bench] view-image ${i} at=${clock.time.toFixed(2)}`,
      ...metricWords(metrics),
      phaseOf(world) ?? '-',
      `seats=${seatEpochOf(world)}`,
      takeTally(),
      ...meshes.map(placed),
      `late=${metrics.programsAskedLate ?? '-'}`,
      `lastLate=${JSON.stringify(metrics.lastProgramAskedLate ?? null)}`,
    ].join(' ')
    const read = readImage(rig)
    const png = rig.stem && read ? `${rig.stem}-view-${String(i).padStart(3, '0')}.png` : undefined
    return async () => {
      const colours = read ? await colourWords(read, drawn, png).catch(String) : '| no image read'
      console.error(`${head} ${colours}`)
    }
  }
  const off = world.onFrame(({ metrics }) => {
    const i = index++
    // The log never breaks the frame it reads: what fails is said on its line.
    let print: () => Promise<void> | void
    try {
      print = line(i, metrics)
    } catch (error) {
      print = () => console.error(`[bench] view-image ${i} not read: ${String(error)}`)
    }
    printing = printing.then(print)
    if (index < images) return
    off()
    offBefore()
    tally.open = false
    void printing.then(() => console.error(`[bench] view-log: ${images} images logged`))
  })
}

/** The frame's metrics the log reads. */
const metricWords = (metrics: FrameMetrics) => [
  `frame=${metrics.frame}`,
  `verdict=${metrics.frameVerdict ?? '-'}`,
  `because=${metrics.drawnBecause ?? '-'}`,
  `heldOn=${metrics.heldOn ?? '-'}`,
]

/** The seats' epoch of `world`'s scene (`contents.seatEpoch`): it moves at each seat, hand-over. */
function seatEpochOf(world: World) {
  const scene = world.scene as unknown as { _link?: { seatEpoch?: () => number } | null }
  return scene._link?.seatEpoch?.() ?? '-'
}
