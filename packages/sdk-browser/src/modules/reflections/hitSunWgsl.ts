import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { screenEdgeVignette } from '../../../../math/src/wgsl/projection.ts'
import { INVERSE_PI } from '../../../../math/src/wgsl/constants.ts'
import { hasLightPatternWgsl } from '../../lighting/lightPattern/readWgsl.ts'
import { TRACED_MATERIAL_WORD_WGSL } from '../../lighting/rays/sceneTrace/materialWord.ts'
import {
  TRACED_MATERIAL_AT,
  TRACED_MATERIAL_FLAGS,
} from '../../lighting/rays/sceneTrace/materialWords.ts'
import { declaredLightWgsl } from '../../lighting/direct/lightLoopWgsl.ts'
import { lightStrengthWgsl } from '../../lighting/direct/lightStrengthWgsl.ts'

/** The marks of a hit's first word in the hits' buffer (`reflectionHitOwnLight`): the sun lights it, under the hit shading's own marks; and it says whether something hides the sun, over
 *  the steps of the walk. The first alone: the hits around say it (`reflectionHitSunShare`). */
export const REFLECTION_HIT_SUN = 0x20000000
export const REFLECTION_HIT_SUN_KNOWN = 0x1000
/** The shift in that word of the base colour of such a hit, sixteen bits (`reflectionColourPack`), none where the average albedo stands for it: over the marks. */
const COLOUR_SHIFT = 13
/** The bits of that word a hit no imprint lights has written: its base colour and the sun's marks. */
export const REFLECTION_HIT_OWN =
  REFLECTION_HIT_SUN | REFLECTION_HIT_SUN_KNOWN | (0xffff << COLOUR_SHIFT)

/** The last bits of the distance of a hit that say the image its ray to the sun was cast in (`reflectionSunStamp`). */
const STAMP_MASK = 0x3f
/** How far the answers of the texels that cast are sought, in casts each way (`reflectionHitSunShare`). */
const FARTHEST_CASTS = 3
/** The grid texels from one that casts a ray to the sun to the next, each way: the walk of such a ray costs a mirror ray's. */
const CAST_SIDE = 4
/** How far from a hit's own distance, over it, an answer's may be. */
const FARTHEST_DEPTH = 0.2
/** How many times the least size an object holds an imprint at the sun is sought under: just over that size an imprint is a few texels wide, and gives many hits no light. */
const SUN_MARGIN = 2

/**
 * THE LIGHT OF ITS OWN OF A HIT NO IMPRINT LIGHTS: an object too small on the screen to hold an imprint — a pebble, a blade of grass far from the eye — would show the sky's light alone
 * (`reflectionUncardedLight`), a sunlit ground covered with them almost black. The trace of the rays (`traceSceneHit`), for the hits on such objects the screen does not show
 * (`reflectionHitOwnLight`), keeps their base colour — none where a map, a graph or the vertices colour them, which no ray reads: the average albedo then stands for it — and whether a shadow ray reaches the forward
 * sun (`directLights.forwardRank`), none cast where the face turns away, one grid texel in sixteen casting for those around; the answer (`traceScene`) lights them by both (`reflectionHitOwn`) where no imprint did. The other hits cost
 * the size test. The program that lists it lists the scene trace, the light of a ray (`reflectionOnScreen`), the reflection's view and the lights.
 */
