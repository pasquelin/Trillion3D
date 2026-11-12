/**
 * WHAT THE POOL'S FEEDBACK LAST SAID OF ONE VIEW'S ASKS (`VsmCacheManager.readPoolFeedback`). The
 * free count a feedback reads is the pool less the pages ITS plan asked — the keep rule takes out of
 * the free list only the pages requested in that frame (`pmKeepPage`) —, so each view's plan
 * measures its own asks: views drawn in turn, a planar reflection's plan, a capture's. The band is
 * kept per view: one view asking less is no change of another's asks. Made when the view is first
 * seen, refilled in place by each of its feedbacks, gone with the view.
 */
import { VSM_PRESSURE_MARGIN } from './constants.ts'

/** No bias, and no share: a bias is 0 or more, and so is a share of the pool, whose free pages
 *  are at most its own. */
const NONE = -1

export interface VsmViewAsks {
  /** The plan stamp its last feedback landed at (`VsmCacheManager.frameStamp`). */
  frame: number
  /** The least bias a fall may take for this view, never NaN: while its last overflow holds, the
   *  bias that overflow raised the bias to — the least of it and the overflow's own target —, where
   *  its frames were drawn next; else the bias where its last feedback's asks take a margin under the
   *  pool's load (its target), at or over the bias it was measured at where they sit past that
   *  margin. */
  need: number
  /** Its last overflow: the bias its frame was drawn at (`NONE` once forgotten) and the share of
   *  the pool it asked there; then the share first measured at `need` since (`NONE` before one). */
  edgeBias: number
  edgeShare: number
  needShare: number
}

/** A view seen, of which no feedback has said anything yet: it needs nothing. */
export const vsmViewAsks = (): VsmViewAsks => ({
  ...{ frame: 0, need: 0 },
  ...{ edgeBias: NONE, edgeShare: 0, needShare: NONE },
})

/** The view's frame drawn at `bias` asked `share` of the pool, past its load, and the bias was
 *  raised to `need` for it — or stood over it, `need` then the overflow's own target. */
export function noteOverflow(asks: VsmViewAsks, share: number, bias: number, need: number) {
  asks.edgeBias = bias
  asks.edgeShare = share
  asks.need = need
  asks.needShare = NONE
}

/** The view's last overflow forgotten: a demand anew. */
export function forgetOverflow(asks: VsmViewAsks) {
  asks.edgeBias = NONE
}

/** The view's frame drawn at `bias` asked `share` of the pool, under its load, which its asks take
 *  a margin under at `target`. While its last overflow holds, it needs the bias that overflow
 *  raised the bias to, until it asks a margin less than measured before at one bias (`asksLess`):
 *  a real change, which forgets the overflow. With none, it needs its target. */
export function noteFit(asks: VsmViewAsks, share: number, bias: number, target: number) {
  if (asks.edgeBias !== NONE) {
    // The first share measured at its need since the overflow is the reference there.
    if (bias === asks.need && asks.needShare === NONE) asks.needShare = share
    if (!asksLess(asks, share, bias)) return
  }
  forgetOverflow(asks)
  asks.need = target
}

/** Whether the view, drawn at `bias`, asks the share `share` of the pool a margin less than it was
 *  measured asking at that bias since its last overflow: the overflow's own share at its bias, the
 *  reference at its need. Two shares of this one view measured at one bias are compared, never one
 *  carried to another by a model; at any other bias nothing is said. */
function asksLess(asks: VsmViewAsks, share: number, bias: number) {
  const was = bias === asks.edgeBias ? asks.edgeShare : bias === asks.need ? asks.needShare : NONE
  return was !== NONE && share <= Math.fround(was * (1 - VSM_PRESSURE_MARGIN))
}
