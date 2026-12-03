import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { readAcrossReopens, type readySessionOf } from '../../session/world/session.ts'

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
 * draws what the world will draw (`readySessionOf`, `world.awaitPages`) — the scene's latest writes
 * reach the session there (`drawableOf`) — and what the frame waits for, a family the view draws
 * with still on its way, has arrived (`familyUse.ts`). A capture is the instant it is asked at: it
 * draws frames of the view alone — the reference capture's hold and samples, a view drawn aside —,
 * never one of the world: no step of its clock, its clips or its physics, none of its frame hooks,
 * so the world's next frame is the one it would have drawn without the capture (#1598). Every
 * capture's one way to its pixels (`capture.buffer`, `capture.model`), its size checked at once
 * (`checkedSize`). It reads through a lease on the world's session (`readAcrossReopens`): a
 * session the world replaces while it draws — a lost device, a page hidden long — is drawn again
 * from the next one; a world disposed refuses it by name (`WORLD_DISPOSED`).
 */
export async function capturedRows(
  world: object,
  width: number,
  height: number,
  read: (session: CaptureSession) => Promise<Uint8Array>,
) {
  checkedSize(width, height)
  const bottomUp = await readAcrossReopens(world, async (session) => {
    await session.frameWaits()
    return read(session)
  })
  return { width, height, data: topRowFirst(bottomUp, width, height) }
}
