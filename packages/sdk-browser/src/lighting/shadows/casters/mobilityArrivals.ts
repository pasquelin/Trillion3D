/**
 * THE ARRIVALS THE DIFF'S STATE PER VIEW TELLS (`mobilityState.ts`, `arrivals`): a bit a placement
 * that arrived (`arriveRank`), the words that hold a set bit `lit`, those the buffer the kernel reads
 * does not hold yet `unsent`. An image that runs the state carries the arrivals set when it is
 * encoded (`carryArrivals`), and they are told once its command buffer is submitted
 * (`clearArrivals`): an image dropped unsubmitted told none, the next one reads them still; an
 * arrival marked between an image's encoding and its submit — another image of the same frame
 * planned, the same placement arriving again — is kept for the next.
 */
import type { ChangedRuns } from '../../../geometry/residency/ranges.ts'
import { resized } from '../../../../../math/src/sequence/resized.ts'
import type { MobilityState } from './mobilityState.ts'

/** Whether a placement arrived that the diff's state per view has not run over yet. */
export const hasArrivals = (s: MobilityState) => s.lit.count > 0

/** Calls `visit` with each word `words` lists, in increasing order. */
function markWords(words: ChangedRuns, visit: (word: number) => void) {
  const { count, pairs } = words.runs()
  for (let run = 0; run < count; run++)
    for (let word = pairs[2 * run]; word <= pairs[2 * run + 1]; word++) visit(word)
}

/** Hands `write` the words of `arrivals` the buffer the diff reads does not hold, from word `first`:
 *  those changed since they were last sent, or, `whole` (the buffer was made anew, zero), every word
 *  that holds a set bit. The buffer is then up to date. */
export function sendArrivals(
  s: MobilityState,
  whole: boolean,
  write: (first: number, words: Uint32Array<ArrayBuffer>) => void,
) {
  if (whole) markWords(s.lit, (word) => s.unsent.mark(word))
  const { count, pairs } = s.unsent.runs()
  for (let run = 0; run < count; run++)
    write(pairs[2 * run], s.arrivals.subarray(pairs[2 * run], pairs[2 * run + 1] + 1))
  s.unsent.clear()
}

/** The placements whose arrival the diff's state per view has not told yet marked in `into`: the set
 *  bits of the words `lit` lists, the walk of the diff reads them where they stand
 *  (`castDiffList.ts`). */
export function markArrivals(s: MobilityState, into: ChangedRuns) {
  const { count, pairs } = s.lit.runs()
  for (let run = 0; run < count; run++)
    for (let word = pairs[2 * run]; word <= pairs[2 * run + 1]; word++)
      for (let bits = s.arrivals[word]; bits !== 0; bits &= bits - 1)
        into.mark(word * 32 + 31 - Math.clz32(bits & -bits))
}

/** The image being encoded runs the state per view over the arrivals set now: it carries them, told
 *  when it is submitted (`clearArrivals`). What an earlier image carried is forgotten — one dropped
 *  told none, its arrivals still set and carried again here. */
export function carryArrivals(s: MobilityState) {
  markWords(s.carriedWords, (word) => (s.carried[word] = 0))
  s.carriedWords.clear()
  s.carried = resized(s.carried, s.arrivals.length)
  markWords(s.lit, (word) => {
    s.carried[word] = s.arrivals[word]
    s.carriedWords.mark(word)
  })
}

/** The image that carried the arrivals was submitted (`carryArrivals`): those it carried are told,
 *  the words that held them sent as they now stand (zero, once sent, but for an arrival marked
 *  since, which is kept). */
export function clearArrivals(s: MobilityState) {
  if (!s.carriedWords.count) return
  markWords(s.carriedWords, (word) => {
    s.arrivals[word] &= ~s.carried[word]
    s.carried[word] = 0
    s.unsent.mark(word)
  })
  s.carriedWords.clear()
  const lit = s.lit.take()
  for (let k = 0; k < lit.length; k++) if (s.arrivals[lit[k]]) s.lit.mark(lit[k])
}
