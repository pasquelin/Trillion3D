/**
 * THE RANKS A COMPACTION GIVES THE SESSION'S ROOTS (`compactSession.ts`). A cut made beside the
 * running one over the roots that stay — those let go for good (`ClusterRoot.left`) dropped, the
 * order kept — is adopted between two images, and every table that names a root by its rank, a page
 * by its packed rank or a transparent item by its rank follows it there (`holdRanks`), as the GPU
 * scene's packed primitive arrays follow a removal (`FScene::UpdateAllPrimitiveSceneInfos`). The order
 * kept, a rank only ever moves down: a table is compacted in place, run by run (`compactRuns`), a
 * list of ranks stays increasing (`renumberRanks`), and a GPU table is copied run by run into its
 * new one (`copyRuns`): what was written of the ranks that stay — a pose, a composed world, a
 * shadow's state — stays with them. Cost: O(ranks) once a compaction, none in a frame.
 */

/** One kind of rank renumbered: the new rank of each old one, and the runs that stay. */
export type Renumbering = {
  /** The new rank of old rank `old`, -1 for one let go or past the old ranks. */
  readonly of: (old: number) => number
  /** How many ranks there were, and how many stay. */
  readonly before: number
  readonly kept: number
  /** The runs of ranks that stay, in order: old first, new first, count — three ints a run. */
  readonly runs: Int32Array
  readonly runCount: number
}

/** A compaction's ranks: the roots', their packed pages' and the transparent items'. */
export type RankMap = {
  readonly roots: Renumbering
  readonly packed: Renumbering
  readonly items: Renumbering
}

/** Runs being written: a run grows while the next old rank kept follows it in both numberings. */
function createRuns() {
  let runs = new Int32Array(24),
    count = 0
  return {
    add(from: number, to: number, length: number) {
      if (!length) return
      const last = (count - 1) * 3
      if (count && runs[last] + runs[last + 2] === from && runs[last + 1] + runs[last + 2] === to)
        return void (runs[last + 2] += length)
      if (runs.length < (count + 1) * 3) {
        const grown = new Int32Array(runs.length * 2)
        grown.set(runs)
        runs = grown
      }
      runs.set([from, to, length], count++ * 3)
    },
    done: () => ({ runs: runs.subarray(0, count * 3), runCount: count }),
  }
}

/** The ranks `0..before` renumbered, those `keep` keeps in order: a table by rank. */
export function renumberingOf(before: number, keep: (old: number) => boolean): Renumbering {
  const table = new Int32Array(before),
    runs = createRuns()
  let kept = 0
  for (let old = 0; old < before; old++) {
    if (!keep(old)) {
      table[old] = -1
      continue
    }
    table[old] = kept
    runs.add(old, kept++, 1)
  }
  return {
    of: (old) => (old >= 0 && old < before ? table[old] : -1),
    before,
    kept,
    ...runs.done(),
  }
}

/** The packed pages of `roots` renumbered: each root that stays brings its `pagesOf(old)` pages
 *  from its old packed base `bases[old]` to the end of those before it — none a page per rank kept,
 *  found by its run (`runOf`). `before`: the packed pages there were. */
export function packedRenumbering(
  roots: Renumbering,
  bases: ArrayLike<number>,
  pagesOf: (old: number) => number,
  before: number,
): Renumbering {
  const runs = createRuns()
  let kept = 0
  for (let old = 0; old < roots.before; old++) {
    if (roots.of(old) < 0) continue
    const pages = pagesOf(old)
    runs.add(bases[old], kept, pages)
    kept += pages
  }
  const done = runs.done()
  return { of: (old) => runOf(done.runs, done.runCount, old), before, kept, ...done }
}

/** The new rank of `old` among `runs`, -1 in none: a search of the runs, sorted by old rank. */
function runOf(runs: Int32Array, count: number, old: number) {
  let lo = 0,
    hi = count - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1,
      from = runs[mid * 3]
    if (old < from) hi = mid - 1
    else if (old >= from + runs[mid * 3 + 2]) lo = mid + 1
    else return runs[mid * 3 + 1] + old - from
  }
  return -1
}

/** A table that copies within itself: every typed array. */
type Compactable = { copyWithin(target: number, start: number, end: number): unknown }

/** `table`, `stride` entries a rank, compacted in place by `r`'s runs: the entries of the ranks that
 *  stay at their new ranks, those past `r.kept` left as they were — the caller's count says. */
export function compactRuns(table: Compactable, r: Renumbering, stride = 1) {
  const { runs, runCount } = r
  for (let k = 0; k < runCount; k++) {
    const from = runs[k * 3],
      to = runs[k * 3 + 1],
      length = runs[k * 3 + 2]
    if (from !== to) table.copyWithin(to * stride, from * stride, (from + length) * stride)
  }
}

/** A table that copies within itself and fills: every typed array. */
type Fillable = Compactable & { fill(value: number, start?: number, end?: number): unknown }

/** `table`, `stride` entries a rank for the first `held` ranks, compacted in place by `r`'s runs,
 *  the entries the ranks let go leave past those that stay set `empty`: a table sized past its
 *  ranks, whose room past them reads as no rank's. */
export function compactHeld(table: Fillable, r: Renumbering, held: number, stride = 1, empty = 0) {
  compactRuns(table, r, stride)
  table.fill(empty, keptBefore(r, held) * stride, held * stride)
}

