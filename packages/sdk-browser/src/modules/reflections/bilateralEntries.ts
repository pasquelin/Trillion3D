import { REFLECTION_SIDE } from '../../lighting/reflections/constants.ts'

/** What the pixel `own` at `coord` of the surface `layer` reflects (`BilateralSeen`, its value `seen`):
 *  over a resolve tile, the ray it traces from its history where it holds one, with the environment through its lobes
 *  and the share of each lobe the ray answers (`bilateralSeen`); over a clear tile, the environment alone for the front surface, nothing for the opaque one (`bilateralField`). */
const SEEN = {
  resolve: (layer: number) => `let seen=bilateralSeen(coord,own,${layer}u);`,
  clear: (layer: number) => `let seen=bilateralField(own,${layer}u);`,
} as const

/** What a surface writes of what it reflects, before the resolve weighs it, under the image's pre-exposure (\`preExposed\`: the target's half floats and the
 *  front's shared exponent clip no bright light of the environment, a ray's own being held to the halves' range as its history was packed, before the pre-exposure,
 *  `texelWords`; their readers take it out): the opaque one into the reflection target the resolve reads —
 *  layer 0 the rays' answer, the radiance of the lobe the ray serves (a bare pixel's base lobe by its share, a coated pixel's coat whole), with the base lobe's share in its alpha, or, flagged
 *  where it left its base lobe to the rough light (`REFLECTION_PROBES_LEFT`: no ray traced for it, or none for the base lobe), the ray's answer for the coat alone;
 *  layer 1 the share of the coat's lobe the rays leave to the rough light, in its alpha, written only where the surface has a coat
 *  (the resolve reads it under `hasCoat`, nothing else reads it). The rough light itself, the environment through the base lobe, is not stored: the
 *  resolve samples the sky's cube where it blends it (`resolvedReflectionRough`), for the pixels that leave a share to it alone;
 *  the front one where the forward fragments read it, each lobe's ray and environment blended by its share (`bilateralBlended`). */
const WRITE = [
  `let entirely=bilateralProbesLeft||!(seen.share.x>0.0);
  textureStore(reflectionOut,coord,0,vec4f(preExposed(seen.ray*(seen.share.x+seen.share.y)),select(seen.share.x,REFLECTION_PROBES_LEFT,entirely)));
  if(hasCoat()){textureStore(reflectionOut,coord,1,vec4f(0.0,0.0,0.0,1.0-seen.share.y));}`,
  `let blended=bilateralBlended(seen);
  textureStore(frontOut,coord,vec4u(frontPack(preExposed(blended.base)),frontPack(preExposed(blended.coat)),bitcast<u32>(reflectionFrontDepth(coord)),0u));`,
] as const

/** What a pixel that reflects nothing leaves behind it: the opaque surface nothing, the front one the front's depth alone (`FRONT_TRACED_FORMAT`'s third word, which a forward
 *  fragment matches its own depth against) over no radiance, so that every pixel of the front layer holds its depth of this image, never an earlier one's. */
const NOT_REFLECTING = [
  '',
  'textureStore(frontOut,coord,vec4u(0u,0u,bitcast<u32>(reflectionFrontDepth(coord)),0u));',
] as const

/** What a surface's last pass reads of its pixel: the opaque one its normal, lobe and flags alone, its depth read only where a filter may run
 *  (`reflectingSurfaceAt`, `bilateralTop`) — nothing it writes reads its point or its view; the front one the whole pixel, the environment
 *  it writes through its lobes reading its point, its view and their decoding (`bilateralEnvironment`). */
const OWN = [
  'let own=reflectingSurfaceAt(coord,flags);',
  'let own=reflectingPixelAt(1u,coord,flags);',
] as const

/** What a kernel does before it reads its pixel: the clear empties the resolved pixel and the history,
 *  so the accumulation's window and the next image's history read nothing of an earlier image there — each but where its tile's word `t`
 *  says the tile already holds it empty (`REFLECTION_EMPTY_RESOLVED`, `REFLECTION_EMPTY_HISTORY`, `tiles.ts`): the zeros it would write are there. */
const BEFORE = {
  resolve: '',
  clear:
    'if((t&REFLECTION_EMPTY_RESOLVED)==0u){textureStore(resolvedOut,coord,vec4u(0u));}if((t&REFLECTION_EMPTY_HISTORY)==0u){textureStore(historyOut,coord,vec4u(0u));}',
} as const

/** The last pass's entry `name`: the surface `layer` (0 the opaque, 1 the front), over the tiles of
 *  `kind`. */
const bilateralEntry = (
  name: string,
  layer: 0 | 1,
  kind: keyof typeof SEEN,
) => `@compute @workgroup_size(${REFLECTION_SIDE},${REFLECTION_SIDE})
fn ${name}(@builtin(workgroup_id) tile:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_id) local:vec3u){
 let t=reflectionTileOf(tile,groups);
 if(t==REFLECTION_NO_TILE){return;}
 let id=reflectionTileOrigin(t)+local.xy;
 if(any(id>=reflectionViewport())){return;}
 let coord=vec2i(id);
 ${BEFORE[kind]}
 let flags=surfaceFlagsAt(coord);
 if(!surfaceReflects(flags)){${NOT_REFLECTING[layer]}return;}
 ${OWN[layer]}
 ${SEEN[kind](layer)}
 ${WRITE[layer]}
}`

/** The opaque clear: the constants alone, no surface read but the flags. A pixel of a clear tile traces nothing, so it carries no coat (a clear coat always traces,
 *  `reflectionPixelTraces`, and makes its tile a resolve tile, `tiles.ts`) and its lobe is left whole to the rough light (`REFLECTION_PROBES_LEFT`, the answer
 *  `bilateralField` gives the opaque surface), layer 0 alone, which the planar reflections draw over: layer 1, the coat's share, is read by the resolve only under
 *  `hasCoat`, at no pixel of a clear tile, and an earlier image's share left there is read by none. Neither its depth, its normal nor its lobes are read. */
const CLEAR_OPAQUE = `@compute @workgroup_size(${REFLECTION_SIDE},${REFLECTION_SIDE})
fn clearOpaque(@builtin(workgroup_id) tile:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_id) local:vec3u){
 let t=reflectionTileOf(tile,groups);
 if(t==REFLECTION_NO_TILE){return;}
 let id=reflectionTileOrigin(t)+local.xy;
 if(any(id>=reflectionViewport())){return;}
 let coord=vec2i(id);
 ${BEFORE.clear}
 if(!surfaceReflects(surfaceFlagsAt(coord))){return;}
 textureStore(reflectionOut,coord,0,vec4f(0.0,0.0,0.0,REFLECTION_PROBES_LEFT));
}`

/** The last pass's four entries (`REFLECTION_BILATERAL_WGSL`): each surface's over the resolve tiles and its clear over the clear ones. */
export const BILATERAL_ENTRIES = [
  bilateralEntry('bilateralOpaque', 0, 'resolve'),
  CLEAR_OPAQUE,
  bilateralEntry('bilateralFront', 1, 'resolve'),
  bilateralEntry('clearFront', 1, 'clear'),
].join('\n')
