import { wgslBlock, wgslFn } from '../../../../../math/src/wgsl/decl.ts'
import { NO_INDEX } from '../../../../../math/src/wgsl/constants.ts'
import {
  ACTOR_ROW,
  CELL_DRAW,
  LINK_HEADER,
  LINK_HEADER_AT,
  LINK_WORDS,
} from '../worlds/worldLinks.ts'
import { DAG_COLD_AT_WGSL } from './bindings.ts'

/** The header word `at` (`LINK_HEADER_AT`) behind the links a function's `links` starts. */
const header = (at: number) => `coldAt(links-${LINK_HEADER - at}u)`

/**
 * THE ONE VERDICT OF THE WORLD'S SWITCH on a placement, from the words it reads: whether a
 * placement draws, given its link's cell word `h` (`NO_INDEX` for none, `ACTOR_ROW` set for a cell's
 * actor and its rows), the word of that cell in its instance — `cellWord`, zero without a cell or an
 * instance packed — and the word of its file — `fileWord`, zero without one (`CELL_DRAW`). An
 * actor and its rows draw while its cell draws it; any other while its file or its HLOD 0
 * cell draws its placements. The descent gates a placement by it (`worldCovers`, the cut's cold
 * words), and the blend pass its items (`../../../blend/verdict/verdictWgsl.ts`, `cellDraws`, the
 * frame's words); the host's twin is `placementDraws` (`../worlds/worldLinks.ts`).
 */
export const linkDrawsWgsl = wgslFn(
  'linkDraws',
  [NO_INDEX],
  `fn linkDraws(h:u32,cellWord:u32,fileWord:u32)->bool{
 if(h!=NO_INDEX&&(h&${ACTOR_ROW}u)!=0u){return (cellWord&${CELL_DRAW.hlod}u)!=0u;}
 return ((cellWord|fileWord)&${CELL_DRAW.placements}u)!=0u;
}`,
)

/** The cell's word and whether a placement opens nothing. */
const worldCoversWgsl = (links: string) =>
  `/** The word of HLOD cell \`h\` of instance \`k\` (\`CELL_DRAW\`), behind the links' header. */
fn worldCellState(k:u32,h:u32)->u32{
 let links=${links};
 return coldAt(${header(LINK_HEADER_AT.states)}+k*${header(LINK_HEADER_AT.cells)}+h);
}
/** Whether placement \`w\` opens nothing: neither its file's word — its main cell visible — nor its
 *  HLOD 0 cell's draws its placements; one in neither — a node always loaded — always opens. A
 *  cell's actor and its rows (\`ACTOR_ROW\`) open while its cell draws that actor, never in an
 *  instance not packed. Branched, not selected: a cut without a world
 *  reads no cold word. */
fn worldCovers(w:u32)->bool{
 let links=${links};
 if(links==0u){return false;}
 let link=links+${LINK_WORDS}u*w;
 let h=coldAt(link);
 let f=coldAt(link+2u);
 if(h==NO_INDEX&&f==NO_INDEX){return false;}
 var cellWord=0u;
 if(h!=NO_INDEX){
  let k=coldAt(link+1u);
  if(k!=NO_INDEX){cellWord=worldCellState(k,h&~${ACTOR_ROW}u);}
 }
 var fileWord=0u;
 if(f!=NO_INDEX){fileWord=coldAt(${header(LINK_HEADER_AT.files)}+f);}
 return !linkDraws(h,cellWord,fileWord);
}
`

/**
 * The world's switch in the descent (`../worlds/worldLinks.ts`): per HLOD cell and instance, and
 * per cell file, what the host chose to draw there (`CELL_DRAW`, `../worlds/worldFollow.ts`). A
 * placement neither its file — shown as its main cell — nor its HLOD 0 cell draws opens nothing, nor
 * an actor whose cell does not draw it. Outside the level text, so a descent of another shape reads
 * the same words, and a pass beside the descent the same switch on a resident page's placement
 * (`worldCovers`): the shadow casters
 * (`../../../modules/shadows/pagedShadow/render/renderCandidatesWgsl.ts`), so that what the view does
 * not draw casts nothing.
 *
 * `links` is the WGSL expression of the cold word the placements' links start at, zero for a cut
 * that follows no world: the descent's uniform (`DAG_WORLD_GATE_WGSL`), or a pass's own. Its
 * variants share one name: a program holding two is refused. Its host binds the cut's cold words
 * as `cold`, read through `coldAt`.
 */
export const worldGateWgsl = (links: string) =>
  wgslBlock('worldGateWgsl', [NO_INDEX, linkDrawsWgsl, DAG_COLD_AT_WGSL], worldCoversWgsl(links))

/** The descent's gate, the links' first word on its uniform (`../viewLayout.ts`, `worldLinks`). */
export const DAG_WORLD_GATE_WGSL = worldGateWgsl('cutView.worldLinks')
