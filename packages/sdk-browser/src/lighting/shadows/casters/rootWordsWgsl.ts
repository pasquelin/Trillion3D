import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { FLOAT32_MAX } from '../../../../../math/src/wgsl/constants.ts'
import { casterReachWgsl } from '../../../geometry/dag/placement/rootReach.ts'
import { LIGHT_GROUPS_WGSL } from '../../lightGroupsWgsl.ts'
import { MOBILITY_CHANNELS_SHIFT } from '../mobilityBits.ts'
import { ROOT_SECTION, ROOT_SECTIONS } from './rowBuffers.ts'

/**
 * What a program reads of the placements' buffer `rootWords`, which it declares (read, or read and
 * written): the one place that knows its sections. `pagedShadowRootWords(w)` is placement `w`'s words;
 * the defaults for a placement the buffer does not hold — past its count, `pagedShadowRootCount` — are no
 * word, no view bits, no distance and a deformation that reaches as far as anything, so that it
 * caps nothing (`pagedShadowBareReach`). `pagedShadowRootRoom` is the room a section holds, its stride.
 * `pagedShadowBareReach` is the reach that grows the bounds of a placement where the offsets do not: the
 * mark's whole reach, held to its deformation's. `pagedShadowRootChannels` reads the word's light groups.
 */
export const ROOT_WORDS_WGSL = wgslBlock(
  'ROOT_WORDS_WGSL',
  [FLOAT32_MAX, casterReachWgsl, LIGHT_GROUPS_WGSL],
  `struct PagedShadowRootWords{word:u32,viewBits:u32,disableSq:f32,deformReach:f32,}
fn pagedShadowRootRoom()->u32{return (arrayLength(&rootWords)-1u)/${ROOT_SECTIONS}u;}
fn pagedShadowRootCount()->u32{return rootWords[arrayLength(&rootWords)-1u];}
/** Placement \`w\`'s words in a buffer of \`count\` placements (\`pagedShadowRootCount\`) in sections of \`room\` (\`pagedShadowRootRoom\`). */
fn pagedShadowRootWordsIn(w:u32,count:u32,room:u32)->PagedShadowRootWords{
 if(w>=count){return PagedShadowRootWords(0u,0u,0.0,FLOAT32_MAX);}
 return PagedShadowRootWords(rootWords[w],rootWords[${ROOT_SECTION.state}u*room+w],bitcast<f32>(rootWords[${ROOT_SECTION.distance}u*room+w]),bitcast<f32>(rootWords[${ROOT_SECTION.reach}u*room+w]));
}
fn pagedShadowRootWords(w:u32)->PagedShadowRootWords{return pagedShadowRootWordsIn(w,pagedShadowRootCount(),pagedShadowRootRoom());}
/** The light groups of a placement's mobility word \`word\`, as a mask: stored there (\`MOBILITY_CHANNELS_SHIFT\`). */
fn pagedShadowRootChannels(word:u32)->u32{return storedToChannels(word>>${MOBILITY_CHANNELS_SHIFT}u);}
fn pagedShadowBareReach(roots:PagedShadowRootWords,whole:f32)->f32{return min(whole,casterReach(roots.deformReach));}
/** Where placement \`w\`'s skin lies this frame and the last, its low corner then its high one, in
 *  its palette's space: an empty box past the count, or where the host wrote none. */
fn pagedShadowRootPosedBox(w:u32)->array<vec3f,2>{
 if(w>=pagedShadowRootCount()){return array<vec3f,2>(vec3f(0.0),vec3f(0.0));}
 let room=pagedShadowRootRoom();
 let at=${ROOT_SECTION.posedLoX}u*room+w;
 return array<vec3f,2>(vec3f(bitcast<f32>(rootWords[at]),bitcast<f32>(rootWords[at+room]),bitcast<f32>(rootWords[at+2u*room])),
  vec3f(bitcast<f32>(rootWords[at+3u*room]),bitcast<f32>(rootWords[at+4u*room]),bitcast<f32>(rootWords[at+5u*room])));
}
/** Whether a posed box bounds anything: its low corner at or below its high one on every axis and
 *  below it on one — the zeros of none do not. */
fn pagedShadowPosedBounds(box:array<vec3f,2>)->bool{return all(box[0]<=box[1])&&any(box[0]<box[1]);}
`,
)
