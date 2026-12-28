import { TRACED_MATERIAL_WORDS } from './materialWords.ts'
import { WornSurfaces, type TracedMaskReader, type WornRoot } from './wornSurfaces.ts'
import { ANY_RANK, rootsRevision, writtenRank } from '../../../geometry/selection/rootsRevision.ts'
import { createChangedRuns } from '../../../geometry/residency/ranges.ts'
import { resized } from '../../../../../math/src/sequence/resized.ts'

/** The slot of an entry that holds no surface's words. */
const NONE = -1
/** The entries an upload gathers at once: a write of them all takes several, in the one array. */
const ENTRIES_AT_ONCE = 8192

/** What writes on `device`, from the word `word` of `table`, the entries marked in a list, below a count, each copied by `copy`. */
function entriesSender(
  device: GPUDevice,
  table: GPUBuffer,
  word: number,
  copy: (at: number, out: Uint32Array, to: number) => void,
) {
  let words = new Uint32Array(0)
  return (changed: ReturnType<typeof createChangedRuns>, count: number) => {
    const { count: runs, pairs } = changed.runs()
    for (let run = 0; run < runs; run++) {
      const end = Math.min(pairs[2 * run + 1] + 1, count)
      for (let from = pairs[2 * run]; from < end; from += ENTRIES_AT_ONCE) {
        const entries = Math.min(end - from, ENTRIES_AT_ONCE)
        words = resized(words, entries * TRACED_MATERIAL_WORDS)
        for (let k = 0; k < entries; k++) copy(from + k, words, k * TRACED_MATERIAL_WORDS)
        const at = word + from * TRACED_MATERIAL_WORDS
        device.queue.writeBuffer(table, at * 4, words, 0, entries * TRACED_MATERIAL_WORDS)
      }
    }
    changed.clear()
  }
}

/** The ranks of a list of the cut's roots whose words may be others than those last written: every one of another list or of ranks
 *  that name other roots (`index`, the layout's `ranksEpoch`), else those the root writes name (`rootsRevision.ts`) and those
 *  that joined behind. */
function createLooked() {
  let list: readonly unknown[] | undefined,
    count = 0,
    index: number | undefined,
    revision = 0
  /** Whether the writes since `revision` each name a rank and are fewer than the roots read. */
  const named = (to: number) => {
    if (to - revision > count) return false
    for (let write = revision; write < to; write++)
      if (writtenRank(write) === ANY_RANK) return false
    return true
  }
  return (
    roots: readonly unknown[],
    placed: number,
    at: number | undefined,
    whole: boolean,
    look: (rank: number) => void,
  ) => {
    const to = rootsRevision()
    let from = 0
    if (
      !whole &&
      at !== undefined &&
      list === roots &&
      index === at &&
      placed >= count &&
      named(to)
    ) {
      from = count
      for (let write = revision; write < to; write++)
        if (writtenRank(write) < from) look(writtenRank(write))
    }
    for (let rank = from; rank < placed; rank++) look(rank)
    list = roots
    count = placed
    index = at
    revision = to
  }
}

/**
 * The writer of material words into `table` from the word `word`: made from the surfaces `roots` wear (a surface may change under the same roots) over `count` materials
 * (the words past `roots` are zero: no surface, no cutout). An entry is written where its root wears another surface than it was last written of, or where that surface's words
 * moved (`wornSurfaces.ts`), the others left as they stand. `cutoutChanged` is called when the cutouts alone changed
 * (a word of the entries written before, or an entry that cuts), what an accumulation over the traced image restarts at; a colour that moved, or entries that grew without a cutout, do not.
 */
export function materialsWriter(
  device: GPUDevice,
  table: GPUBuffer,
  word: number,
  cutoutChanged: () => void,
) {
  const surfaces = new WornSurfaces()
  /** The slot each entry was last written of. */
  let wears = new Int32Array(0),
    held = 0,
    cut = false
  const changed = createChangedRuns(TRACED_MATERIAL_WORDS)
  const send = entriesSender(device, table, word, (at, out, to) =>
    surfaces.copy(wears[at], out, to),
  )
  /** Entry `at` holds the words of slot `slot` from now, in place of `before`'s. */
  const hold = (at: number, before: number, slot: number) => {
    cut ||= surfaces.otherCutout(before, slot)
    wears[at] = slot
    surfaces.shed(before)
    changed.mark(at)
  }
  const looked = createLooked()
  /** The entries that hold no root's words, up to `count`, are zero; those past it are held no more. */
  const clear = (placed: number, count: number) => {
    for (let at = placed; at < Math.max(held, count); at++)
      if (wears[at] !== NONE) hold(at, wears[at], NONE)
      else if (at >= held) changed.mark(at)
  }
  return {
    /** Writes the words of `roots`, of which `index` — given where they are the cut's — tells those to look at (`createLooked`): every one
     *  otherwise. */
    write<Root extends WornRoot>(
      roots: readonly Root[],
      count: number,
      maskOf?: TracedMaskReader<Root>,
      index?: number,
    ) {
      const placed = Math.min(roots.length, count)
      wears = resized(wears, count, NONE)
      if (surfaces.refresh(maskOf)) cut = true
      looked(roots, placed, index, surfaces.anyMoved(), (at) => {
        const slot = wears[at]
        if (slot !== NONE && surfaces.surfaceAt(slot) === roots[at].worn?.surface) {
          if (surfaces.moved(slot)) changed.mark(at)
        } else hold(at, slot, surfaces.wear(roots[at], maskOf))
      })
      clear(placed, count)
      held = count
      if (changed.count) send(changed, count)
      surfaces.settle()
      if (!cut) return
      cut = false
      cutoutChanged()
    },
  }
}
