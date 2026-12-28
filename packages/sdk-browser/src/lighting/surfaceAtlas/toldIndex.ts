import { hashOf, samePlaced, wordsOfDoubles, type Placed } from '../distanceField/placedIndex.ts'
import type { TrackedRoot } from '../distanceField/objectTable.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'

/** A placement held, as the index finds it: by its number, what it places and the world it was last told at. */
interface Told {
  readonly id: number
  readonly root: TrackedRoot
  readonly imprints: Placed
  readonly world: Float64Array
}

const LEAST_BUCKETS = 1024

/**
 * THE PLACEMENTS HELD, BY WHAT EACH PLACES AND THE WORLD IT WAS LAST TOLD AT, so that a root is matched with those that stand where
 * it does without a read of them all (`rereadPart.ts`). Kept as they come, move and go, under the hash a whole read of
 * the roots lists them by (`placedIndex.ts`); `byId` finds a placement by its number.
 */
export function createToldIndex<T extends Told>(byId: ReadonlyMap<number, T>) {
  const at = wordsOfDoubles()
  /** The first number of each bucket, a power of two of them, each number's next and its hash; -1 for none. */
  let buckets = new Int32Array(LEAST_BUCKETS).fill(-1),
    chained = new Int32Array(0),
    hashes = new Int32Array(0),
    count = 0
  const link = (id: number) => {
    const bucket = hashes[id] & (buckets.length - 1)
    chained[id] = buckets[bucket]
    buckets[bucket] = id
  }
  const grow = () => {
    const before = buckets
    buckets = new Int32Array(2 * before.length).fill(-1)
    for (const head of before)
      for (let id = head, next; id >= 0; id = next) {
        next = chained[id]
        link(id)
      }
  }
  return {
    /** `entry` found from now, under `hash` where a read of the roots made it. */
    put(entry: T, hash = hashOf(at, entry.imprints, entry.root, entry.world)) {
      const { id } = entry
      chained = resized(chained, id + 1, -1)
      hashes = resized(hashes, id + 1)
      hashes[id] = hash
      if (2 * ++count > buckets.length) grow()
      link(id)
    },
    /** `entry` found no more; nothing where it was not. */
    drop({ id }: T) {
      const bucket = hashes[id] & (buckets.length - 1)
      for (
        let held = buckets[bucket], before = -1;
        held >= 0;
        before = held, held = chained[held]
      ) {
        if (held !== id) continue
        if (before < 0) buckets[bucket] = chained[id]
        else chained[before] = chained[id]
        count--
        return
      }
    },
    /** Visits the placements of `placed` told at the world of `root`. */
    each(placed: Placed, root: TrackedRoot, visit: (entry: T) => void) {
      const world = root.world.elements
      const hash = hashOf(at, placed, root, world)
      for (let id = buckets[hash & (buckets.length - 1)]; id >= 0; id = chained[id]) {
        const entry = hashes[id] === hash && byId.get(id)
        if (entry && samePlaced(entry.imprints, entry.root, entry.world, placed, root, world))
          visit(entry)
      }
    },
  }
}
