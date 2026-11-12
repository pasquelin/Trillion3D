import { createListeners } from '../../../sdk-core/src/runtime/listeners.ts'

/** What a transparent pass has to be able to draw without compiling: the blend variants — a blending
 *  mode in a lighting program, `variantOf` — of the scene's surfaces, whether the responsiveness pass is drawn, whether a surface refracts, whether
 *  display layers can be on and whether the holdout is accumulated. */
type Reached = {
  variants: Set<number>
  responsive: boolean
  refracts: boolean
  chromatic: boolean
  filtered: boolean
  holdout: boolean
}

/** What a frame or a change of the plan widens the set by (`reach`): the variants, and the switches it turns on. */
type Widening = Partial<Omit<Reached, 'variants'>> & { variants?: readonly number[] }

/** What a set of items and settings reaches: the first scope of a program, or the one a layer about to join widens it by (`BlendModePipelines.prepare`). */
export type ReachedBy = {
  variants: readonly number[]
  responsive: boolean
  refracts: boolean
  chromatic: boolean
  filtered: boolean
  holdout?: boolean
}

/**
 * The set of pipeline variants the scene's current materials and settings reach, which only
 * grows. Prepare compiles that set off the frame; a variant, a responsiveness, a display filter or a
 * holdout that appears later (`reach`) starts its own compile at once, off the thread, in every program
 * that listens (`onChange`), at a frame's entry (`askBlendReach`) with the frames waiting for it. A
 * draw that gets there before the compile lands skips the one pipeline it lacks. What a layer that
 * has not joined yet reaches (`announce`) is started in every program, no frame waiting: the layer
 * joins once it landed.
 */
export function createReach(first: ReachedBy) {
  const state: Reached = {
    variants: new Set(first.variants),
    responsive: first.responsive,
    refracts: first.refracts,
    chromatic: first.chromatic,
    filtered: first.filtered,
    holdout: first.holdout ?? false,
  }
  /** Each program told whether the frames wait for its compile, which it adds to the list. */
  const changes = createListeners<[held: boolean, compiles: Promise<unknown>[]]>()
  const size = () => sizeOf(state)
  /** The size of the set the programs were last told of. */
  let told = size()
  /** What the programs compile of the last widening `announce` told them of, until it landed. */
  let announced: Promise<unknown> | undefined
  return {
    state,
    /** `listener` compiles what the set reaches now, the frames waiting for it where `held`. */
    onChange: (listener: (held: boolean) => Promise<unknown>) =>
      void changes.subscribe(
        (held, compiles) => void compiles.push(listener(held).catch(() => undefined)),
      ),
    /** Widens the set by what a frame or a change of the plan now asks for. `quiet`: the programs are not told (`announce` tells them), for a widening whose compile the caller awaits itself. */
    reach(next: Widening, quiet = false) {
      const before = size()
      if (next.variants) for (const variant of next.variants) state.variants.add(variant)
      if (next.responsive) state.responsive = true
      if (next.refracts) state.refracts = true
      if (next.chromatic) state.chromatic = true
      if (next.filtered) state.filtered = true
      if (next.holdout) state.holdout = true
      if (quiet || size() === before) return
      told = size()
      changes.emit(true, [])
    },
    /** Tells the programs of a quiet widening once its compile landed: the other programs of the set
     *  compile what it reached, no frame waiting — the layer it was made for is in no image yet —,
     *  and the returned promise settles once they all have. A widening another layer's announce
     *  told already answers with those compiles while they fly — two layers joining at once —, so
     *  that it joins once they landed too; none once they did. */
    announce() {
      if (size() !== told) {
        told = size()
        const compiles: Promise<unknown>[] = []
        changes.emit(false, compiles)
        const landing: Promise<unknown> = Promise.all(compiles).finally(() => {
          if (announced === landing) announced = undefined
        })
        announced = landing
      }
      return announced
    },
  }
}

/** How many members the set holds: its variants, and each switch that is on. */
const sizeOf = (state: Reached) =>
  state.variants.size +
  +state.responsive +
  +state.refracts +
  +state.chromatic +
  +state.filtered +
  +state.holdout

export type Reach = ReturnType<typeof createReach>
