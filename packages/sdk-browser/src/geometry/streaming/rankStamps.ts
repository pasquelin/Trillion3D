import type { Ints } from '../../wasm/arenaInts.ts'

/** The last stamp a pass takes: after it the stamps are zeroed and the passes count from 1 again —
 *  the kernel's rule (`page-codec-wasm/src/ranks.rs`, `RankPass::pass`). */
const LAST_PASS = 0xfffffffe

/** The stamp of the pass after `pass`, the retained ranks' (`./hostRanks.ts`): after `LAST_PASS`,
 *  `passes` and `closed` zeroed and 1 again, so that a stamp an earlier pass left hides no rank. */
export function nextPass(pass: number, passes: Ints, closed: Ints) {
  if (pass < LAST_PASS) return pass + 1
  passes.view.fill(0)
  closed.view.fill(0)
  return 1
}
