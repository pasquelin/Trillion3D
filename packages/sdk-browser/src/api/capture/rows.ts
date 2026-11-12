import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { readySessionOf } from '../../session/world/session.ts'

/** The pixels of `bottomUp`, a capture's read back bottom row first, top row first. */
function topRowFirst(bottomUp: Uint8Array, width: number, height: number) {
  const data = new Uint8Array(width * height * 4)
  for (let row = 0; row < height; row++)
    data.set(
      bottomUp.subarray((height - 1 - row) * width * 4, (height - row) * width * 4),
      row * width * 4,
    )
  return data
}

/** The session a capture reads from (`readySessionOf`). */
type CaptureSession = Awaited<ReturnType<typeof readySessionOf>>

/** `width × height` checked at a capture's door: whole numbers of pixels, 1 or more, else refused by
 *  name (`INVALID_CAPTURE`) before anything is waited for or drawn. A side past what the device
 *  makes, or an image whose read-back buffer is larger than one it makes, is refused by the same
 *  name once the session is ready, by the engine that knows the device
 *  (`../../frame/io/colorCapture.ts`, `checkedDeviceSize`). */
function checkedSize(width: number, height: number) {
  for (const [name, pixels] of [
    ['width', width],
    ['height', height],
  ] as const)
    if (!Number.isInteger(pixels) || pixels < 1)
      throw new EngineError(
        'INVALID_CAPTURE',
        `A capture's ${name} is a whole number of pixels, 1 or more`,
        { [name]: pixels },
      )
}

/**
 * The image `read` takes of `world`'s session at `width × height`, top row first, once the session
 * draws what the world will draw (`readySessionOf`, `world.awaitPages`): what the frame waits for — a
 * family the view draws with, still on its way — arrives first (`familyUse.ts`), then the scene's
 * latest writes reach the session with a frame of the view, as the world draws it. Every capture's
 * one way to its pixels (`capture.buffer`, `capture.model`), its size checked at once
 * (`checkedSize`).
 */
export async function capturedRows(
  world: object,
  width: number,
  height: number,
  read: (session: CaptureSession) => Promise<Uint8Array>,
) {
  checkedSize(width, height)
  const session = await readySessionOf(world)
  await session.frameWaits()
  ;(world as { render?: () => void }).render?.()
  return { width, height, data: topRowFirst(await read(session), width, height) }
}
