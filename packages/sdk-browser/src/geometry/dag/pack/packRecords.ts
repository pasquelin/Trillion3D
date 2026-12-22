import type { DagRoot } from '../types.ts'
import { parentErrorOf } from '../../selection/helpers.ts'
import { castsIntoMaps, drawsIntoImprints } from '../../../materials/surface/transparentShadow.ts'
import { pagesDisplacementReach } from '../../../visibility/tessellation/numbers.ts'
import {
  CLUSTER_WORDS,
  COLD_HAS_BOX,
  COLD_MAX,
  COLD_MIN,
  COLD_OWNER,
  COLD_TRIANGLES,
  COLD_WORDS,
  HOT_FLAGS,
  HOT_LOD_ERROR,
  HOT_PARENT_ERROR,
  HOT_PARENT_SPHERE,
  HOT_SPHERE,
  packClusterFlags,
} from '../layout.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'

function writeSphere(
  target: Float32Array,
  at: number,
  sphere: ArrayLike<number> | null | undefined,
) {
  const ok = !!sphere && sphere.length >= 4
  target[at] = ok ? sphere![0] : 0
  target[at + 1] = ok ? sphere![1] : 0
  target[at + 2] = ok ? sphere![2] : 0
  target[at + 3] = ok ? sphere![3] : 0
}

/** A placement's hot and cold records, written from rank 0 of `hot` and `cold`. `leafOf` names
 *  the leaf that holds each page, counted from the primitive's first node (`CullingLinks`). A
 *  cluster's box grows on every side by the distance a displaced surface of the primitive can move a
 *  point (`pagesDisplacementReach`), as its nodes' do (`packCullingNodes`): the cull that tests the
 *  box holds the displaced points. */
function writeRecords(
  pages: DagRoot['pages'],
  leafOf: Int32Array,
  hot: Float32Array,
  cold: Float32Array,
) {
  const hotInts = new Uint32Array(hot.buffer),
    coldInts = new Uint32Array(cold.buffer)
  const grow = pagesDisplacementReach(pages)
  for (let i = 0; i < pages.length; i++) {
    const rec = pages[i],
      dst = i * CLUSTER_WORDS
    writeSphere(hot, dst + HOT_SPHERE, rec.sphere)
    writeSphere(hot, dst + HOT_PARENT_SPHERE, rec.parentSphere ?? rec.sphere)
    const parent = parentErrorOf(rec) ?? -1
    hot[dst + HOT_LOD_ERROR] = rec.lodError ?? 0
    hot[dst + HOT_PARENT_ERROR] = parent
    // A cluster that no culling leaf owns is unreachable for the CPU cut too; never select it.
    hotInts[dst + HOT_FLAGS] = packClusterFlags(leafOf[i] < 0, rec.level ?? 0, {
      transparent: !!rec.transparent,
      mapless: !castsIntoMaps(rec),
      cardless: !drawsIntoImprints(rec),
    })
    const base = i * COLD_WORDS,
      hasBox = rec.min && rec.max ? 1 : 0
    cold[base + COLD_HAS_BOX] = hasBox
    for (let a = 0; a < 3; a++) {
      cold[base + COLD_MIN + a] = hasBox ? rec.min![a] - grow : 0
      cold[base + COLD_MAX + a] = hasBox ? rec.max![a] + grow : 0
    }
    // The owner node is only read by the oracle, which replays descent: it stays cold.
    coldInts[base + COLD_OWNER] = leafOf[i] < 0 ? NO_INDEX : leafOf[i]
    // Cluster triangles, as an integer word: the GPU holds the totals.
    coldInts[base + COLD_TRIANGLES] = Math.max(0, Math.trunc(rec.triangles ?? 0))
  }
}

/** The records of one placement's pages: their first record, how many they are, their words —
 *  hot ones then cold ones — from `at` on in `run`, and the block of the same shape kept before. */
type Block = { base: number; count: number; run: Uint32Array; at: number; next?: Block }

/** The words a block takes a record. */
const RECORD_WORDS = CLUSTER_WORDS + COLD_WORDS
/** The words of a run many blocks lie in: an array of its own a block weighs more than its words. */
const RUN_WORDS = 1 << 13

/** The scratch the words of a placement's pages are written in: grown to the largest placement. */
type Scratch = { hot: Float32Array; cold: Float32Array }

/** The words `pages` write, in `scratch`. */
function writtenIn(scratch: Scratch, pages: DagRoot['pages'], leafOf: Int32Array) {
  const n = pages.length
  if (scratch.hot.length < n * CLUSTER_WORDS) {
    scratch.hot = new Float32Array(n * CLUSTER_WORDS)
    scratch.cold = new Float32Array(n * COLD_WORDS)
  }
  const { hot, cold } = scratch
  writeRecords(pages, leafOf, hot, cold)
  return {
    hotBits: new Uint32Array(hot.buffer, 0, n * CLUSTER_WORDS),
    coldBits: new Uint32Array(cold.buffer, 0, n * COLD_WORDS),
  }
}

