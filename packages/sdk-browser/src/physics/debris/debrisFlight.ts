import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'
import {
  createDebrisDriver,
  type DebrisDriver,
} from '../../../../physics-jolt-wasm/drivers/debris-gpu/index.ts'
import { errorText } from '../../../../sdk-core/src/runtime/errorText.ts'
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

/** A driver and what draws its records. */
type Running = { driver: DebrisDriver; placing: ReturnType<typeof createDebrisPlacing> }

const letGo = ({ driver, placing }: Running) => {
  driver.dispose()
  placing.dispose()
}

/** A driver of at most `capacity` bodies on `device`, its kernels compiled. */
async function running(device: GPUDevice, capacity: number, gravity: ArrayLike<number>) {
  const driver = await createDebrisDriver({ device, capacity, gravity })
  const made: Running = { driver, placing: createDebrisPlacing(device, driver.records) }
  try {
    await made.placing.ready
  } catch (error) {
    letGo(made)
    throw error
  }
  return made
}

/** What a driver is told each frame: the view, the gravity through it, and an origin near the eye. */
function createDebrisView(gravity: ArrayLike<number>) {
  const seen = new Float64Array(8),
    pull = new Float64Array(3)
  const eye = seen.subarray(0, 3),
    facing = seen.subarray(3, 6)
  const anew = () => void seen.fill(NaN)
  anew()
  return {
    /** A driver just made was told nothing yet. */
    anew,
    /** `view` (`createPhysicsView`, `sent`) told to `driver`; whether it or the gravity moved. */
    tell(driver: DebrisDriver, view: ArrayLike<number>) {
      const pulled = !sameValues(pull, gravity),
        moved = pulled || !sameValues(seen, view)
      if (moved) {
        seen.set(view)
        pull.set(gravity)
        // The driver reads its live gravity only as its view moves: one written is told it by a move.
        // A camera that sees without end has no range, which the driver names 0.
        const range = Number.isFinite(seen[7]) ? seen[7] : 0
        if (pulled) driver.setView(eye, facing, seen[6], range + 1)
        driver.setView(eye, facing, seen[6], range)
      }
      if (driver.origin().some((v, a) => Math.abs(eye[a] - v) > ORIGIN_REACH))
        driver.setOrigin(Array.from(eye, (v) => Math.fround(Math.round(v))))
      return moved
    },
  }
}

/** `count` steps of `seconds` of `driver` in one submit; whether any recorded something: none does
 *  while nothing moves. */
function takeSteps(device: GPUDevice, driver: DebrisDriver, count: number, seconds: number) {
  const { into, made } = lazyEncoder(device)
  for (let n = 0; n < count; n++) driver.step(seconds, into)
  const encoder = made()
  if (!encoder) return false
  device.queue.submit([encoder.finish()])
  driver.submitted()
  return true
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
    now: Running | undefined,
    /** Whether the last steps moved a body, or one may move since. */
    awake = false
  const view = createDebrisView(gravity)
  const end = () => {
    if (now) letGo(now)
    now = undefined
  }
  return {
    driver: () => now?.driver,
    /** Whether `next` is the device it runs, or starts, on. */
    on: (next: GPUDevice | undefined) => next === device,
    /** The driver made anew on `next`, none without a device; `failed` is told why it cannot. */
    start(next: GPUDevice | undefined, failed: (why: string) => void) {
      end()
      view.anew()
      device = next
      if (!next) return
      const landed = (made: Running) => {
        if (device !== next) return letGo(made)
        now = made
        started()
      }
      running(next, capacity, gravity).then(landed, (error: unknown) => failed(errorText(error)))
    },
    stopped: () => now?.driver.stopped(),
    /** A body was added, or what one rested on left. */
    wake: () => void (awake = true),
    awake: () => awake,
    /** The frame's view: what is out of it stands still, and the origin follows its eye. */
    see(sent: ArrayLike<number>) {
      if (now && view.tell(now.driver, sent)) awake = true
    },
    step(count: number, seconds: number) {
      if (count && device && now) awake = takeSteps(device, now.driver, count, seconds)
    },
    /** The next image draws `bodies` at the fraction `t` of a step. */
    place: (bodies: readonly Drawn[], t: number) => now?.placing.at(bodies, now.driver.origin(), t),
    /** What draws them (`ParentWrite`). */
    write: () => now?.placing.write ?? null,
    dispose() {
      end()
      device = undefined
    },
  }
}
