import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { FRAME_COUNTERS } from './floorWgsl.ts'

/**
 * THE ROWS THE CAMERA'S CUT ASKS FOR AND NEVER DRAWS (`../asking.ts`): a placement parked while it
 * waits on its hand-over enters queue 0 behind the roots from the host's short list in `work`
 * (`openAsked`, `cutView.askCount`), its root node beside it — its root word stays
 * empty, so every other descent, the shadows', the imprints', the rays', never meets it. Its entries
 * carry `ASK_ROW` on their placement word down the levels (`askTag`): its leaves ask their pages, and
 * none of them is a candidate, held for the post pass or drawn (`levelWgsl.ts`, `askingRow`). An
 * empty list costs the descent one compare.
 */

/** @internal The tag on the placement word of a descent entry whose placement waits on its hand-over: past
 *  every placement index, which never reaches it. Read by askingRows.test.ts. */
export const ASK_ROW = 0x80000000

export const DAG_ASKING_WGSL = wgslBlock(
  'DAG_ASKING_WGSL',
  [],
  `const ASK_ROW:u32=${ASK_ROW}u;
/** Whether the entry the running thread tests reads a placement that waits on its hand-over, and
 *  that entry's node: its root, which its root word does not hold (\`levelStep\`). */
var<private> askingRow:bool;
var<private> askedRoot:u32;
/** The placement of an entry's tagged word, noting whether it waits on its hand-over. */
fn readAsking(tagged:u32)->u32{askingRow=(tagged&ASK_ROW)!=0u;return tagged&~ASK_ROW;}
/** The tag the entries an asking row's level appends carry (\`acceptNode\`). */
fn askTag()->u32{return select(0u,ASK_ROW,askingRow);}
/** Queue 0's entry \`at\`, the \`k\`-th row waiting on its hand-over: its root node to be tested, its
 *  placement tagged, as the host wrote them in \`work\` behind the frame counters
 *  (\`dagWorkLayout\`, \`asking\`); none past the list or the descent array. */
fn openAsked(at:u32,k:u32){
 if(k>=cutView.askCount||at>=queueEntries()){return;}
 let pair=counterBase()+${FRAME_COUNTERS}u+2u*k;
 putEntry(at,atomicLoad(&work[pair+1u])|ENTRY_TEST,atomicLoad(&work[pair])|ASK_ROW);
}
`,
)