/** Whether `run` holds `bits` from `at` on. */
function holdsWords(run: Uint32Array, at: number, bits: Uint32Array) {
  for (let i = 0; i < bits.length; i++) if (run[at + i] !== bits[i]) return false
  return true
}

/** The first record of `block`, or of one kept before it, holding these words exactly, or -1. */
function matchBlock(block: Block | undefined, { hotBits, coldBits }: ReturnType<typeof writtenIn>) {
  const count = hotBits.length / CLUSTER_WORDS
  for (; block; block = block.next) {
    const { run, at } = block
    if (block.count !== count) continue
    if (holdsWords(run, at, hotBits) && holdsWords(run, at + hotBits.length, coldBits))
      return block.base
  }
  return -1
}

/** `words`, those of `count` records, copied into the final buffers from record `base` on, the cold
 *  ones from word `coldAt`. */
function copyWords(
  { hot, cold }: { hot: Uint32Array; cold: Uint32Array },
  base: number,
  { clusters, coldWords, coldAt }: FinalRecords,
) {
  const hotInts = new Uint32Array(clusters.buffer, clusters.byteOffset),
    coldInts = new Uint32Array(coldWords.buffer, coldWords.byteOffset)
  hotInts.set(hot, base * CLUSTER_WORDS)
  coldInts.set(cold, coldAt + base * COLD_WORDS)
}

/** The final buffers of the records: the hot ones, and the cold table, its records from word
 *  `coldAt` on. */
type FinalRecords = { clusters: Float32Array; coldWords: Float32Array; coldAt: number }

/** The records of `block`, copied into the final buffers at their place. */
function copyBlock({ base, count, run, at }: Block, into: FinalRecords) {
  const cold = at + count * CLUSTER_WORDS,
    hot = run.subarray(at, cold)
  copyWords({ hot, cold: run.subarray(cold, at + count * RECORD_WORDS) }, base, into)
}

/**
 * The unique records of a packing. Each placement writes its records into a scratch, then takes
 * those of an earlier placement of the same culling shape when they match TO THE BIT, or keeps
 * its own. The match is on the written words, not on the shape alone: a placement whose pages
 * differ in any field keeps its own records, and the cut reads exactly what it read unshared.
 */
export function createRecordTable() {
  const blocks: Block[] = [],
    lastOf = new Map<object, Block>()
  const scratch: Scratch = { hot: new Float32Array(0), cold: new Float32Array(0) }
  let count = 0,
    run = new Uint32Array(0),
    end = 0
  const written = (pages: DagRoot['pages'], leafOf: Int32Array) => writtenIn(scratch, pages, leafOf)
  return {
    get count() {
      return count
    },
    /** The first record of an earlier placement whose written words are these pages' exactly, or
     *  -1: nothing is added. */
    find: (pages: DagRoot['pages'], shape: object, leafOf: Int32Array) =>
      matchBlock(lastOf.get(shape), written(pages, leafOf)),
    /** First record of this placement's pages, shared or new. */
    place(pages: DagRoot['pages'], shape: object, leafOf: Int32Array) {
      const words = written(pages, leafOf),
        next = lastOf.get(shape),
        found = matchBlock(next, words)
      if (found >= 0) return found
      const length = pages.length * RECORD_WORDS
      if (end + length > run.length) {
        run = new Uint32Array(Math.max(RUN_WORDS, length))
        end = 0
      }
      const block = { base: count, count: pages.length, run, at: end, next }
      run.set(words.hotBits, end)
      run.set(words.coldBits, end + words.hotBits.length)
      end += length
      count += block.count
      blocks.push(block)
      lastOf.set(shape, block)
      return block.base
    },
    /** The unique blocks held: the first a later `finish` copies from. */
    get blocks() {
      return blocks.length
    },
    /** Copies every unique record into the final buffers, the cold ones from word `coldAt` — or,
     *  from block `first` on, those a growth added. In steps, a block each. */
    *finish(clusters: Float32Array, coldWords: Float32Array, coldAt: number, first = 0) {
      for (const block of blocks.slice(first))
        yield copyBlock(block, { clusters, coldWords, coldAt })
    },
    /** `records` records no placement holds, which none is found in: a slot's, written as an actor
     *  takes it (`packSlots.ts`). The first of them. */
    reserve(records: number) {
      count += records
      return count - records
    },
    /** The records of `pages` written into `into` from record `base` on, reserved. */
    write(base: number, pages: DagRoot['pages'], leafOf: Int32Array, into: FinalRecords) {
      const { hotBits, coldBits } = written(pages, leafOf)
      copyWords({ hot: hotBits, cold: coldBits }, base, into)
    },
  }
}
