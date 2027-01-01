import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { segmentBoxSpan } from '../../../../math/src/wgsl/geometry.ts'
import { REFLECTION_MOVERS_WGSL } from '../../lighting/reflections/moversWgsl.ts'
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
/** And, with the second, that the answer is of a hit before this one, which passed beside it: its distance then stands for the steps of the walk (`reflectionSunKept`). */
export const REFLECTION_HIT_SUN_ASIDE = 0x800
/** The shift in that word of the base colour of such a hit, sixteen bits (`reflectionColourPack`), none where the average albedo stands for it: over the marks. */
const COLOUR_SHIFT = 13
/** The bits of that word a hit no imprint lights has written: its base colour and the sun's marks. */
export const REFLECTION_HIT_OWN =
  REFLECTION_HIT_SUN |
  REFLECTION_HIT_SUN_KNOWN |
  REFLECTION_HIT_SUN_ASIDE |
  (0xffff << COLOUR_SHIFT)

/** The last bits of the distance of a hit that say the image its ray to the sun was cast in (`reflectionSunStamp`). */
const STAMP_MASK = 0x3f
/** How far from a hit those bits put it at most, over its distance: as many times the step of a single-precision number. */
export const REFLECTION_STAMP_REACH = (STAMP_MASK + 1) * 2 ** -23
/** How far the answers of the texels that cast are sought where the nearest say nothing, in casts each way (`reflectionHitSunShare`). */
const FARTHEST_CASTS = 3
/** The grid texels from one that casts a ray to the sun to the next, each way: the walk of such a ray costs a mirror ray's. */
const CAST_SIDE = 4
/** Those from one that may cast one to the next where none of the first around it does: a thing two texels wide always holds one. */
const ALONE_SIDE = 2
/** The images one answer about the sun serves at its texel (`reflectionSunServes`), a third of the cells casting again at each: no period of a jitter, whose every place then casts in its turn. */
const SUN_IMAGES = 3
/** How far from a hit's own distance, over it, an answer's may be. */
const FARTHEST_DEPTH = 0.2
/** How many times the least size an object holds an imprint at the sun is sought under, so that an object up to twice that size is lit so on a hit its imprint gives no light: just over that size an imprint is a few texels wide, and gives many hits no light. */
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
    REFLECTION_MOVERS_WGSL,
    segmentBoxSpan,
  ],
  `const REFLECTION_SUN_MARGIN:f32=${SUN_MARGIN}.0;
const REFLECTION_SUN_LIT:u32=${REFLECTION_HIT_SUN}u;
const REFLECTION_SUN_KNOWN:u32=${REFLECTION_HIT_SUN_KNOWN}u;
const REFLECTION_SUN_ASIDE:u32=${REFLECTION_HIT_SUN_ASIDE}u;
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
/** The base colour of hit, packed: its material's constant one, its diffuse part and, a metal's, its specular past a dielectric's 0.04; none, the average albedo's, where another makes it. */
fn reflectionHitColour(word:u32)->u32{
 if(word==NO_INDEX||(stTable[word+${TRACED_MATERIAL_AT.flags}u]&${TRACED_MATERIAL_FLAGS.plain}u)==0u){return 0u;}
 return reflectionColourPack(stVec3(word+${TRACED_MATERIAL_AT.diffuse}u)+max(stVec3(word+${TRACED_MATERIAL_AT.specular}u)-vec3f(0.04),vec3f(0.0)));
}
/** Whether the forward sun lights a face of normal N where nothing stands in between. A light its pattern shades is left out: no pattern is read here. */
fn reflectionFacesSun(N:vec3f)->bool{
 let rank=directLights.forwardRank;
 return rank!=0u&&dot(N,directLights.items[rank-1u].directionCone.xyz)<0.0&&!hasLightPattern(directLights.items[rank-1u]);
}
/** Whether the hit of the record marks, far its distance word, is one of this image the sun is asked for, about as deep as the one of the distance word own. An answer from another depth of
 *  the scene says nothing of this hit. */
fn reflectionSunBeside(marks:u32,far:u32,own:u32)->bool{
 return (marks&(REFLECTION_SUN_LIT|REFLECTION_SUN_KNOWN))!=0u&&far==reflectionSunStamp(far)&&reflectionDeeper(own,reflectionSunDistance(marks,far))<=${FARTHEST_DEPTH};
}
/** The distance word of the hit the record marks answers for, far its own: the one an answer kept aside holds in ten bits, eight to a doubling from a thirtieth of a millimetre. */
fn reflectionSunDistance(marks:u32,far:u32)->u32{
 if((marks&REFLECTION_SUN_ASIDE)==0u){return far;}
 return ((((marks>>1u)&1023u)<<20u)|0x80000u)+0x38000000u;
}
/** Whether the hit of the grid texel coord, own its marks, casts a ray to the sun, under a sun that casts shadows: one texel in ${CAST_SIDE} each way, and one in ${ALONE_SIDE} where none of the four of
 *  those around it does, on a small thing alone. */
fn reflectionCastsToSun(own:u32,coord:vec2u)->bool{
 if((own&(REFLECTION_SUN_LIT|REFLECTION_SUN_KNOWN))!=REFLECTION_SUN_LIT||any(coord%${ALONE_SIDE}u!=vec2u(0u))||!castsShadow(directLights.items[directLights.forwardRank-1u])){return false;}
 if(all(coord%${CAST_SIDE}u==vec2u(0u))){return true;}
 let distance=reflectionHits[reflectionHitAt(coord)+1u];
 let first=coord-coord%${CAST_SIDE}u;
 let end=min(first+vec2u(${CAST_SIDE + 1}u),reflectionGridSize());
 for(var y=first.y;y<end.y;y+=${CAST_SIDE}u){
  for(var x=first.x;x<end.x;x+=${CAST_SIDE}u){
   let at=reflectionHitAt(vec2u(x,y));
   if(reflectionSunBeside(reflectionHits[at],reflectionHits[at+1u],distance)){return false;}
  }
 }
 return true;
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
/** The distance word of a hit the sun is asked for: its last bits, half a millimetre at a hundred metres, by which a mover's box is met wider (REFLECTION_STAMP_REACH), say the image it was cast in. A texel no ray was asked for
 *  this image keeps its record of an older one, which its neighbours must not read. */
fn reflectionSunStamp(distance:u32)->u32{return (distance&~${STAMP_MASK}u)|(reflectionSunImage()&${STAMP_MASK}u);}
/** The rank of the image under the sun it has: one more than the last image's where the sun stands as it did, else further by a multiple of four, never the last image's own. A turn under a
 *  quarter of a degree is none: a sun that goes with the hours is cast again at the cells' turns. */
fn reflectionSunImage()->u32{
 let rank=max(directLights.forwardRank,1u);
 let sun=vec3u(vec3i(round(directLights.items[rank-1u].directionCone.xyz*256.0)));
 return reflectionView.image+4u*(((sun.x+31u*sun.y+961u*sun.z+rank)*0x9e3779b1u)>>28u);
}
/** Whether something that moved this image stands, or stood at the last one, between the point P and the sun, P's own thing too; or something moved that no list holds, wherever it is. */
fn reflectionSunStirred(P:vec3f)->bool{
 if(!reflectionMoversListed()){return reflectionMoversMissed();}
 let end=P-directLights.items[directLights.forwardRank-1u].directionCone.xyz*max(reflectionView.march.w,stParams.cullRadius);
 var held=moverList.held.x;
 for(var k=0u;k<MOVER_CLUSTERS&&held!=0u;k++){
  let c=firstTrailingBit(held);
  held^=1u<<c;
  let now=segmentBoxSpan(P,end,moverLow(c),moverHigh(c));
  let before=segmentBoxSpan(P,end,moverLowBefore(c),moverHighBefore(c));
  if(now.x<now.y||before.x<before.y){return true;}
 }
 return false;
}
/** Whether the answer the ray of texel coord got at the last image serves this one for its hit at P, far the distance word it was kept with: but at the turn of its cell of texels, when it is
 *  cast again, and where the sun turned or something moved on the way to it. */
fn reflectionSunServes(P:vec3f,far:u32,coord:vec2u)->bool{
 let cell=coord/${CAST_SIDE}u;
 return (cell.x+cell.y+reflectionView.image)%${SUN_IMAGES}u!=0u&&((far+1u)&${STAMP_MASK}u)==(reflectionSunImage()&${STAMP_MASK}u)&&!reflectionSunStirred(P);
}
/** The marks own of a hit at P of texel coord, of the distance word distance, put over the texel's record, whose first words are before and far, same where its object is the hit's. The answer about
 *  the sun this image's ray gave there stays, this hit's where both are as deep, else aside, for the texels around and the hits after: an own ray's round, which casts none, writes so over the
 *  grid's. The last image's stays for the same thing alone (reflectionSunServes): whatever the camera did or the grid became, it is of that thing at that depth. */
fn reflectionSunKept(P:vec3f,own:u32,distance:u32,same:bool,before:u32,far:u32,coord:vec2u)->u32{
 if((before&REFLECTION_SUN_KNOWN)==0u){return own;}
 if(far!=reflectionSunStamp(far)&&!(same&&(own&REFLECTION_SUN_LIT)!=0u&&(before&REFLECTION_SUN_ASIDE)==0u&&reflectionSunServes(P,far,coord))){return own;}
 let answer=REFLECTION_SUN_KNOWN|(before&REFLECTION_SUN_LIT);
 let kept=reflectionSunDistance(before,far);
 if((own&REFLECTION_SUN_LIT)==0u){
  return own|answer|REFLECTION_SUN_ASIDE|(min((max(kept,0x38000000u)-0x38000000u)>>20u,1023u)<<1u);
 }
 return select(own,(own&~REFLECTION_SUN_LIT)|answer,reflectionDeeper(distance,kept)<=${FARTHEST_DEPTH});
}
/** How much farther or nearer the hit of the distance word far is than the one of the word own, over its distance. */
fn reflectionDeeper(own:u32,far:u32)->f32{return abs(bitcast<f32>(far)/max(bitcast<f32>(own),1.0e-6)-1.0);}
/** What the rays to the sun of the texels at the multiples of step met, side of them each way around the grid texel coord, whose hit's distance word is distance: the weight of those that
 *  reached it and of all, the nearer their hits to this one the more. Those of a step under ${CAST_SIDE} leave out its multiples, counted apart. */
fn reflectionSunAround(coord:vec2u,distance:u32,step:u32,side:u32)->vec2f{
 let near=coord/step;
 let after=min(coord%step,vec2u(1u));
 let first=step*(max(near+after,vec2u(side))-vec2u(side));
 let end=min(step*(near+vec2u(side))+vec2u(1u),reflectionGridSize());
 var share=vec2f(0.0);
 for(var y=first.y;y<end.y;y+=step){
  for(var x=first.x;x<end.x;x+=step){
   let texel=vec2u(x,y);
   if(step<${CAST_SIDE}u&&all(texel%${CAST_SIDE}u==vec2u(0u))){continue;}
   let at=reflectionHitAt(texel);
   let marks=reflectionHits[at];
   let far=reflectionHits[at+1u];
   if((marks&REFLECTION_SUN_KNOWN)==0u||!reflectionSunBeside(marks,far,distance)){continue;}
   let apart=vec2f(texel)-vec2f(coord);
   let weight=1.0/((0.01+reflectionDeeper(distance,reflectionSunDistance(marks,far)))*(1.0+dot(apart,apart)));
   share+=vec2f(select(0.0,weight,(marks&REFLECTION_SUN_LIT)!=0u),weight);
  }
 }
 return share;
}
/** The share of the sun the hit of the grid texel coord takes, record the first word of its record: what its own ray met; none cast, what those around met this image,
 *  then, where none of them did, those farther. Where none was cast around either, nothing is known to stand in between: the whole sun. */
fn reflectionHitSunShare(coord:vec2u,record:u32)->f32{
 if((record&REFLECTION_SUN_ASIDE)!=0u){return 0.0;}
 if((record&REFLECTION_SUN_KNOWN)!=0u){return select(0.0,1.0,(record&REFLECTION_SUN_LIT)!=0u);}
 if((record&REFLECTION_SUN_LIT)==0u){return 0.0;}
 if(!castsShadow(directLights.items[directLights.forwardRank-1u])){return 1.0;}
 let distance=reflectionHits[reflectionHitAt(coord)+1u];
 var share=reflectionSunAround(coord,distance,${CAST_SIDE}u,1u)+reflectionSunAround(coord,distance,${ALONE_SIDE}u,1u);
 if(share.y==0.0){share=reflectionSunAround(coord,distance,${CAST_SIDE}u,${FARTHEST_CASTS}u);}
 return select(1.0,share.x/max(share.y,1.0e-30),share.y>0.0);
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
