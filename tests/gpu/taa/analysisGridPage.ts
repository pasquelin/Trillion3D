// The engine side of the shading analysis grid's proof (`analysis-grid.gpu.ts`): the real WebGPU
// engine on the temporal proof's scene — a rotated red tile on a blue background — with the
// temporal pass on, its analysis on the render texels (the thin geometry detection on, the step 1)
// or on the grid of 2×2 (off, the step 2): a fixed sequence of images — still, a pan, the tile
// moved — each image's digest; the rejection the history update applies (`taa-rejection`) over a
// slow pan of the still scene; and the passes a held view encodes. Nothing internal is read.
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../../packages/sdk-core/src/world/math/matrix4.ts'
import {
  batisseur,
  cameraFace,
  engine,
  release,
  toApiMatrix,
} from '../../kit/device/sharedSceneProof.ts'
import { HELD_WITHIN, image, untilHeld } from '../../kit/device/sceneImageProof.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'

/** The tile's rotation, a third of a radian: its edges are oblique. */
const TURN = 0.33

/** The background and the red tile. */
function scene() {
  const builder = batisseur()
  builder.place(G.basicSurface({ color: 0x1b3a5c }), 'exact-clusters', 4, [0, 0, -2]).name =
    'background'
  builder.place(G.basicSurface({ color: 0xff2020 }), 'exact-clusters', 0.6, [0, 0, 0], {
    z: TURN,
  }).name = 'tile'
  return builder.fini()
}

/** `camera` slid to `x` without changing its optical axis. */
function slide(camera: ReturnType<typeof cameraFace>, x: number) {
  camera.position.set(x, 0, 3)
  camera.lookAt(x, 0, 0)
  camera.updateMatrixWorld(true)
}

/** The 32-bit FNV-1a digest of `bytes`, in hexadecimal. */
function digest(bytes: ArrayLike<number>) {
  let hash = 0x811c9dc5
  for (let i = 0; i < bytes.length; i++) hash = Math.imul(hash ^ bytes[i], 0x01000193) >>> 0
  return hash.toString(16).padStart(8, '0')
}

/** The labels of the compute and render passes `device` encodes until `restore`. */
function recordPasses(device: GPUDevice) {
  const labels: string[] = []
  const create = device.createCommandEncoder.bind(device)
  device.createCommandEncoder = (descriptor) => {
    const encoder = create(descriptor)
    const compute = encoder.beginComputePass.bind(encoder),
      render = encoder.beginRenderPass.bind(encoder)
    encoder.beginComputePass = (pass) => (labels.push(pass?.label ?? ''), compute(pass))
    encoder.beginRenderPass = (pass) => (labels.push(pass.label ?? ''), render(pass))
    return encoder
  }
  return { labels, restore: () => void (device.createCommandEncoder = create) }
}

/** An engine on the scene with the temporal pass on, the thin geometry detection as `thin` asks. */
function mounted(device: GPUDevice, events: unknown[], thin: boolean) {
  const prepared = scene()
  const { backend, canvas } = engine(prepared, device, (event) => void events.push(event), {
    temporalAntialiasing: true,
    temporalThinGeometry: thin,
  })
  return { backend, canvas, prepared }
}

/** The fixed sequence: 24 still images, a pan of 16, the tile moved and 24 more, each image's
 *  digest; then the view held, and the passes one more image encodes. */
async function sequence(device: GPUDevice, events: unknown[], thin: boolean) {
  const { backend, canvas, prepared } = mounted(device, events, thin)
  const camera = cameraFace()
  const digests: string[] = []
  const shot = async () => void digests.push(digest((await image(backend, camera)).pixels))
  try {
    await backend.prepare()
    for (let i = 0; i < 24; i++) await shot()
    for (let i = 1; i <= 16; i++) {
      slide(camera, 0.02 * i)
      await shot()
    }
    slide(camera, 0)
    backend.setTransform!(
      'tile',
      toApiMatrix(new Matrix4().makeRotationZ(TURN).setPosition(0.5, 0, 0)),
    )
    for (let i = 0; i < 24; i++) await shot()
    const held = await untilHeld(backend, camera, undefined, HELD_WITHIN)
    const { labels, restore } = recordPasses(device)
    const after = await image(backend, camera)
    restore()
    return { digests, held: held.held && !!after.metrics.frameHeld, heldPasses: labels }
  } finally {
    release(backend, canvas, prepared)
  }
}

/** The images of the pan the rejection is read over: the first ones start the history. */
const SETTLED = 8

/** The rejection the history update applies, as the `taa-rejection` view shows it, over a slow pan
 *  of the still scene: the least each pixel shows over the images of the pan past `SETTLED`. */
async function rejectionView(device: GPUDevice, events: unknown[], thin: boolean) {
  const { backend, canvas, prepared } = mounted(device, events, thin)
  const camera = cameraFace()
  try {
    await backend.prepare()
    backend.setDiagnostic('taa-rejection')
    let least: number[] = []
    for (let i = 0; i <= 48; i++) {
      slide(camera, 0.004 * i)
      const { pixels } = await image(backend, camera)
      if (i < SETTLED) continue
      least = least.length ? least.map((v, k) => Math.min(v, pixels[k])) : Array.from(pixels)
    }
    backend.setDiagnostic('beauty')
    return least
  } finally {
    release(backend, canvas, prepared)
  }
}

/** The step 1 twice (the A/A witness) and the step 2 once, each the fixed sequence; then the
 *  rejection view after the pan at each step. */
export function run() {
  return runOnDevice(async (device, events, result: Record<string, unknown>) => {
    result.fine = await sequence(device, events, true)
    result.fineAgain = await sequence(device, events, true)
    result.grid = await sequence(device, events, false)
    result.fineRejection = await rejectionView(device, events, true)
    result.gridRejection = await rejectionView(device, events, false)
  })
}
