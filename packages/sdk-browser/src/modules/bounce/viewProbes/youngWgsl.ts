import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { fastAcos } from '../../../../../math/src/wgsl/geometry.ts'
import { makeFinite3 } from '../../../../../math/src/wgsl/integer.ts'
import {
  edgeWeight,
  weightedTonemap,
  weightedUntonemap,
  youngRadius,
  youngShare,
  youngTaps,
} from '../../../../../math/src/wgsl/youngHistory.ts'
import { VIEW_PROBE_CONSTANTS as C } from '../../../../../sdk-core/src/bounce/viewProbeLevels.ts'
import { ditherLight, packLight, unpackLight } from '../../../gpu/core/smallFloatWgsl.ts'
import { listWgsl } from '../../../gpu/dispatch/list.ts'
import { blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { SURFACE_EMISSIVE_AO_WGSL } from '../../../materials/surface/surfaceEmission.ts'
import { REFLECTION_DISC_WGSL } from '../../../lighting/reflections/resolveWgsl.ts'
import { spCommon, spParams } from '../../../lighting/bounce/screen/commonWgsl.ts'
import {
  SP_BENT_WGSL,
  spHistoryDepth,
  spHistoryShading,
} from '../../../lighting/bounce/screen/historyWgsl.ts'
import { BOUNCED_OCCLUSION } from '../../../lighting/bounce/screen/indirectWgsl.ts'
import {
  PIXEL_TILE_SIDE,
  VIEW_PROBE_FORMATS as F,
  bindingTable,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'

/** The young history's filter's bindings: the uniform, what the temporal pass wrote this image (the words, the shading and the depths), the
 *  filtered words written (`filtered`) and the history's words set aside (`aside`, the history's other turn, free once the temporal pass read
 *  it), the young tiles' list and marks, the base colour, the flags and the material's occlusion, and the blue noise. */
export const YOUNG_BINDINGS = bindingTable({
  params: [0, 'uniform'],
  words: [1, 'uint'],
  shading: [2, 'uint'],
  keptDepth: [3, 'float'],
  filtered: [4, { store: F.history }],
  aside: [5, { store: F.history }],
  tiles: [6, 'buffer-read'],
  marks: [7, 'buffer'],
  base: [8, 'float'],
  flags: [9, 'uint'],
  emissiveAo: [10, 'float'],
  blue: [11, 'float'],
})

const B = YOUNG_BINDINGS.at

/** The copy of the words set aside's bindings: the uniform, the shading word that says which pixels hold them, the words copied and the ones
 *  written, the young tiles' list. */
export const YOUNG_COPY_BINDINGS = bindingTable({
  params: [0, 'uniform'],
  shading: [1, 'uint'],
  source: [2, 'uint'],
  target: [3, { store: F.history }],
  tiles: [4, 'buffer-read'],
})

/**
 * THE TILES OF PIXELS THE PIXELS' PASSES RUN OVER (`spListedPixelTile`): the list the placement fills with the tiles of
 * `PIXEL_TILE_SIDE` pixels that showed a surface in this image or one of the two before (`spListPixelTiles`, `placeWgsl.ts`), at
 * `binding` of group 0, read alone — its head drives the dispatch. A workgroup is a tile of it: its place `x`, `y` and one, or none
 * past the list's end, the same for every thread of the workgroup.
 */
export const spPixelTileList = (binding: number) =>
  wgslBlock(
    `spPixelTileList(${binding})`,
    [listWgsl({ name: 'pixelTiles', group: 0, binding, entry: 'u32', append: false })],
    `fn spListedPixelTile(group:vec3u,n:vec3u)->vec3u{
 let at=group.x+group.y*n.x;
 if(at>=pixelTiles.count){return vec3u(0u);}
 let entry=pixelTiles.entries[at];
 return vec3u(entry&0xffffu,entry>>16u,1u);
}`,
  )

/**
 * THE YOUNG TILES (`spYoungMark`, `spYoungSettled`): the tiles of `PIXEL_TILE_SIDE` pixels a side (`SP_GROUP`, the temporal pass's
 * workgroup) that hold a pixel whose words are set aside (`spAside`: its light's or its occlusion's frames under `spYoungSettled`, the
 * young frames held to the longest history), listed once each by the temporal pass (the first pixel to set the tile's mark, `marks` of
 * group 0, appends it to the list) and run by the young history's filter, which clears the marks of the tiles it runs for the next image: a
 * tile not listed was not marked. A tile's mark is its rank in the image's tiles, row after row (`spYoungMark`, the tiles a row
 * `spYoungRow`); a pixel's tile is `spPixelTile`. Each integer quotient is a whole number of its own, as the shader divides it.
 */
export const spYoungTiles = (marks: number) =>
  wgslBlock(
    `spYoungTiles(${marks})`,
    [],
    `@group(0) @binding(${marks}) var<storage,read_write> youngMarks:array<atomic<u32>>;
const SP_YOUNG_FRAMES:f32=${C.youngFrames}.0;
fn spYoungRow()->u32{return (sp.size.x+SP_GROUP-1u)/SP_GROUP;}
fn spPixelTile(pixel:vec2u)->vec2u{return vec2u(pixel.x/SP_GROUP,pixel.y/SP_GROUP);}
fn spYoungMark(tile:vec2u)->u32{return tile.y*spYoungRow()+tile.x;}
fn spYoungSettled()->f32{return min(SP_YOUNG_FRAMES,f32(sp.counts.x));}`,
  )

/**
 * THE FOOTPRINT of the young history of a pixel whose history holds `frames` (`spYoungFootprint`), by the young history's one law
 * (`youngHistory.ts`): the radius it reads its neighbours over, the probe tile (`sp.size.z`) over √(frames + 1) — the tile at no frame, half
 * of it at three —; the neighbours it reads, sixteen over frames + 1, four at least; the half angle past which a neighbour's normal weighs
 * nothing, a radian for an empty history down to 0.35 radian for the longest; and how young it is against `spYoungSettled`, one at no frame
 * and nothing once settled: its neighbours keep its square (`young²`), so that the filter fades out as the history's own samples grow and a
 * settled pixel is its history's.
 */
const SP_YOUNG_FOOTPRINT = wgslBlock(
  'SP_YOUNG_FOOTPRINT',
  [youngShare, youngRadius, youngTaps],
  `const SP_YOUNG_TAPS:f32=${C.youngTaps}.0;
struct SpYoungFootprint{radius:f32,taps:u32,halfAngle:f32,young:f32,}
fn spYoungFootprint(frames:f32)->SpYoungFootprint{
 return SpYoungFootprint(youngRadius(f32(sp.size.z),frames),youngTaps(SP_YOUNG_TAPS,4.0,frames),mix(0.35,1.0,youngShare(frames,f32(sp.counts.x))),youngShare(frames,spYoungSettled()));
}`,
)

/** What the young history's filter reads of a pixel: the words, the shading and the depth the temporal pass wrote, and its material's
 *  occlusion and tonemap. */
const SP_YOUNG_READS = wgslBlock(
  'SP_YOUNG_READS',
  [BOUNCED_OCCLUSION, SURFACE_EMISSIVE_AO_WGSL, weightedTonemap, weightedUntonemap],
  `@group(0) @binding(${B.words}) var wordsIn:texture_2d<u32>;
@group(0) @binding(${B.base}) var sceneBase:texture_2d<f32>;
@group(0) @binding(${B.flags}) var sceneFlags:texture_2d<u32>;
@group(0) @binding(${B.emissiveAo}) var emissiveAo:texture_2d<f32>;
/** What the temporal pass wrote of a pixel this image: its words, its shading and its device depth. */
struct SpHeld{word:vec4u,shading:vec2u,z:f32,}
fn spHeldAt(t:vec2i)->SpHeld{return SpHeld(textureLoad(wordsIn,t,0),textureLoad(shadingIn,t,0).xy,spKeptDepth(t));}
/** The factor the material's own occlusion put the irradiance of the pixel \`t\` under (\`spDiffuse\`): its multiple bounces on the pixel's
 *  albedo, the base colour not metal capped at \`sp.foliage.w\`; one where the setting applies none. */
fn spMaterialOf(t:vec2i)->vec3f{
 if(!spFlag(SP_FLAG_MATERIAL_AO)){return vec3f(1.0);}
 let base=textureLoad(sceneBase,t,0);
 let albedo=min(base.rgb*(1.0-base.a),vec3f(sp.foliage.w));
 return bouncedOcclusion(albedo,surfaceEmissiveAo(t,textureLoad(sceneFlags,t,0).r).a);
}
/** A light \`c\` tonemapped by \`heavy\` at the image's exposure (the young history's one tonemap, \`weightedTonemap\`), and back: one bright
 *  sample of a young neighbour does not light the pixel. */
fn spYoungTonemap(c:vec3f,heavy:f32)->vec3f{return weightedTonemap(c,heavy*view.preExposure.x);}
fn spYoungUntonemap(c:vec3f,heavy:f32)->vec3f{return weightedUntonemap(c,heavy*view.preExposure.x);}`,
)

/** The sums the filter takes (`SpYoungSums`): the light, the back and the rough specular with their weight, the occlusion (the open sky's
 *  direction times its amount, then the amount) with its weight; `spYoungAdd` adds two. */
const SP_YOUNG_SUMS = `struct SpYoungSums{light:vec3f,back:vec3f,rough:vec3f,lit:f32,sky:vec4f,shade:f32,}
fn spYoungAdd(a:SpYoungSums,b:SpYoungSums)->SpYoungSums{
 return SpYoungSums(a.light+b.light,a.back+b.back,a.rough+b.rough,a.lit+b.lit,a.sky+b.sky,a.shade+b.shade);
}`

/** What a pixel's own history adds to its sums: as many samples as it holds, of its light (its back and its rough specular with it) where
 *  its light is young and its material leaves some (`material`), of its occlusion where its occlusion is young; none where it holds nothing
 *  (its neighbours stand for it whole). */
const SP_YOUNG_OWN = `fn spYoungOwn(own:SpHeld,frames:f32,occlusionFrames:f32,light:SpYoungFootprint,shade:SpYoungFootprint,material:vec3f)->SpYoungSums{
 var sums=SpYoungSums(vec3f(0.0),vec3f(0.0),vec3f(0.0),0.0,vec4f(0.0),0.0);
 if(own.word.w==0u){return sums;}
 if(light.young>0.0&&all(material>=vec3f(SP_YOUNG_LEAST))){
  sums.light=(frames+1.0)*spYoungTonemap(unpackLight(own.word.x)/material,light.young);
  sums.back=(frames+1.0)*spYoungTonemap(unpackLight(own.word.z),light.young);
  sums.rough=(frames+1.0)*spYoungTonemap(unpackLight(own.word.y),light.young);
  sums.lit=frames+1.0;
 }
 if(shade.young>0.0){
  let mine=spBentUnpack(own.word.w);
  sums.sky=(occlusionFrames+1.0)*vec4f(mine.xyz*mine.w,mine.w);
  sums.shade=occlusionFrames+1.0;
 }
 return sums;
}`

/** What a neighbour adds to a pixel's sums. */
const SP_YOUNG_TAP = `/** What the neighbour \`tap\`, \`reach\` pixels away, adds to the sums of the pixel of point \`P\`, normal \`N\` and kind \`foliage\` at the depth
 *  \`depth\`: its light where it lies within the light's footprint \`light\` and its material leaves some, its occlusion where it lies within the
 *  occlusion's \`shade\` (its amount against the \`hood\` of the pixel, its reference in \`x\` — its own history, or its neighbourhood's mean at its first image —, its
 *  deviation in \`y\`: 2^(−(difference / deviation)²), from the first image; none where the reference is zero, nothing held), each by its
 *  plane, its normal against the footprint's half angle, the square of how young the footprint is and its own history's samples; a neighbour
 *  on no lit surface, that holds nothing or of the other kind adds nothing. */
fn spYoungTap(tap:vec2i,reach:f32,P:vec3f,N:vec3f,foliage:bool,depth:f32,light:SpYoungFootprint,shade:SpYoungFootprint,hood:vec2f)->SpYoungSums{
 var sums=SpYoungSums(vec3f(0.0),vec3f(0.0),vec3f(0.0),0.0,vec4f(0.0),0.0);
 let theirs=spHeldAt(tap);
 if(theirs.shading.x==0u||theirs.word.w==0u||spShadingFoliage(theirs.shading.x)!=foliage){return sums;}
 let away=abs(dot(worldAt(vec2f(tap)+vec2f(0.5),theirs.z)-P,N))/depth;
 let angle=fastAcos(saturate(dot(N,normalize(spShadingNormal(theirs.shading.x)))));
 if(reach<=light.radius&&light.young>0.0){
  let material=spMaterialOf(tap);
  if(all(material>=vec3f(SP_YOUNG_LEAST))){
   let w=edgeWeight(SP_PLANE_SCALE,away,1.0-saturate(angle/light.halfAngle))*light.young*light.young*(spFramesHeld(theirs.shading.y)+1.0);
   sums.light=w*spYoungTonemap(unpackLight(theirs.word.x)/material,light.young);
   sums.back=w*spYoungTonemap(unpackLight(theirs.word.z),light.young);
   sums.rough=w*spYoungTonemap(unpackLight(theirs.word.y),light.young);
   sums.lit=w;
  }
 }
 if(reach<=shade.radius&&shade.young>0.0){
  let o=spBentUnpack(theirs.word.w);
  let apart=(o.w-hood.x)/hood.y;
  let stop=select(1.0,exp2(-apart*apart),hood.x>0.0);
  let w=edgeWeight(SP_PLANE_SCALE,away,1.0-saturate(angle/shade.halfAngle))*shade.young*shade.young*stop*(spOcclusionFramesHeld(theirs.shading.y)+1.0);
  sums.sky=w*vec4f(o.xyz*o.w,o.w);
  sums.shade=w;
 }
 return sums;
}`

/** The filter of one pixel: the sums over its own history and its neighbours', then its words. */
const SP_YOUNG_FILTER = `/** The words the lighting reads of the pixel \`at\`, whose history \`own\` holds \`frames\` of light and \`occlusionFrames\` of occlusion, one of them young. */
fn spYoungFiltered(at:vec2i,own:SpHeld,frames:f32,occlusionFrames:f32)->vec4u{
 let light=spYoungFootprint(frames);
 let shade=spYoungFootprint(occlusionFrames);
 let wide=spYoungFootprint(min(frames,occlusionFrames));
 let N=normalize(spShadingNormal(own.shading.x));
 let foliage=spShadingFoliage(own.shading.x);
 let P=worldAt(vec2f(at)+vec2f(0.5),own.z);
 let depth=spDepthOf(P);
 let held=own.word.w!=0u;
 let mine=spBentUnpack(own.word.w);
 // The material's occlusion is read only where the light is filtered.
 var material=vec3f(1.0);
 if(light.young>0.0){material=spMaterialOf(at);}
 var sums=spYoungOwn(own,frames,occlusionFrames,light,shade,material);
 // The occlusion its neighbours must agree with, a reference that holds still from one image to the next: the pixel's own history where
 // it holds an image of its own before this one, the mean of its own neighbourhood this image only at its first (no history, or one cut
 // whole: nine samples where it holds one); and the deviation of that neighbourhood (a step of the word at least). A mean of zero where
 // none was taken — a pixel that holds nothing, which takes its neighbours whole. Held to one image's neighbourhood at every age, the
 // neighbours a young pixel took changed with that image's noise: a dark grain on the road along a passing car.
 let reference=select(spHoodMeanHeld(own.shading.y),mine.w,occlusionFrames>0.0);
 let hood=vec2f(reference,max(spDeviationHeld(own.shading.y),SP_YOUNG_LEAST));
 // The disc turned by the pixel's blue noise this image: the neighbours read differ from pixel to pixel and from image to image.
 let seed=vec2u(blueNoiseVec2(vec2u(at),sp.frames.x)*65535.0);
 let size=vec2i(sp.size.xy);
 for(var k=0u;k<wide.taps;k++){
  let offset=wide.radius*reflectionReuseTap(k,wide.taps,seed);
  let tap=vec2i(floor(vec2f(at)+offset+vec2f(0.5)));
  if(any(tap<vec2i(0))||any(tap>=size)||all(tap==at)){continue;}
  sums=spYoungAdd(sums,spYoungTap(tap,length(offset),P,N,foliage,depth,light,shade,hood));
 }
 var word=own.word;
 let dither=blueNoiseScalar(vec2u(at),sp.frames.x);
 if(light.young>0.0&&sums.lit>0.0){
  word.x=packLight(ditherLight(max(makeFinite3(spYoungUntonemap(sums.light/sums.lit,light.young)*material),vec3f(0.0)),dither));
  word.z=packLight(ditherLight(max(makeFinite3(spYoungUntonemap(sums.back/sums.lit,light.young)),vec3f(0.0)),dither));
  // The rough specular is young with the light, its history blended at the light's share: filtered as the light is. Past the roughness the probes
  // sample (a rough road's) it is the diffuse light over pi, up to half the light of a dark rough surface; kept as written, it showed a young history's
  // grain under and behind every moving car beside the filtered diffuse.
  word.y=packLight(ditherLight(max(makeFinite3(spYoungUntonemap(sums.rough/sums.lit,light.young)),vec3f(0.0)),dither));
 }
 if(shade.young>0.0&&sums.shade>0.0){
  let sky=sums.sky/sums.shade;
  word.w=spBentPack(spYoungDirection(sky.xyz,N,mine,held)*clamp(sky.w,SP_YOUNG_LEAST,1.0));
 }
 return word;
}`

/** THE VIEW OF THE HISTORY'S FRAMES (`'view-probe-history-frames'`, `SP_FLAG_HISTORY_VIEW`): the words the lighting reads of a pixel of
 *  shading `shading` whose light holds `frames` and occlusion `occlusionFrames` (`spHistoryFramesWord`) — its light the frames its light holds
 *  over the longest in red, its occlusion's in green, one in blue where the young history's filter stands in for its history (a count under
 *  `spYoungSettled`), all under the lighting's exposure, which the view of the bounced light multiplies back (`bounceIrradiance`; held to
 *  what the small floats hold); its occlusion all open, along its normal, so that the view reads its light. */
const SP_HISTORY_FRAMES = `fn spHistoryFramesWord(shading:vec2u,frames:f32,occlusionFrames:f32)->vec4u{
 let longest=f32(sp.counts.x);
 let young=select(0.0,1.0,min(frames,occlusionFrames)<spYoungSettled());
 let counts=vec3f(frames/longest,occlusionFrames/longest,young)/max(view.lightParams.w,1e-6);
 return vec4u(packLight(counts),0u,0u,spBentPack(normalize(spShadingNormal(shading.x))));
}`

/** The direction of the open sky the filtered occlusion keeps: with the bent normal, the direction of the weighed sum of the neighbours'
 *  (the pixel's normal where they cancel); else the pixel's own (its normal where it holds none), as the temporal pass writes it. */
const spYoungDirection = (bentNormal: boolean) =>
  bentNormal
    ? `fn spYoungDirection(sum:vec3f,N:vec3f,mine:vec4f,held:bool)->vec3f{return select(N,normalize(sum),dot(sum,sum)>1e-8);}`
    : `fn spYoungDirection(sum:vec3f,N:vec3f,mine:vec4f,held:bool)->vec3f{return select(N,mine.xyz,held);}`

/** The tile of the list a workgroup runs (`spListedTile`), from its rank in the dispatch; none past the list's count. */
const SP_LISTED_TILE = wgslBlock(
  'SP_LISTED_TILE',
  [],
  `struct SpListedTile{tile:vec2u,listed:bool,}
fn spListedTile(wg:vec3u,groups:vec3u)->SpListedTile{
 let index=flatIndex(wg,groups,1u);
 if(index>=youngTiles.count){return SpListedTile(vec2u(0u),false);}
 let entry=youngTiles.entries[index];
 return SpListedTile(vec2u(entry&0xffffu,entry>>16u),true);
}`,
)

/** The pass over the young tiles: a workgroup a tile of the list, its mark cleared; each pixel whose words are set aside (`spAside`, the
 *  one bit the temporal pass wrote) keeps its history's words aside and is given the words its filter makes — its counts, while the view
 *  of the history's frames is drawn (`spHistoryFramesWord`); any other keeps the words the temporal pass wrote, and is not read past its
 *  shading word. */
const SP_YOUNG_ENTRY = `@group(0) @binding(${B.filtered}) var filteredOut:texture_storage_2d<${F.history},write>;
@group(0) @binding(${B.aside}) var asideOut:texture_storage_2d<${F.history},write>;
@compute @workgroup_size(SP_GROUP,SP_GROUP)
fn youngFilter(@builtin(workgroup_id) wg:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_id) local:vec3u){
 let listed=spListedTile(wg,groups);
 if(!listed.listed){return;}
 if(all(local.xy==vec2u(0u))){atomicStore(&youngMarks[spYoungMark(listed.tile)],0u);}
 let id=listed.tile*SP_GROUP+local.xy;
 if(any(id>=sp.size.xy)){return;}
 let at=vec2i(id);
 let shading=textureLoad(shadingIn,at,0).xy;
 if(!spAside(shading.y)){return;}
 let own=SpHeld(textureLoad(wordsIn,at,0),shading,spKeptDepth(at));
 let frames=spFramesHeld(shading.y);
 let occlusionFrames=spOcclusionFramesHeld(shading.y);
 if(spFlag(SP_FLAG_HISTORY_VIEW)){
  textureStore(asideOut,at,own.word);
  textureStore(filteredOut,at,spHistoryFramesWord(own.shading,frames,occlusionFrames));
  return;
 }
 let filtered=spYoungFiltered(at,own,frames,occlusionFrames);
 // A pixel that holds nothing (no probe weighed it, no history) has no sample of its own to keep: its neighbours' words become its history,
 // which it counts from, so that a still one settles and is filtered no more — where, holding nothing again at every image, it was.
 textureStore(asideOut,at,select(own.word,filtered,own.word.w==0u));
 textureStore(filteredOut,at,filtered);
}`

/**
 * THE YOUNG HISTORY'S FILTER, after the temporal pass (`youngFilter`): the words the lighting reads (`ViewProbeView.indirect`, the
 * history of this turn) of a pixel whose history is young, made of its neighbours' as much as its history is short — never fed back into
 * the history, whose samples stay its own. The temporal pass writes every pixel's history and sets aside the words of a young one
 * (`spAside`), listing its tile (`spYoungTiles`); this pass runs the listed tiles alone: for each pixel set aside it writes the history's
 * words into the history's other turn (`aside`, read by no one once the temporal pass has read it) and the filtered words into a texture of
 * their own (`filtered`); the copy (`youngCopy`) then lays the filtered words over the history the lighting reads, and, at the next image,
 * before its temporal pass, lays the words set aside back. A settled image runs none of the three: the lighting reads the history as the
 * temporal pass wrote it, bit for bit, no more loaded nor stored a pixel.
 *
 * A pixel whose light and occlusion are both settled (`spYoungSettled` frames: eight, or the longest history where that is shorter) is not
 * set aside. Else each of the two, where its own count is young, is the mean of the pixel's history and its neighbours' over a
 * footprint that shrinks as the count grows (`spYoungFootprint`, the light's frames for the light, the back and the rough specular; the
 * occlusion's for the occlusion): the neighbours on the reflections' stratified disc (`reflectionReuseTap`)
 * turned by the pixel's blue noise this image, as many as the shorter history asks, each weighed by its plane — 2^(−5000 · (its distance to
 * the pixel's plane over the depth)²), the occlusion texels' own test (`SP_PLANE_SCALE`) —, by its normal — (1 − angle / half angle)² —, by
 * its kind (the pixels with backface diffuse light apart), by the square of how young the footprint is and by the samples its own history
 * holds (its frames plus one, as the pixel's own weigh); its occlusion's amount, from the first image, by how far it lies from a reference
 * that holds still — the pixel's own history where it holds an image of its own before this one, the mean of its own occlusion
 * neighbourhood this image at its first — over that neighbourhood's deviation, 2^(−(difference / deviation)²) (`spHoodMeanHeld`,
 * `spDeviationHeld`, which the temporal pass keeps wherever the occlusion is young): a settled neighbour weighs its eleven images, and one
 * whose occlusion the pixel's does not share — the open sky of the road round a car, for a pixel the wheel just uncovered in its contact
 * shadow — would set the pixel's occlusion in place of its own, lighter, for every image the count takes to grow. The material's
 * occlusion, which the integration put the irradiance under, is taken out of each sample before and the pixel's put back after
 * (`spMaterialOf`), so that no texture's detail is shared; the light is averaged tonemapped by how young it is (`spYoungTonemap`); the open sky's direction, with
 * the bent normal, is the weighed sum's, unit. The rough specular, whose history the temporal pass blends at the light's share, is
 * filtered with the light: past the roughness the probes sample it is the diffuse light over pi (a rough road's), else its lobe in the
 * probes' radiance, which the neighbours on the pixel's plane and normal share. The words are packed as the temporal pass packs them, dithered by the same blue noise.
 */
const SP_YOUNG = (bentNormal: boolean) =>
  wgslBlock(
    `SP_YOUNG(${bentNormal})`,
    [
      SP_YOUNG_READS,
      SP_YOUNG_FOOTPRINT,
      edgeWeight,
      REFLECTION_DISC_WGSL,
      SP_BENT_WGSL,
      fastAcos,
      packLight,
      unpackLight,
      ditherLight,
      makeFinite3,
      listWgsl({ name: 'youngTiles', group: 0, binding: B.tiles, entry: 'u32', append: false }),
      SP_LISTED_TILE,
    ],
    [
      '/** The least amount an occlusion word holds, and the least share of light a material leaves that the filter reads back. */\nconst SP_YOUNG_LEAST:f32=1.0/255.0;',
      SP_YOUNG_SUMS,
      spYoungDirection(bentNormal),
      SP_YOUNG_OWN,
      SP_YOUNG_TAP,
      SP_YOUNG_FILTER,
      SP_HISTORY_FRAMES,
      SP_YOUNG_ENTRY,
    ].join('\n'),
  )

/** The young history's filter's program, with the occlusion's bent normal where `bentNormal`: it reads no probe, so no level's samples of a
 *  tile change its text. */
export const youngShader = (bentNormal: boolean) =>
  wgslProgram(
    `${spParams(B.params)}
${wgslConsts({ SP_GROUP: PIXEL_TILE_SIDE })}`,
    [
      spCommon([1, 1]),
      spHistoryShading(B.shading),
      spHistoryDepth(B.keptDepth),
      spYoungTiles(B.marks),
      blueNoiseWgsl(0, B.blue),
      SP_YOUNG(bentNormal),
    ],
  )

const K = YOUNG_COPY_BINDINGS.at

/**
 * THE COPY OF THE WORDS SET ASIDE (`youngCopy`), over the young tiles' list: each pixel whose shading word sets its words aside (`spAside`)
 * takes the words of `source` into `target`, any other is left as it is. Run twice with the same list: after the young history's filter,
 * the filtered words over the history the lighting reads (the shading of this turn); at the next image, before its temporal pass, the
 * history's words set aside back over that history, which the temporal pass then reads as it was written (the shading of the last turn,
 * the list not yet emptied). Every pixel a listed tile holds is copied where its bit is up, within the textures (a tile the last image listed
 * may reach past this image's edge).
 */
const SP_YOUNG_COPY = wgslBlock(
  'SP_YOUNG_COPY',
  [
    listWgsl({ name: 'youngTiles', group: 0, binding: K.tiles, entry: 'u32', append: false }),
    SP_LISTED_TILE,
  ],
  `@group(0) @binding(${K.source}) var copyIn:texture_2d<u32>;
@group(0) @binding(${K.target}) var copyOut:texture_storage_2d<${F.history},write>;
@compute @workgroup_size(SP_GROUP,SP_GROUP)
fn youngCopy(@builtin(workgroup_id) wg:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_id) local:vec3u){
 let listed=spListedTile(wg,groups);
 if(!listed.listed){return;}
 let id=listed.tile*SP_GROUP+local.xy;
 if(any(id>=textureDimensions(copyOut))){return;}
 let at=vec2i(id);
 if(!spAside(textureLoad(shadingIn,at,0).y)){return;}
 textureStore(copyOut,at,textureLoad(copyIn,at,0));
}`,
)

/** The copy of the words set aside's program. */
export const youngCopyShader = () =>
  wgslProgram(`${spParams(K.params)}\n${wgslConsts({ SP_GROUP: PIXEL_TILE_SIDE })}`, [
    spCommon([1, 1]),
    spHistoryShading(K.shading),
    SP_YOUNG_COPY,
  ])
