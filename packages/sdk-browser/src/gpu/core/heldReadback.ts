import { holdIdle } from '../../frame/scheduling.ts'
import { ReadbackRefused, createReadbackRing, type ReadbackRing } from './readbackRing.ts'

/** Captures one device reads back at once: past them, a capture waits for one to land. */
const CAPTURES_IN_FLIGHT = 4

/** One capture as its ring buffer carries it: the chained read the ring hands back, and what
 *  reads the mapped range. */
type Capture = { run?: () => Promise<void>; read: (mapped: ArrayBuffer) => void }

/** A device's capture ring, and the timer that destroys it once no capture came. */
type Held = { ring: ReadbackRing<Capture>; active: number; idle: ReturnType<typeof holdIdle> }
const held = new WeakMap<GPUDevice, Held>()

/** The device's ring of the engine's one staging pool (`createReadbackRing`), chained: a capture
 *  awaits its own mapping. Made at the first capture, destroyed `HOLD_IDLE_MS` after the last. */
function captureRing(device: GPUDevice) {
  let hold = held.get(device)
  if (!hold) {
    const ring = createReadbackRing<Capture>(
      device,
      {
        label: 'Trillion3D explicit capture',
        bytes: 4,
        count: CAPTURES_IN_FLIGHT,
        chain: (run, capture) => void (capture.run = run),
      },
      (mapped, _staging, capture) => capture.read(mapped),
    )
    held.set(device, (hold = { ring, active: 0, idle: holdIdle() }))
  }
  hold.idle.stop()
  hold.active++
  return hold
}

/** The capture ring of `device` destroyed now, its idle timer stopped: a session's device that
 *  closes, which the timer would hold `HOLD_IDLE_MS` more, with every cache keyed by it. A capture
 *  still in flight on it lands nothing. */
export function dropCaptureRing(device: GPUDevice) {
  const hold = held.get(device)
  if (!hold) return
  hold.idle.stop()
  hold.ring.destroy()
  held.delete(device)
}

/** A capture done: `hold` destroyed once no capture came for `HOLD_IDLE_MS` after the last one
 *  in flight — a scene at rest holds no byte. A hold no longer the device's — dropped with its
 *  session (`dropCaptureRing`) — is let be: no timer of it holds the device again, and none takes
 *  another hold's place. */
function rest(device: GPUDevice, hold: Held) {
  if (--hold.active > 0 || held.get(device) !== hold) return
  hold.idle.restart(() => dropCaptureRing(device))
}

/**
 * THE explicit capture, never a frame's: `bytes` taken from the device's capture ring, `encode`
 * copying into it, submitted, mapped, `read` from its mapped range (`bytes` long at least), given
 * back. `signal` is checked once mapped. The proof tools, an explicit capture and the hardware
 * benchmark the page asks (`../../modules/benchmark/gpu/gpuBenchmark.ts`) read through it. Its
 * ring let go while it mapped (`dropCaptureRing`, a session that closes), nothing was read: it
 * rejects with `ReadbackRefused`, `READBACK_CUT_SHORT`, never resolves with nothing.
 */
export async function captureRead<T>(
  device: GPUDevice,
  bytes: number,
  label: string,
  encode: (encoder: GPUCommandEncoder, staging: GPUBuffer) => void,
  read: (mapped: ArrayBuffer) => T,
  signal?: AbortSignal,
): Promise<T> {
  const hold = captureRing(device)
  let value: T | undefined,
    landed = false
  const capture: Capture = {
    read(mapped) {
      value = read(mapped)
      landed = true
    },
  }
  let staging = hold.ring.take(capture, bytes)
  // Every buffer in flight: wait for one to land. None in flight: the device refused the buffer.
  while (!staging) {
    if (hold.ring.held() === 0) {
      rest(device, hold)
      throw new ReadbackRefused('READBACK_STAGING_REFUSED')
    }
    await hold.ring.settled()
    staging = hold.ring.take(capture, bytes)
  }
  try {
    const encoder = device.createCommandEncoder({ label })
    encode(encoder, staging)
    device.queue.submit([encoder.finish()])
  } catch (error) {
    hold.ring.dropped(staging)
    rest(device, hold)
    throw error
  }
  hold.ring.submitted(staging)
  try {
    await capture.run!()
  } finally {
    rest(device, hold)
  }
  signal?.throwIfAborted()
  if (!landed)
    throw new ReadbackRefused(
      `READBACK_CUT_SHORT: ${label} was cut short, its device's capture ring let go before it mapped`,
    )
  return value as T
}