export const REFLECTION_HIT_SUN_WGSL = wgslBlock(
  'REFLECTION_HIT_SUN_WGSL',
  [
    INVERSE_PI,
    TRACED_MATERIAL_WORD_WGSL,
    hasLightPatternWgsl,
    screenEdgeVignette,
    lightStrengthWgsl('reflectionView.radiance.z'),
    declaredLightWgsl({}, { term: 'bareIrradiance' }),
  ],
  `const REFLECTION_SUN_MARGIN:f32=${SUN_MARGIN}.0;
const REFLECTION_SUN_LIT:u32=${REFLECTION_HIT_SUN}u;
const REFLECTION_SUN_KNOWN:u32=${REFLECTION_HIT_SUN_KNOWN}u;
/** A base colour in sixteen bits, five, six and five of the square roots, never none. */
fn reflectionColourPack(colour:vec3f)->u32{
 let c=vec3u(sqrt(saturate(colour))*vec3f(31.0,63.0,31.0)+vec3f(0.5));
 return max(c.x|(c.y<<5u)|(c.z<<11u),1u);
}
fn reflectionColourUnpack(word:u32)->vec3f{
 let c=vec3f(vec3u(word&31u,(word>>5u)&63u,(word>>11u)&31u))/vec3f(31.0,63.0,31.0);
 return c*c;
}
/** Whether hit stands on an object under REFLECTION_SUN_MARGIN times the least size an imprint is kept at (ReflectionView.imprintLeast, imprintLeastSide) at distance from the eye, by the
 *  box the culling wrote of its placement; false for a placement with no box. */
fn reflectionHitTooSmall(hit:StHit,distance:f32)->bool{
 if(hit.placement>=stParams.placements){return false;}
 let at=stParams.cullWord+hit.placement*ST_CULL_WORDS;
 let side=stVec3(at+ST_CULL_HIGH)-stVec3(at+ST_CULL_LOW);
 let half=0.5*max(side.x,max(side.y,side.z));
 return half>0.0&&half<REFLECTION_SUN_MARGIN*max(reflectionView.imprintLeast*distance,reflectionView.imprintLeastSide);
}
/** Whether the lit image is taken to light the hit at P, its face N: the screen shows it past the fade of its borders, and its place was in the last image. Not known here: whether something
 *  hid it there, which leaves such a hit the sky's light alone for that one image. */
fn reflectionScreenLights(P:vec3f,N:vec3f)->bool{
 if(!reflectionDone(REFLECTION_SCREEN_TRACES)||!reflectionOnScreen(P,N).whole){return false;}
 let last=reflectionView.radianceViewProj*vec4f(P,1.0);
 return last.w>0.0&&screenEdgeVignette(last.xy/last.w)>=1.0;
}
/** The base colour of hit, packed: its material's constant one, a metal's its specular past a dielectric's 0.04; none, the average albedo's, where another makes it. */
fn reflectionHitColour(word:u32)->u32{
 if(word==NO_INDEX||(stTable[word+${TRACED_MATERIAL_AT.flags}u]&${TRACED_MATERIAL_FLAGS.plain}u)==0u){return 0u;}
 return reflectionColourPack(max(stVec3(word+${TRACED_MATERIAL_AT.diffuse}u),stVec3(word+${TRACED_MATERIAL_AT.specular}u)-vec3f(0.04)));
}
/** Whether the forward sun lights a face of normal N where nothing stands in between. A light its pattern shades is left out: no pattern is read here. */
fn reflectionFacesSun(N:vec3f)->bool{
 let rank=directLights.forwardRank;
 return rank!=0u&&dot(N,directLights.items[rank-1u].directionCone.xyz)<0.0&&!hasLightPattern(directLights.items[rank-1u]);
}
/** Whether the hit of the grid texel coord, own its marks, casts a ray to the sun: one texel in ${CAST_SIDE} each way, under a sun that casts shadows. */
fn reflectionCastsToSun(own:u32,coord:vec2u)->bool{
 return (own&(REFLECTION_SUN_LIT|REFLECTION_SUN_KNOWN))==REFLECTION_SUN_LIT&&all(coord%${CAST_SIDE}u==vec2u(0u))&&castsShadow(directLights.items[directLights.forwardRank-1u]);
}
/** The ray to the forward sun from the point at of normal N, from the eye: it meets the objects the culling leaves out too, for the mirror's ray met this one all the same. */
fn reflectionSunRay(at:vec3f,N:vec3f)->StRay{
 let toward=-directLights.items[directLights.forwardRank-1u].directionCone.xyz;
 let start=at+N*max(1.0e-3,1.0e-4*length(at));
 return StRay(start,toward,0.0,max(reflectionView.march.w,stParams.cullRadius),ST_SHADOW|ST_ANY_HIT|ST_SKIP_TRANSLUCENT|ST_MEET_CULLED);
}
/** The bits of the record of hit, met at the world's point P: its base colour and whether the sun lights it where nothing stands in between, none for an object that may hold an imprint nor for a point the screen shows. */
fn reflectionHitOwnLight(P:vec3f,hit:StHit)->u32{
 if(!hit.hit){return 0u;}
 let at=P-view.display.yzw;
 if(!reflectionHitTooSmall(hit,length(at))){return 0u;}
 // No light reaches an unlit material: it keeps what it was given.
 let word=stMaterialWordOf(hit.placement,hit.record);
 if(word!=NO_INDEX&&(stTable[word+${TRACED_MATERIAL_AT.flags}u]&${TRACED_MATERIAL_FLAGS.unlit}u)!=0u){return 0u;}
 if(reflectionScreenLights(P,hit.normal)){return 0u;}
 return (reflectionHitColour(word)<<${COLOUR_SHIFT}u)|select(0u,REFLECTION_SUN_LIT,reflectionFacesSun(hit.normal));
}
/** The distance word of a hit whose ray went to the sun: its last bits, half a millimetre at a hundred metres, under the margin a mover's box is met with (TRIANGLE_HIT_REACH), say the image it was cast in. A texel no ray was asked for
 *  this image keeps its record of an older one, which its neighbours must not read. */
fn reflectionSunStamp(distance:u32)->u32{return (distance&~${STAMP_MASK}u)|(reflectionView.image&${STAMP_MASK}u);}
/** The marks own and the distance word of a hit put over the record of its texel, whose first words are before and far: the answer about the sun this image's ray gave there stays, where both
 *  hits are as deep. An own ray's round, which casts none, writes so over the grid's. */
fn reflectionSunKept(own:u32,distance:u32,before:u32,far:u32)->vec2u{
 let known=(own&REFLECTION_SUN_LIT)!=0u&&(before&REFLECTION_SUN_KNOWN)!=0u&&far==reflectionSunStamp(far);
 if(!known||reflectionDeeper(distance,far)>${FARTHEST_DEPTH}){return vec2u(own,distance);}
 return vec2u((own&~REFLECTION_SUN_LIT)|REFLECTION_SUN_KNOWN|(before&REFLECTION_SUN_LIT),reflectionSunStamp(distance));
}
/** How much farther or nearer the hit of the distance word far is than the one of the word own, over its distance. */
fn reflectionDeeper(own:u32,far:u32)->f32{return abs(bitcast<f32>(far)/max(bitcast<f32>(own),1.0e-6)-1.0);}
/** The share of the sun the hit of the grid texel coord takes, record the first word of its record: what its own ray met; none cast, what those around met this image,
 *  the nearest texels first, the nearer their hits to its own the more. Where none was cast around either, a small thing alone on ground that holds its own light,
 *  nothing is known to stand in between: the whole sun. */
fn reflectionHitSunShare(coord:vec2u,record:u32)->f32{
 if((record&REFLECTION_SUN_KNOWN)!=0u){return select(0.0,1.0,(record&REFLECTION_SUN_LIT)!=0u);}
 if((record&REFLECTION_SUN_LIT)==0u){return 0.0;}
 if(!castsShadow(directLights.items[directLights.forwardRank-1u])){return 1.0;}
 let distance=reflectionHits[reflectionHitAt(coord)+1u];
 // The texels that cast lie at the multiples of ${CAST_SIDE}: the nearest ones, then, where none of them did, those farther.
 let near=coord/${CAST_SIDE}u;
 let after=min(coord%${CAST_SIDE}u,vec2u(1u));
 for(var side=1u;side<=${FARTHEST_CASTS}u;side+=2u){
  let first=${CAST_SIDE}u*(max(near+after,vec2u(side))-vec2u(side));
  let end=min(${CAST_SIDE}u*(near+vec2u(side))+vec2u(1u),reflectionGridSize());
  var lit=0.0;
  var all=0.0;
  for(var y=first.y;y<end.y;y+=${CAST_SIDE}u){
   for(var x=first.x;x<end.x;x+=${CAST_SIDE}u){
    let at=reflectionHitAt(vec2u(x,y));
    let marks=reflectionHits[at];
    let far=reflectionHits[at+1u];
    if((marks&REFLECTION_SUN_KNOWN)==0u||far!=reflectionSunStamp(far)){continue;}
    let apart=vec2f(vec2u(x,y))-vec2f(coord);
    // An answer from another depth of the scene says nothing of this hit.
    let deeper=reflectionDeeper(distance,far);
    if(deeper>${FARTHEST_DEPTH}){continue;}
    let weight=1.0/((0.01+deeper)*(1.0+dot(apart,apart)));
    all+=weight;
    if((marks&REFLECTION_SUN_LIT)!=0u){lit+=weight;}
   }
  }
  if(all>0.0){return lit/all;}
 }
 return 1.0;
}
/** The light the hit at P, its face N, gives where no imprint lights it, coord its record's grid texel: the light every surface takes (reflectionUncardedLight, at the average albedo) and
 *  the sun's where it reaches it, both by its base colour. */
fn reflectionHitOwn(P:vec3f,N:vec3f,coord:vec2u)->vec3f{
 let record=reflectionHits[reflectionHitAt(coord)];
 let word=(record>>${COLOUR_SHIFT}u)&0xffffu;
 let average=reflectionView.leak.w;
 var colour=vec3f(average);
 var light=reflectionUncardedLight(N);
 if(word!=0u){
  colour=reflectionColourUnpack(word);
  light*=colour/max(average,1.0e-6);
 }
 let sun=reflectionHitSunShare(coord,record);
 if(sun>0.0){light+=declaredBareIrradiance(directLights.forwardRank-1u,P,N,0.0)*INVERSE_PI*sun*colour;}
 return light;
}`,
)
