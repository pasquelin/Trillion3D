import type { TrackedRoot } from '../distanceField/objectTable.ts'
import type { WriteRing } from '../../../../math/src/sequence/writeRing.ts'
import { ANY_WRITTEN } from '../../../../math/src/sequence/writeRing.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { createChangedRuns } from '../../geometry/residency/ranges.ts'
import { HIT_INSTANCES_HEAD, NO_PLACEMENT } from './hitInstances.ts'

/** Past this part of the placements, a table made whole costs no more. */
const MOST_PATCHED = 1 / 4

/** A list of the numbers of a section each placement is told at: the first by placement, the next by number, -1 past the last. */
interface Chains {
  first: Int32Array
  next: Int32Array
}

const noChains = (): Chains => ({ first: new Int32Array(0), next: new Int32Array(0) })

/** Number `at` of a section is told `placement`. */
function link(chains: Chains, placement: number, at: number) {
  chains.first = resized(chains.first, placement + 1, -1)
  chains.next = resized(chains.next, at + 1, -1)
  chains.next[at] = chains.first[placement]
  chains.first[placement] = at
}

/** `chains` made again over the `count` words of the section at `from` of `words`. */
function chain(chains: Chains, words: Uint32Array, from: number, count: number) {
  chains.first.fill(-1)
  for (let at = 0; at < count; at++) {
    const placement = words[from + at]
    if (placement !== NO_PLACEMENT) link(chains, placement, at)
  }
}

/** What a patch reads of the placements it writes again. */
export interface PatchedPlacements {
  /** Whether the cache holds the placement of a number. */
  has(placement: number): boolean
  rootsOf(placement: number): Iterable<TrackedRoot>
  rankOf(root: TrackedRoot): number | undefined
}

/**
 * THE WORDS OF THE PLACEMENTS THAT CHANGED WRITTEN AGAIN IN A TABLE HELD, NOT THE OTHERS' (`hitInstances.ts`): each placement named lets go
 * of the numbers it was told at, then is told at those of its roots. The ranks may grow, words the table then gains read
 * as no placement; the stand-ins and their poses stand as they are. A change that shifts a section, or a number that two placements
 * answer to, asks for the table made whole.
 */
export class InstancePatch {
  /** The words written since the last upload. */
  readonly changed = createChangedRuns(1)
  readonly #ranks = noChains()
  readonly #standIns = noChains()
  #chained = false
  #words = new Uint32Array(0)

  /** The table was made whole: the next patch reads who is told where from its words. */
  forget() {
    this.#chained = false
    this.changed.clear()
  }

  /** Writes again in `held` the placements `renamed` names from `since` on, of the `count` the cache holds; the table, which may have
   *  grown, its words written listed in `changed`; none where it must be made whole. */
  patch(
    held: Uint32Array<ArrayBuffer>,
    renamed: WriteRing,
    since: number,
    count: number,
    placements: PatchedPlacements,
  ): Uint32Array<ArrayBuffer> | undefined {
    const to = renamed.revision()
    if (to - since > count * MOST_PATCHED) return undefined
    for (let write = since; write < to; write++)
      if (renamed.at(write) === ANY_WRITTEN) return undefined
    this.#words = held
    this.#chain()
    for (let write = since; write < to; write++) {
      const placement = renamed.at(write)
      this.#drop(this.#ranks, HIT_INSTANCES_HEAD, placement)
      this.#drop(this.#standIns, HIT_INSTANCES_HEAD + held[0], placement)
    }
    for (let write = since; write < to; write++) {
      const placement = renamed.at(write)
      if (placements.has(placement) && !this.#place(placement, placements)) return undefined
    }
    return this.#words
  }

  /** Who is told where, read from the words of a table made whole since. */
  #chain() {
    if (this.#chained) return
    const words = this.#words
    chain(this.#ranks, words, HIT_INSTANCES_HEAD, words[0])
    chain(this.#standIns, words, HIT_INSTANCES_HEAD + words[0], words[1])
    this.#chained = true
  }

  /** The words of a section `placement` was told let go. */
  #drop(chains: Chains, from: number, placement: number) {
    if (placement >= chains.first.length) return
    for (let at = chains.first[placement]; at >= 0; at = chains.next[at]) {
      this.#words[from + at] = NO_PLACEMENT
      this.changed.mark(from + at)
    }
    chains.first[placement] = -1
  }

  /** Number `at` of a section told `placement`; false where another answers to it. */
  #tell(chains: Chains, from: number, at: number, placement: number) {
    const before = this.#words[from + at]
    if (before === placement) return true
    if (before !== NO_PLACEMENT) return false
    this.#words[from + at] = placement
    this.changed.mark(from + at)
    link(chains, placement, at)
    return true
  }

  /** Room for rank `rank`, the words before it told none; false where the stand-ins stand past the ranks. */
  #reach(rank: number) {
    const held = this.#words[0]
    if (rank < held) return true
    if (this.#words[1]) return false
    const words = (this.#words = resized(this.#words, HIT_INSTANCES_HEAD + rank + 1))
    for (let at = held; at <= rank; at++) {
      words[HIT_INSTANCES_HEAD + at] = NO_PLACEMENT
      this.changed.mark(HIT_INSTANCES_HEAD + at)
    }
    words[0] = rank + 1
    this.changed.mark(0)
    return true
  }

  #place(placement: number, { rootsOf, rankOf }: PatchedPlacements) {
    for (const root of rootsOf(placement)) {
      const rank = rankOf(root),
        { standIn } = root
      if (rank !== undefined)
        if (!this.#reach(rank) || !this.#tell(this.#ranks, HIT_INSTANCES_HEAD, rank, placement))
          return false
      if (standIn === undefined) continue
      const from = HIT_INSTANCES_HEAD + this.#words[0]
      if (standIn >= this.#words[1] || !this.#tell(this.#standIns, from, standIn, placement))
        return false
    }
    return true
  }
}