/** `list`, an entry a rank, compacted in place: the entries of the ranks that stay, in order. */
export function compactList<T>(list: T[], r: Renumbering) {
  let kept = 0
  for (let old = 0; old < list.length; old++) if (r.of(old) >= 0) list[kept++] = list[old]
  list.length = kept
}

/** `ranks`, `count` of them, each renumbered in place by `r`, those let go dropped: an increasing
 *  list stays increasing. `beside`, an entry a rank of theirs — a record list beside its packed
 *  ranks —, follows them, cut to the entries that stay. Returns how many stay. */
export function renumberRanks(
  ranks: { [k: number]: number; length: number },
  r: Renumbering,
  count = ranks.length,
  beside?: unknown[],
) {
  let kept = 0
  for (let k = 0; k < count; k++) {
    const now = r.of(ranks[k])
    if (now < 0) continue
    if (beside) beside[kept] = beside[k]
    ranks[kept++] = now
  }
  if (beside) beside.length = kept
  return kept
}

/** The first `count` of `ranks` that `r` keeps, as they are, in their order, where it lets one go:
 *  the list a difference lets the others leave by, as any rank leaves it
 *  (`../../geometry/cut/adoption/publicationRanks.ts`); none where it keeps them all. */
export function keptRanks(ranks: ArrayLike<number>, count: number, r: Renumbering) {
  const kept: number[] = []
  for (let k = 0; k < count; k++) if (r.of(ranks[k]) >= 0) kept.push(ranks[k])
  return kept.length < count ? kept : undefined
}

/** `r` over the first `room` ranks: the runs a table of that room holds — a rank joined past it
 *  holds no entry there yet. */
export const runsWithin = (r: Renumbering, room: number) =>
  renumberingOf(Math.min(r.before, room), (old) => r.of(old) >= 0)

/** How many of the ranks below `n` stay: the count, after `r`, of a table that held the first `n`. */
export function keptBefore(r: Renumbering, n: number) {
  const { runs, runCount } = r
  let kept = 0
  for (let k = 0; k < runCount && runs[k * 3] < n; k++)
    kept += Math.min(runs[k * 3 + 2], n - runs[k * 3])
  return kept
}

/** `map`, keyed by rank, its keys renumbered by `r`, those let go dropped. */
export function renumberKeys<V>(map: Map<number, V>, r: Renumbering) {
  const entries = [...map]
  map.clear()
  for (const [old, value] of entries) {
    const now = r.of(old)
    if (now >= 0) map.set(now, value)
  }
}

/** `ints`, a sparse table keyed by rank, its keys renumbered by `r`, those let go dropped. */
export function renumberSparse(
  ints: {
    forEach(visit: (key: number, value: number) => void): void
    clear(): void
    set(key: number, value: number): unknown
  },
  r: Renumbering,
) {
  const held: number[] = []
  ints.forEach((key, value) => void held.push(key, value))
  ints.clear()
  for (let k = 0; k < held.length; k += 2) {
    const now = r.of(held[k])
    if (now >= 0) ints.set(now, held[k + 1])
  }
}

/** `marks`, ranks marked since they were last taken (`createChangedRuns`), marked again at their new
 *  ranks, those let go dropped. */
export function renumberMarks(
  marks: { take(): ArrayLike<number>; mark(rank: number): void },
  r: Renumbering,
) {
  const marked = Array.from(marks.take())
  for (const old of marked) {
    const now = r.of(old)
    if (now >= 0) marks.mark(now)
  }
}

/** The runs of `r` copied from GPU table `from` into `to`, `strideBytes` a rank, the table at byte
 *  `at` of both — a section of a buffer of several —: `to`'s rank `n` holds what `from`'s rank
 *  renumbered to `n` held. */
export function copyRuns(
  encoder: Pick<GPUCommandEncoder, 'copyBufferToBuffer'>,
  from: GPUBuffer,
  to: GPUBuffer,
  r: Renumbering,
  strideBytes: number,
  at = 0,
) {
  const { runs, runCount } = r
  for (let k = 0; k < runCount; k++) {
    const bytes = runs[k * 3 + 2] * strideBytes
    if (bytes)
      encoder.copyBufferToBuffer(
        from,
        at + runs[k * 3] * strideBytes,
        to,
        at + runs[k * 3 + 1] * strideBytes,
        bytes,
      )
  }
}

/** What a table that names ranks does at a compaction: renumbered by `map`, before any root joins. */
export type Renumber = (map: RankMap) => void

const holders = new WeakMap<object, Map<string, Renumber>>()

/** `renumber` follows every compaction of the session whose layout is `owner`, under `name`: one a
 *  name, a later one replacing it — the table made again at a growth or a new device. */
export function holdRanks(owner: object, name: string, renumber: Renumber) {
  let held = holders.get(owner)
  if (!held) holders.set(owner, (held = new Map()))
  held.set(name, renumber)
}

/** Every table that holds `owner`'s ranks follows `map`, in the order they first held them. */
export function renumberHeld(owner: object, map: RankMap) {
  for (const renumber of holders.get(owner)?.values() ?? []) renumber(map)
}

/** The names of the tables that hold `owner`'s ranks. */
export const ranksHeldBy = (owner: object) => [...(holders.get(owner)?.keys() ?? [])]
