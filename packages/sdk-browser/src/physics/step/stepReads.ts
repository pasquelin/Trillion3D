import { POSE_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { MAX_CATCH_UP_STEPS } from '../../../../sdk-core/src/physics/options.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import type { TickRecords } from '../protocol.ts'

/**
 * Steps between the step a page's hook runs at (`world.physics.onStep`) and the state it reads:
 * the most a frame catches up, and one. The clock never owes a step past the newest state the page
 * holds by more (`../session/sessionFrame.ts`), nor a frame more than the catch-up, so the state
 * read is always one the simulation delivered — at rest, the state it rests in —, whatever the
 * display's rate or the worker's speed.
 */
export const STEP_DELAY = MAX_CATCH_UP_STEPS + 1

/** Ticks held at most: the steps a hook may still read, and as many again — ticks of no step, the
 *  page's writes run in place while the clock stands still. Past it, the oldest is read at once. */
const HELD = 2 * STEP_DELAY

/** Where what the page reads of a tick goes: the bodies' (`../poses.ts`) — which a tick writes
 *  itself while the reads keep up, held back from it (`lag`) while they lag — and the vehicles'
 *  (`../vehicles/vehicles.ts`): their newest records (`note`), and each step's, in order, which
 *  their tyre marks are laid from (`lay`); `generation` the bodies' slots' now. */
type Readers = {
  poses: {
    lag(on: boolean): void
    note(words: Uint32Array, floats: Float32Array, count: number, generation: Uint8Array): void
  }
  vehicles: {
    note(words: Uint32Array, floats: Float32Array, length: number): void
    lay(words: Uint32Array, floats: Float32Array, length: number): void
  }
  bodies: { readonly generation: Uint8Array }
}

/** One tick held: the page's step its states stand at, its pose records, its vehicles' records and
 *  their records of each step (`TickRecords.steps`), each beside a float view of the same words,
 *  made as they grow — never per tick. */
type Held = {
  step: number
  poses: Uint32Array
  poseFloats: Float32Array
  poseCount: number
  vehicles: Uint32Array
  vehicleFloats: Float32Array
  vehicleWords: number
  steps: Uint32Array
  stepFloats: Float32Array
  stepWords: number
}

const emptyHeld = (): Held => ({
  ...{ step: 0, poses: new Uint32Array(0), poseFloats: new Float32Array(0), poseCount: 0 },
  ...{ vehicles: new Uint32Array(0), vehicleFloats: new Float32Array(0), vehicleWords: 0 },
  ...{ steps: new Uint32Array(0), stepFloats: new Float32Array(0), stepWords: 0 },
})

/** The float view beside each kind of words a tick holds. */
const FLOATS = { poses: 'poseFloats', vehicles: 'vehicleFloats', steps: 'stepFloats' } as const

/** Copies `length` words of `from` into `held`'s `kind` words, grown to hold them. */
function keep(held: Held, kind: keyof typeof FLOATS, from: Uint32Array, length: number) {
  if (held[kind].length < length) {
    held[kind] = resized(held[kind], length)
    held[FLOATS[kind]] = new Float32Array(held[kind].buffer)
  }
  const to = held[kind]
  for (let k = 0; k < length; k++) to[k] = from[k]
}

/** The float view of `words`. */
const floatsOf = (words: Uint32Array) =>
  new Float32Array(words.buffer, words.byteOffset, words.length)

/**
 * What the page reads of the simulation, a fixed delay behind the steps its hooks run at
 * (`STEP_DELAY`, `world.physics.onStep`). While no hook is held, each tick's states are read as it
 * comes. While one is, they lag: each tick is held — its pose and vehicle records copied into a
 * ring of `HELD` ticks, allocated as it first lags and reused, its arrays grown to the most a tick
 * brought —, read in order once the hooks reach `STEP_DELAY` steps past its step (`reach`): the
 * state a hook reads at step `k` is the one step `k − STEP_DELAY` left, however the frames came.
 * The last hook gone, every tick held is read: the page reads the newest again.
 */
export function createStepReads(readers: Readers) {
  const ring: Held[] = []
  let first = 0,
    count = 0,
    lagging = false
  /** Reads the oldest tick held into what the page reads. */
  const readOldest = () => {
    const held = ring[first]
    readers.poses.note(held.poses, held.poseFloats, held.poseCount, readers.bodies.generation)
    readers.vehicles.note(held.vehicles, held.vehicleFloats, held.vehicleWords)
    readers.vehicles.lay(held.steps, held.stepFloats, held.stepWords)
    first = (first + 1) % HELD
    count--
  }
  const reads = {
    /** Every tick held of a step up to `step` read, in order. */
    reach(step: number) {
      while (count > 0 && ring[first].step <= step) readOldest()
    },
    /** The reads lag while `on` (a hook held), and catch up with the newest once it is not. */
    follow(on: boolean) {
      if (on === lagging) return
      if (!on) reads.reach(Infinity)
      lagging = on
      if (on && !ring.length) for (let i = 0; i < HELD; i++) ring.push(emptyHeld())
      readers.poses.lag(on)
    },
    /** A tick's states, the page's `step` they stand at: `poseCount` records of `words`, and its
     *  vehicles' — their newest and each step's. Read at once while the reads keep up — the
     *  bodies' by the tick itself —, else held. */
    receive(words: Uint32Array, poseCount: number, vehicles: TickRecords | null, step: number) {
      if (!lagging) {
        if (!vehicles) return
        const { words: from, steps } = vehicles
        readers.vehicles.note(from, floatsOf(from), from.length)
        if (steps) readers.vehicles.lay(steps, floatsOf(steps), steps.length)
        return
      }
      if (count === HELD) readOldest()
      const held = ring[(first + count++) % HELD]
      held.step = step
      held.poseCount = poseCount
      keep(held, 'poses', words, poseCount * POSE_WORDS)
      held.vehicleWords = vehicles?.words.length ?? 0
      if (vehicles) keep(held, 'vehicles', vehicles.words, held.vehicleWords)
      held.stepWords = vehicles?.steps?.length ?? 0
      if (vehicles?.steps) keep(held, 'steps', vehicles.steps, held.stepWords)
    },
  }
  return reads
}
