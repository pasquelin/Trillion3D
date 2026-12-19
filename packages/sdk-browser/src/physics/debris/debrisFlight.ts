import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'
import {
  createDebrisDriver,
  type DebrisDriver,
} from '../../../../physics-jolt-wasm/drivers/debris-gpu/index.ts'
import { createDebrisPlacing, type Drawn } from './debrisPlacing.ts'

const LABEL = 'Trillion3D debris steps'

/** Metres the eye goes from the records' origin before it is moved near it: a place there is a
 *  single's, a tenth of a millimetre at a kilometre. */
const ORIGIN_REACH = 1000

/** An encoder made as the driver first records into it: a step that records nothing makes none. */
function lazyEncoder(device: GPUDevice) {
  let made: GPUCommandEncoder | undefined
  const encoder = () => (made ??= device.createCommandEncoder({ label: LABEL }))
  const into = {
    beginComputePass: (descriptor?: GPUComputePassDescriptor) =>
      encoder().beginComputePass(descriptor),
    copyBufferToBuffer: (...copy: Parameters<GPUCommandEncoder['copyBufferToBuffer']>) =>
      encoder().copyBufferToBuffer(...copy),
  }
  return { into: into as GPUCommandEncoder, made: () => made }
}

/**
 * The GPU driver of the debris on the device the engine draws on, and what it is driven by each frame:
 * the view, the steps, the origin, where the bodies are drawn. `gravity` is the world's, live;
 * `capacity`, the most bodies at once. `started` is told once the driver is ready: until then, and
 * once the device changes, there is none (`driver`).
 */
export function createDebrisFlight(
  gravity: ArrayLike<number>,
  capacity: number,
  started: () => void,
) {
  let device: GPUDevice | undefined,
    running: { driver: DebrisDriver; placing: ReturnType<typeof createDebrisPlacing> } | undefined,
    /** Whether the last steps moved a body, or one may move since. */
    awake = false
  /** The view as the driver was last told it, and the gravity it stepped under. */
  const seen = new Float64Array(8).fill(NaN),
    pull = new Float64Array(3)

  const letGo = () => {
    running?.driver.dispose()
    running?.placing.dispose()
    running = undefined
  }
  async function make(on: GPUDevice) {
    const driver = await createDebrisDriver({ device: on, capacity, gravity })
    const placing = createDebrisPlacing(on, driver.records)
    try {
      await placing.ready
    } catch (error) {
      driver.dispose()
      placing.dispose()
      throw error
    }
    return { driver, placing }
  }
  const eyeAt = () => [0, 1, 2].map((a) => Math.fround(Math.round(seen[a])))

  return {
    driver: () => running?.driver,
    /** Whether `next` is the device it runs, or starts, on. */
    on: (next: GPUDevice | undefined) => next === device,
    /** The driver made anew on `next`, none without a device; `failed` is told why it cannot. */
    start(next: GPUDevice | undefined, failed: (why: string) => void) {
      letGo()
      seen.fill(NaN)
      device = next
      if (!next) return
      make(next).then(
        (made) => {
          if (device !== next) return (made.driver.dispose(), made.placing.dispose())
          running = made
          started()
        },
        (error: unknown) => failed(error instanceof Error ? error.message : String(error)),
      )
    },
    stopped: () => running?.driver.stopped(),
    /** A body was added, or what one rested on left. */
    wake: () => void (awake = true),
    awake: () => awake,
    /** The frame's view (`createPhysicsView`, `sent`): what is out of it stands still, and the origin
     *  follows its eye. */
    see(view: ArrayLike<number>) {
      const { driver } = running!
      const pulled = !sameValues(pull, gravity)
      if (pulled || !sameValues(seen, view)) {
        seen.set(view)
        pull.set(gravity)
        const eye = seen.subarray(0, 3),
          facing = seen.subarray(3, 6)
        // The driver reads its live gravity only as its view moves: a gravity written is told it by one.
        if (pulled) driver.setView(eye, facing, seen[6], seen[7] + 1)
        driver.setView(eye, facing, seen[6], seen[7])
        awake = true
      }
      const origin = driver.origin()
      if (origin.some((v, a) => Math.abs(seen[a] - v) > ORIGIN_REACH)) driver.setOrigin(eyeAt())
    },
    /** `count` steps of `seconds` taken, in one submit; none is recorded while nothing moves. */
    step(count: number, seconds: number) {
      if (!count || !device || !running) return
      const { into, made } = lazyEncoder(device)
      for (let n = 0; n < count; n++) running.driver.step(seconds, into)
      const encoder = made()
      awake = !!encoder
      if (!encoder) return
      device.queue.submit([encoder.finish()])
      running.driver.submitted()
    },
    /** The next image draws `bodies` at the fraction `t` of a step. */
    place: (bodies: readonly Drawn[], t: number) =>
      running?.placing.at(bodies, running.driver.origin(), t),
    /** What draws them (`ParentWrite`). */
    write: () => running?.placing.write ?? null,
    dispose() {
      letGo()
      device = undefined
    },
  }
}
