import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { NO_INDEX } from '../../../../../math/src/wgsl/constants.ts'

/**
 * THE WORDS OF `work` A LEVEL READS ONCE. A level's thread (`levelStep`, `levelWgsl.ts`) asked the
 * running pass (`cutPass`) at every box it judged and every node it appended, and where the level it
 * fills starts (`queueAfter` of its own slot) at every append: device atomics, each a round trip to
 * memory on the thread's path, two to four a child. No kernel of a level writes them — the pass is
 * stored by the passes' openings alone (`resetCounters`, `dagPostPrepare`), and a level's own slot by
 * the level before it, the level reading it resetting another (`levelStep`) —, so the thread holds
 * them once, past its guard, and every read after gives the bits the atomic would. Every other kernel
 * holds none (`NO_INDEX`) and reads them as before. Every descent built from the shared fragments
 * holds them: the camera's cut, the shadows', the imprints'.
 */
export const DAG_HELD_WORDS_WGSL = wgslBlock(
  'DAG_HELD_WORDS_WGSL',
  [NO_INDEX],
  `/** The running pass, held by a level's thread (\`NO_INDEX\` elsewhere). */
var<private> heldPass:u32=NO_INDEX;
/** The slot a level's thread fills, and where its entries start (\`queueAfter\` of the slot before
 *  it), held with the pass. */
var<private> heldDst:u32=NO_INDEX;
var<private> heldAfter:u32=NO_INDEX;
`,
)
