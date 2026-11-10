import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { FLOAT32_MAX } from '../../../../../math/src/wgsl/constants.ts'
import { casterReachWgsl } from '../../../deformation/halfFloat.ts'
import { LIGHTING_CHANNELS_WGSL } from '../../lightingChannelsWgsl.ts'
import { MOBILITY_CHANNELS_SHIFT } from '../mobilityBits.ts'

/** The sections of the placements' buffer (`rootWords.ts`), a word a placement each, in the order
 *  they lie: the mobility words, the instances' state per view (`castDiffWgsl.ts`,
 *  `castInstanceState`), the squares of the offsets' distances and the reach of the deformations.
 *  Each holds the room the buffer was made with, past the placements; their count is the word
 *  after them, as the reference's scene buffers are sized apart from the primitives they hold. */
export const ROOT_SECTION = { word: 0, state: 1, distance: 2, reach: 3 } as const
// The word section lies first: a placement's word is `rootWords[w]`.
const ROOT_SECTIONS = Object.keys(ROOT_SECTION).length

/** The words of a buffer with room for `room` placements: their sections, then their count. */
export const rootWordsLength = (room: number) => ROOT_SECTIONS * room + 1

/**
 * What a program reads of the placements' buffer `rootWords`, which it declares (read, or read and
 * written): the one place that knows its sections. `vsmRootWords(w)` is placement `w`'s words;
 * the defaults for a placement the buffer does not hold — past its count, `vsmRootCount` — are no
 * word, no view bits, no distance and a deformation that reaches as far as anything, so that it
 * caps nothing (`vsmBareReach`). `vsmRootRoom` is the room a section holds, its stride.
 * `vsmBareReach` is the reach that grows the bounds of a placement where the offsets do not: the
 * mark's whole reach, held to its deformation's. `vsmRootChannels` reads the word's lighting channels.
 */
export const ROOT_WORDS_WGSL = wgslBlock(
  'ROOT_WORDS_WGSL',
  [FLOAT32_MAX, casterReachWgsl, LIGHTING_CHANNELS_WGSL],
  `struct VsmRootWords{word:u32,viewBits:u32,disableSq:f32,deformReach:f32,}
fn vsmRootRoom()->u32{return (arrayLength(&rootWords)-1u)/${ROOT_SECTIONS}u;}
fn vsmRootCount()->u32{return rootWords[arrayLength(&rootWords)-1u];}
/** Placement \`w\`'s words in a buffer of \`count\` placements (\`vsmRootCount\`) in sections of \`room\` (\`vsmRootRoom\`). */
fn vsmRootWordsIn(w:u32,count:u32,room:u32)->VsmRootWords{
 if(w>=count){return VsmRootWords(0u,0u,0.0,FLOAT32_MAX);}
 return VsmRootWords(rootWords[w],rootWords[${ROOT_SECTION.state}u*room+w],bitcast<f32>(rootWords[${ROOT_SECTION.distance}u*room+w]),bitcast<f32>(rootWords[${ROOT_SECTION.reach}u*room+w]));
}
fn vsmRootWords(w:u32)->VsmRootWords{return vsmRootWordsIn(w,vsmRootCount(),vsmRootRoom());}
/** The lighting channels of a placement's mobility word \`word\`, as a mask: stored there (\`MOBILITY_CHANNELS_SHIFT\`). */
fn vsmRootChannels(word:u32)->u32{return storedToChannels(word>>${MOBILITY_CHANNELS_SHIFT}u);}
fn vsmBareReach(roots:VsmRootWords,whole:f32)->f32{return min(whole,casterReach(roots.deformReach));}
`,
)
