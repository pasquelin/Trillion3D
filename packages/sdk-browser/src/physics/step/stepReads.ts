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

/** Words held, a float view of the same words beside them — made as they grow, never per tick —,
 *  and how many of them the tick brought. */
type Kept = { words: Uint32Array; floats: Float32Array; length: number }

/** One tick held: the page's step its states stand at, its pose records, its vehicles' records and
 *  their records of each step (`TickRecords.steps`). */
type Held = { step: number; poses: Kept; vehicles: Kept; steps: Kept }

const emptyKept = (): Kept => ({
  words: new Uint32Array(0),
  floats: new Float32Array(0),
  length: 0,
})
const emptyHeld = (): Held => ({
  step: 0,
  poses: emptyKept(),
  vehicles: emptyKept(),
  steps: emptyKept(),
})

/** Copies `length` words of `from` (none when absent) into `kept`, grown to hold them. */
function keep(kept: Kept, from: Uint32Array | null | undefined, length: number) {
  kept.length = from ? length : 0
  if (!from) return
  if (kept.words.length < length) {
    kept.words = resized(kept.words, length)
    kept.floats = new Float32Array(kept.words.buffer)
  }
  const to = kept.words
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
    const { poses, vehicles, steps } = ring[first]
    const { generation } = readers.bodies
    readers.poses.note(poses.words, poses.floats, poses.length / POSE_WORDS, generation)
    readers.vehicles.note(vehicles.words, vehicles.floats, vehicles.length)
    readers.vehicles.lay(steps.words, steps.floats, steps.length)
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
      keep(held.poses, words, poseCount * POSE_WORDS)
      keep(held.vehicles, vehicles?.words, vehicles?.words.length ?? 0)
      keep(held.steps, vehicles?.steps, vehicles?.steps?.length ?? 0)
    },
  }
  return reads
}
