// What the reflection proofs read of a world on Dawn: the frames drawn until it holds, and the reflection target the engine
// wrote, read back at the grid of `gridPixels` (the run-time proxy's family, `runtimeFamilyPage.ts`; a deformed post or tiles, a bank's
// track, `deformedReflectionPage.ts`, `bankTrackPage.ts`).
import { proofCanvas } from '../../kit/device/renderHarness.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import { lastFrameOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { readTexture } from '../../kit/device/computeReadback.ts'
import { latestMade, listenToWorldDevices } from '../../kit/device/worldErrors.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { preExposureOf } from '../../../packages/sdk-browser/src/post/exposure/pre.ts'
import { texelBytesOf } from '../../../packages/sdk-browser/src/gpu/core/textureBytes.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { openedDevice } from '../world/proofWorld.ts'
import { gridPixels } from './runtimeFamilyCases.ts'
import { rgbAt } from './rigFrame.ts'

type World = ReturnType<typeof createWorld>

/** The frames a world was drawn for, and whether it held (three in a row) before the limit. */
export type Hold = [frames: number, held: boolean, because?: string | null]

/** Frames drawn until the world holds three in a row, at most `limit`, and whether it did, none while a pipeline compiles
 *  (`compiledFrame`): each asked by the page (`world.render`) and read on the frame the session last made (`lastFrameOf`), held
 *  or drawn — a held frame asks its loop for none, and the hooks of `onFrame` run on drawn frames alone. */
export async function holdWorld(world: World, device: GPUDevice, limit = 400): Promise<Hold> {
  let held = 0,
    frames = 0
  for (; frames < limit && held < 3; frames++) {
    await compiledFrame(device)
    world.render()
    held = lastFrameOf(world)?.frameHeld ? held + 1 : 0
  }
  return held >= 3 ? [frames, true] : [frames, false, lastFrameOf(world)?.drawnBecause]
}

/** What a reflection proof reads of a world. */
export type ReflectionReading = {
  /** The reflection target's size, the grid's. */
  width: number
  height: number
  /** The size the last image was drawn at (`FrameMetrics.renderWidth`, `renderHeight`), the target's under a render scale of 1. */
  drawn: [width: number, height: number]
  /** The reflection target's RGB at each grid pixel, row by row, `GRID` pixels apart from the middle of a cell. */
  samples: number[]
  /** Each hold's frames and whether the world held before the limit. */
  holds: Hold[]
  worldErrors: string[]
}

/** The reflection of the world `make` opens on a canvas of its own named `name`, read back once `play` held it — by the hold it
 *  is given, as many times as it asks. */
export async function readReflection<T extends { world: World }>(
  name: string,
  make: (canvas: HTMLCanvasElement) => T,
  limit: number,
  play: (made: T, hold: () => Promise<Hold>) => Promise<Hold[]> = async (_made, hold) => [
    await hold(),
  ],
): Promise<ReflectionReading> {
  const { errors: worldErrors, textures } = await listenToWorldDevices()
  const canvas = proofCanvas(name) as HTMLCanvasElement & { readable: boolean }
  canvas.readable = true
  const kept = keepWorldRuntime()
  const made = make(canvas)
  const { world } = made
  // Disposed whatever the case met: a world left drawing keeps its loop, and the proof's process, alive.
  try {
    await world.ready
    // Its session opened first: a cold compile on a busy machine eats the frames a hold counts. The device is the session's own:
    // the canvas names one only once an image was shown.
    const device = await openedDevice(world, name)
    const holds = await play(made, () => holdWorld(world, device, limit))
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
    return {
      width,
      height,
      drawn: [last?.renderWidth ?? 0, last?.renderHeight ?? 0],
      samples,
      holds,
      worldErrors,
    }
  } finally {
    world.dispose()
    kept.release()
    canvas.remove()
  }
}
