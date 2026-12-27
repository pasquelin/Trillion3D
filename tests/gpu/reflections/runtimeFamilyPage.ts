// The page of the run-time proxy's family proof: the world of one case (`runtimeFamilyWorld.ts`) drawn until
// it is held — a moving case moved and held again —, the reflection target the engine wrote read back at a
// grid of its pixels, and the frames timed.
import { proofCanvas } from '../../kit/device/renderHarness.ts'
import { animationFrame, compiledFrame } from '../../kit/device/frame.ts'
import { lastFrameOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { readTexture } from '../../kit/device/computeReadback.ts'
import { latestMade, listenToWorldDevices } from '../../kit/device/worldErrors.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { preExposureOf } from '../../../packages/sdk-browser/src/post/exposure/pre.ts'
import { familyCase, gridPixels } from './runtimeFamilyCases.ts'
import { texelBytesOf } from '../../../packages/sdk-browser/src/gpu/core/textureBytes.ts'
import { familyWorld } from './runtimeFamilyWorld.ts'
import { openedDevice } from '../world/proofWorld.ts'
import { rgbAt } from './rigFrame.ts'

type FamilyReading = {
  /** The reflection target's size, the grid's. */
  width: number
  height: number
  /** The size the last image was drawn at (`FrameMetrics.renderWidth`, `renderHeight`), the target's under a render scale of 1. */
  drawn: [width: number, height: number]
  /** The reflection target's RGB at each grid pixel, row by row, `GRID` pixels apart from the middle of a cell. */
  samples: number[]
  frames: number
  /** Each hold's frames and whether the world held (three in a row) before the limit: a moving case holds twice, before and after its move. */
  holds: [frames: number, held: boolean][]
  worldErrors: string[]
}

type Canvas = HTMLCanvasElement & { readable: boolean }

/** Frames drawn until the world holds three in a row, at most `limit`, and whether it did, none while a pipeline compiles (`compiledFrame`): each asked by the page
 *  (`world.render`) and read on the frame the session last made (`lastFrameOf`), held or drawn — a
 *  held frame asks its loop for none, and the hooks of `onFrame` run on drawn frames alone. */
async function hold(
  world: ReturnType<typeof familyWorld>['world'],
  device: GPUDevice,
  limit = 400,
): Promise<[frames: number, held: boolean]> {
  let held = 0,
    frames = 0
  for (; frames < limit && held < 3; frames++) {
    await compiledFrame(device)
    world.render()
    held = lastFrameOf(world)?.frameHeld ? held + 1 : 0
  }
  return [frames, held >= 3]
}

async function draw(index: number, limit: number) {
  const c = familyCase(index)
  const { errors: worldErrors, textures } = await listenToWorldDevices()
  const canvas = proofCanvas(`runtime-family-${index}`) as unknown as Canvas
  canvas.readable = true
  const kept = keepWorldRuntime()
  const { world, moved } = familyWorld(canvas, c)
  // Disposed whatever the case met: a world left drawing keeps its loop, and the proof's process, alive.
  try {
    await world.ready
    // Its session opened first: a cold compile on a busy machine eats the frames a hold counts. The device is the session's own:
    // the canvas names one only once an image was shown.
    const device = await openedDevice(world, `case ${index}`)
    const holds = [await hold(world, device, limit)]
    if (c.shapes.some((s) => s.move.some((v) => v !== 0))) {
      moved()
      await animationFrame()
      await animationFrame()
      holds.push(await hold(world, device, limit))
    }
    const frames = holds.reduce((sum, [n]) => sum + n, 0)
    const target = latestMade(textures, (label) =>
      /^Trillion3D reflection( @t3d:\d+)?$/.test(label),
    )
    if (!target) throw new Error(`no reflection target among ${[...textures.keys()].join(' | ')}`)
    const { width, height } = target
    const raw = await readTexture(device, target, texelBytesOf(target.format))
    const half = new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2)
    // The target holds the light under the image's pre-exposure, the measured exposure's: taken out here, it is the scene's.
    const { now } = preExposureOf(kept()!)
    const samples = gridPixels(width, height).flatMap(([i, j]) =>
      rgbAt(half, j * width + i).map((light) => light / now),
    )
    const last = lastFrameOf(world)
    const drawn: [number, number] = [last?.renderWidth ?? 0, last?.renderHeight ?? 0]
    return { width, height, drawn, samples, frames, holds, worldErrors }
  } finally {
    world.dispose()
    kept.release()
    canvas.remove()
  }
}

export const run = ({ index, limit }: { index: number; limit: number }) =>
  runOnDevice<FamilyReading>(async (_device, _events, result) => {
    Object.assign(result, await draw(index, limit))
  })
