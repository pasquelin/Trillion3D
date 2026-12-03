import { clamp } from '../../../../math/src/scalar/reals.ts'

/**
 * Readout header, in words, in front of each of its two halves.
 *
 * The first four are the usual — count, trunk reject, reached level, flags. The next
 * two carry the TRIANGLE TOTALS, which only the GPU sums where the verdict is spoken, in
 * `dagWanted`: what the cut rule draws, and its blended share. The last two count the occlusion: the
 * items the previous image's pyramid hid, held for the post pass, and those the post pass's pyramid
 * hid for good (`shader/occlusionWgsl.ts`).
 *
 * That is the condition for the readout to one day stop carrying LISTS: a total
 * held by the GPU survives the disappearance of the list it was the sum of.
 */
export const SELECTION_HEADER_WORDS = 8

/** Words of the drawn list's header past its count: what the cut asked of its lists, the most one
 *  pass asked of each — the nodes it opened, the candidate clusters, the clusters drawn
 *  (`shader/finishWgsl.ts`, `lists/listFeedback.ts`). Its other words are padding. */
export const PEAK_NODES = 1,
  PEAK_CANDIDATES = 2,
  PEAK_VISIBLE = 3

/** Words of a list of `ranks` ranks in `out` or a copy of it: its header, then its ranks. */
export const listWords = (ranks: number) => SELECTION_HEADER_WORDS + ranks

/** Word of `out` where the requests' priorities lie, behind the drawn list and in what the frame
 *  copies: one word a request, at its rank of the first list (`priorityAt` of
 *  `shader/snapshotWgsl.ts`, `request/request.ts`). */
export const priorityWord = (listCap: number) => 2 * listWords(listCap)

/** Word of `out` where the requests' page counts lie, behind their priorities and in what the frame
 *  copies: one word a request, at its rank of the first list — its pages are the `count` packed
 *  pages from the one the first list names (`countAt` of `shader/snapshotWgsl.ts`). */
export const countWord = (listCap: number) => priorityWord(listCap) + listCap

/** Words of `out` the frame copies: every list up to the page counts' end. */
export const copiedWords = (listCap: number) => countWord(listCap) + listCap

/** The ranks being sorted, held from one readback to the next. */
let sorting = new Uint32Array(0)

/** A buffer of `count` ranks, the one the readbacks share, grown when it is short. */
function sortingRun(count: number) {
  if (sorting.length < count) sorting = new Uint32Array(Math.max(count, 2 * sorting.length))
  return sorting.subarray(0, count)
}

/** Past this many ranks a radix sort beats the native one. */
const RADIX_FROM = 5000
const DIGIT_BITS = 11
const DIGITS = 1 << DIGIT_BITS
const PASSES = 3

/** The second buffer of the radix sort and its three digit histograms, held like `sorting`. */
let spare = new Uint32Array(0)
const histograms = new Uint32Array(PASSES * DIGITS)

/** The first `n` ranks of `run` sorted as integers by three passes of eleven bits, least
 *  significant first: a pass whose digit is the same for every rank is skipped. Returns the buffer
 *  that holds the result in its first `n` words, `run` or the spare, so no pass copies back. */
function radixSorted(run: Uint32Array, n: number) {
  if (spare.length < n) spare = new Uint32Array(Math.max(n, 2 * spare.length))
  histograms.fill(0)
  for (let i = 0; i < n; i++) {
    const v = run[i]
    histograms[v & (DIGITS - 1)]++
    histograms[DIGITS + ((v >>> DIGIT_BITS) & (DIGITS - 1))]++
    histograms[2 * DIGITS + (v >>> (2 * DIGIT_BITS))]++
  }
  let from: Uint32Array = run,
    to: Uint32Array = spare
  for (let pass = 0; pass < PASSES; pass++) {
    const at = pass * DIGITS,
      shift = pass * DIGIT_BITS
    if (histograms[at + ((from[0] >>> shift) & (DIGITS - 1))] === n) continue
    let sum = 0
    for (let d = 0; d < DIGITS; d++) {
      const c = histograms[at + d]
      histograms[at + d] = sum
      sum += c
    }
    for (let i = 0; i < n; i++) {
      const v = from[i]
      to[histograms[at + ((v >>> shift) & (DIGITS - 1))]++] = v
    }
    const swap = from
    from = to
    to = swap
  }
  return from
}

/** The buffer that holds the first `n` ranks of `run` in increasing order in its first `n` words:
 *  `run` itself under two ranks; `run` sorted in place by the native sort when it holds `n` ranks
 *  exactly and the native sort is the faster; else the radix sort's result — the native sort of a
 *  part of `run` would need a view of it, a new object. */
function sortedRun(run: Uint32Array, n: number) {
  if (n < 2) return run
  if (n < RADIX_FROM && n === run.length) return run.sort()
  return radixSorted(run, n)
}

/** `run` sorted as integers, copied into `into`, cut to its length. */
function sortedInto(run: Uint32Array, into: number[]) {
  const n = run.length,
    sorted = sortedRun(run, n)
  for (let i = 0; i < n; i++) into[i] = sorted[i]
  into.length = n
  return into
}

/** The first `count` ranks of `list` rewritten in increasing order, in place: no list is made. */
export function sortCounted(list: Uint32Array, count: number) {
  const sorted = sortedRun(list, count)
  if (sorted !== list) for (let i = 0; i < count; i++) list[i] = sorted[i]
}

/** A list the GPU wrote behind a header at word `at`: its count, bounded by the `ranks` it holds —
 *  the kernel counts past them (`shader/finishWgsl.ts`) — and by what the readback holds, then its
 *  ranks, copied into `into` in increasing order. The cut writes the drawn pages in the order its
 *  threads won the lists, which differs from one image to the next though the cut does not; the
 *  host's lists compare their sequences (`../cut/adoption/delta.ts`), so the order it hands them
 *  is the pages' own. */
export function readSortedList(ints: Uint32Array, at: number, into: number[], ranks: number) {
  const count = clamp(ints.length - at - SELECTION_HEADER_WORDS, 0, Math.min(ints[at] ?? 0, ranks))
  const start = at + SELECTION_HEADER_WORDS
  const run = sortingRun(count)
  // Word by word: no view of the readback is made.
  for (let k = 0; k < count; k++) run[k] = ints[start + k]!
  return sortedInto(run, into)
}
