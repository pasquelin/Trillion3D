// Page of the proof of a water that leaves and comes back (`water-return.gpu.ts`): an unlit floor with a bar under still water,
// its canvas read as it is drawn, held; then `thinWater` off for longer than the water is kept, no image asked meanwhile; then on
// again, the first image drawn read before any other. With it, what the device's books hold of the water at each step.
import { lastFrameOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { gpuDeviceLedgerOf } from '../../../packages/sdk-browser/src/gpu/core/deviceLedger.ts'
import { HOLD_IDLE_MS } from '../../../packages/sdk-browser/src/frame/holdIdle.fixture.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { canvasImage } from '../../kit/device/patternImage.ts'
import { flatWorld, frame, type World } from '../world/appendProof.ts'
import { flat, waterMaterial } from './waterTargetSizePage.ts'

const SIZE = [320, 240] as const
const LOOK = { eye: [0, 8, 0], at: [0, 0, 0] }

/** The bytes the books of the session's own device (its handle: the shared device's count no session's) hold under the water's
 *  labels: its targets, its caustics, its ripples and the masks of its shadows, all but the session's exclusion table. */
function waterHeld(device: GPUDevice) {
  const labels = gpuDeviceLedgerOf(device)!.snapshot().byLabel
  return Object.entries(labels)
    .filter(([label]) => /water/i.test(label) && !label.includes('exclusion'))
    .reduce((sum, [, bytes]) => sum + bytes, 0)
}

/** The canvas as it stands, RGBA. */
const seen = async (world: World) => [...(await canvasImage(world))]

export async function run() {
  const watch = watchDevices(() => false),
    runtime = keepWorldRuntime()
  const { world, canvas, ready } = flatWorld('#000000', { renderScale: 1 }, SIZE)
  ;(canvas as unknown as { readable: boolean }).readable = true
  const step = async () => ({ pixels: await seen(world), bytes: waterHeld(runtime()!.gpu.device!) })
  try {
    await ready
    world.thinWater = { thinWaterReflection: 'disabled' }
    world.scene.add(
      light.directional({ intensity: 2, position: [6, 6, 0] }),
      flat(80, 80, [0, 0, 0], material.meshBasic({ color: [0.6, 0.5, 0.4] })),
      flat(0.5, 80, [2, 0.01, 0], material.meshBasic({ color: [0.05, 0.05, 0.05] })),
      flat(40, 40, [0, 2, 0], waterMaterial([0.002, 0.001, 0.0005], 1.33)),
    )
    world.camera.up.set(0, 0, -1)
    await frame(world, LOOK)
    const wet = await step()
    world.thinWater = { thinWaterReflection: 'disabled', thinWater: false }
    await frame(world, LOOK)
    await new Promise((done) => setTimeout(done, 2 * HOLD_IDLE_MS))
    const dry = await step()
    world.thinWater = { thinWaterReflection: 'disabled', thinWater: true }
    const before = lastFrameOf(world)?.frame
    world.render()
    const back = { ...(await step()), images: Number(lastFrameOf(world)?.frame) - Number(before) }
    return { wet, dry, back, errors: watch.take().errors }
  } finally {
    world.dispose()
    canvas.remove()
    runtime.release()
  }
}
