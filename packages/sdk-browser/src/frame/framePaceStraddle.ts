// A LOOP ON TIME AT EVERY REFRESH WHOSE IMAGES END ON EITHER SIDE OF IT (`framePace.ts`): its images
// go with their frames, each shown as its work ends. Where that work, read on average, ends within
// the refresh and, read high, past it, some images end within it and some past it — the later never
// seen behind the next, two shown by one refresh. Timed one image in twelve once it drew at every
// refresh for the sample time, on a ring of its own (`steady`: the pace's costs and every judgement
// on them stay as they were), it is shown a refresh later at its slot, every image at that delay,
// and those costs become the pace's.
// One whose images all end within the refresh, or all past it, keeps the delay its work gives them.
import { holds } from './framePaceLaw.ts'
import { clearRing, measure, spansSample } from './framePaceWindow.ts'
import type { FramePace } from './framePace.ts'

/** The loop on time at every refresh of `period` ms, slotted and alone, shown a refresh later
 *  (`late`) where its images straddle the refresh: its costs as read on their own ring once they
 *  span the sample time (`even`) hold no image at delay 1 read high, all of them read on average
 *  (`holds`, no margin), each shown at the display's refresh after its tick (`vsync`). */
export function straddles(p: FramePace, period: number, vsync: number) {
  const { steady, even } = p
  if (!(p.slotted && p.alone) || !steady.count || !spansSample(steady)) return
  measure(steady, 0, even)
  if (holds(p, even, period, true, true, vsync)) return
  even.gpu = even.gpuMean
  even.cpu = even.cpuMean
  if (!holds(p, even, period, true, true, vsync)) return
  p.late = true
  // The costs it was judged on are the pace's from now: none its earlier paced frames left is read.
  const { costs } = p
  p.costs = steady
  p.steady = costs
  clearRing(costs)
}
