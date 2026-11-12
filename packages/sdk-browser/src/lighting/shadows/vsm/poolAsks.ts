/**
 * WHAT THE POOL'S FEEDBACK LAST SAID OF ONE VIEW'S ASKS (`VsmCacheManager.readPoolFeedback`). The
 * free count a feedback reads is the pool less the pages ITS plan asked — the keep rule takes out of
 * the free list only the pages requested in that frame (`pmKeepPage`) —, so each view's plan
 * measures its own asks: views drawn in turn, a planar reflection's plan, a capture's. The band is
 * kept per view: one view asking less is no change of another's asks. Made when the view is first
 * seen, refilled in place by each of its feedbacks, gone with the view.
 */
import { VSM_PRESSURE_MARGIN } from './constants.ts'

export interface VsmViewAsks {
  /** The plan stamp its last feedback landed at (`VsmCacheManager.frameStamp`). */
  frame: number
  /** The bias where its asks take a margin under the pool's load, from its last feedback. */
  target: number
  /** Whether its last feedback lets the bias fall: its asks under that margin, and a margin less
   *  than at its last overflow (`asksLess`). */
  lets: boolean
  /** Its last overflow: the bias its frame was drawn at (NaN once forgotten) and the share of the
   *  pool it asked there; then the share first measured since at the bias its frames are drawn at. */
  edgeBias: number
  edgeShare: number
  laterBias: number
  later: number
}

/** A view seen, of which no feedback has said anything yet: it holds nothing. */
export const vsmViewAsks = (): VsmViewAsks => ({
  ...{ frame: 0, target: 0, lets: true },
  ...{ edgeBias: Number.NaN, edgeShare: 0, laterBias: Number.NaN, later: 0 },
})

/** The view's frame drawn at `bias` asked `share` of the pool, past its load. */
export function noteOverflow(asks: VsmViewAsks, share: number, bias: number) {
  asks.lets = false
  asks.edgeBias = bias
  asks.edgeShare = share
  asks.laterBias = Number.NaN
}

/** Whether the view, drawn at `bias`, asks the share `share` of the pool a margin less than when it
 *  last overflowed — it did not, or its asks moved: a real change, which forgets the overflow. Two
 *  shares of this one view measured at one bias are compared, never one carried to another by a
 *  model: the overflow's own at its bias, else the first measured at this bias since it. */
export function asksLess(asks: VsmViewAsks, share: number, bias: number) {
  if (Number.isNaN(asks.edgeBias)) return true
  if (bias !== asks.edgeBias && bias !== asks.laterBias) {
    asks.laterBias = bias
    asks.later = share
  }
  const was = bias === asks.edgeBias ? asks.edgeShare : asks.later
  if (share > Math.fround(was * (1 - VSM_PRESSURE_MARGIN))) return false
  asks.edgeBias = Number.NaN
  return true
}
