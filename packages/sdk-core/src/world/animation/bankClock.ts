/**
 * THE CLOCK OF A SCENE'S ANIMATION BANKS: the second each of its items — tracks — draws, on the
 * CPU, the GPU evaluating every joint of a track at it (`packages/sdk-browser/src/deformation/`).
 * Every instance of one item is in one pose. A track starts at its item's second and advances by
 * its play rate times the world's seconds times `timeScale` (the run-time setting
 * `animationBankTimeScale`, written by the session that draws it); a looping track wraps into its
 * length, another holds at its ends. Its length is its bake's frames less one over its rate: the
 * last key is where it ends.
 *
 * The step order is the reference's: a frame draws the second the track held when the frame began,
 * then the track advances by that frame's seconds — so each step first takes the pending second
 * (`next`) as the one drawn (`time`), the one drawn before as the previous (`previous`, which the
 * temporal pass reprojects by), then advances the pending one. The clocks advance with the scene's
 * clips (`advanceMixers`): once a world step for each clock one of whose owners — the roots it plays
 * under — the world's scene holds. A clock whose owners are all gone leaves the registry.
 */
import type { DecodedBanks } from '../../scene/core/animationBanks.ts'
import type { Object3D } from '../object/object3d.ts'
import { hangsUnder } from '../object/hangsUnder.ts'

/** The clock of one scene's banks (`createBankClock`). */
export type BankClock = {
  /** Per item, the second it draws this frame. */
  readonly time: Float64Array
  /** Per item, the second it drew the frame before. */
  readonly previous: Float64Array
  /** The scale of the world's seconds the tracks advance by. */
  timeScale: number
  /** Plays under `owner`: the clock advances while a world's scene holds it. */
  own(owner: Object3D): void
}

/** What the registry steps a clock by. */
type Held = {
  readonly clock: BankClock
  readonly owners: WeakRef<Object3D>[]
  /** Advances every track by `seconds`; whether one still moves. */
  step(seconds: number): boolean
  /** Whether it is in `clocks`. */ listed: boolean
}

/** Every clock with an owner, in the order they were first owned, by weak reference: a clock is
 *  held by what holds its scene's banks (a loaded model's record), never by the registry, and its
 *  reference leaves at the first advance after it is collected. A list walked by its index, as a
 *  frame walks nothing that makes an iterator. */
const clocks: WeakRef<Held>[] = []

/** `times[i]` brought into its track, `lengths[i]` long, in place (`handOver.ts`): wrapped when it
 *  loops — into `[0, length)`, 0 for a track of no length —, held at its ends otherwise (`clamp`'s
 *  expression). */
function wrapInto(times: Float64Array, lengths: Float64Array, i: number, looping: boolean) {
  const position = times[i],
    length = lengths[i]
  // eslint-disable-next-line no-restricted-syntax -- no call on a frame's path (handOver.ts)
  if (!looping) times[i] = Math.min(length, Math.max(0, position))
  else if (length === 0) times[i] = 0
  else {
    const into = position % length
    times[i] = into < 0 ? into + length : into
  }
}

/** The clock of `banks`' items, each at its item's second. */
export function createBankClock(banks: DecodedBanks): BankClock {
  const count = banks.items.length
  const lengths = Float64Array.from(banks.items, (item) => {
    const { frames, rate } = banks.bakes[item.bake]
    return (frames - 1) / rate
  })
  const start = Float64Array.from(banks.items, (item) => item.position)
  const next = start.slice()
  const clock: BankClock = {
    time: start.slice(),
    previous: start.slice(),
    timeScale: 1,
    own(owner) {
      held.owners.push(new WeakRef(owner))
      if (held.listed) return
      held.listed = true
      clocks.push(listed)
    },
  }
  const held: Held = {
    clock,
    owners: [],
    listed: false,
    step(seconds) {
      let moving = false
      for (let i = 0; i < count; i++) {
        const { playRate, looping } = banks.items[i]
        clock.previous[i] = clock.time[i]
        clock.time[i] = next[i]
        next[i] += playRate * seconds * clock.timeScale
        wrapInto(next, lengths, i, looping)
        moving ||= next[i] !== clock.time[i] || clock.previous[i] !== clock.time[i]
      }
      return moving
    },
  }
  const listed = new WeakRef(held)
  return clock
}

/**
 * Steps by `seconds` every clock an owner of which `scene` holds, once; a clock whose owners are
 * all collected leaves the registry. Returns whether a track still moves: the world draws on.
 */
export function advanceBankClocks(scene: Object3D, seconds: number) {
  // None registered: no walk — an iterator made a frame for a world with no bank.
  if (clocks.length === 0) return false
  let moving = false
  for (let c = 0; c < clocks.length; c++) {
    const held = clocks[c].deref()
    if (held) {
      const owners = held.owners
      let shown = false,
        live = 0
      for (let k = 0; k < owners.length; k++) {
        const ref = owners[k],
          owner = ref.deref()
        // An owner destroyed is gone as one collected is.
        if (!owner || owner._alive === false) continue
        owners[live++] = ref
        shown ||= hangsUnder(owner, scene)
      }
      if (live !== owners.length) owners.length = live
      if (live) {
        if (shown) moving = held.step(seconds) || moving
        continue
      }
      held.listed = false
    }
    // Out of the registry — its clock collected, or its owners all gone —, the clocks after it
    // moved down, walked from where it stood.
    clocks.copyWithin(c, c + 1)
    clocks.pop()
    c--
  }
  return moving
}
