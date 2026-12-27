import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { makeFinite3 } from '../../../../../math/src/wgsl/integer.ts'
import { computeTextureEntry } from '../../../gpu/core/computeBindings.ts'
import { ditherLight, packLight, unpackLight } from '../../../gpu/core/smallFloatWgsl.ts'
import { listWgsl } from '../../../gpu/dispatch/list.ts'
import { blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { ACCUMULATION_WGSL } from '../../../post/taa/accumulationWgsl.ts'
import { spCommon, spParams } from '../../../lighting/bounce/screen/commonWgsl.ts'
import { SP_BENT_WGSL, spHistory } from '../../../lighting/bounce/screen/historyWgsl.ts'
import { spOcclusionCells } from './occlusionCellsWgsl.ts'
import { spFresh } from './freshWgsl.ts'
import { spSurface } from './probesWgsl.ts'
import {
  PIXEL_TILE_SIDE,
  VIEW_PROBE_FORMATS as F,
  bindingTable,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { spPixelTileList } from './tileListWgsl.ts'
import { spYoungTiles } from './youngWgsl.ts'

/** What the temporal pass binds of the pixels: the image's normals and flags, this image's occlusion, the last image's
 *  history, shading and depth (their normals and frames, their depths), the ones written, the surfaces' vectors and the
 *  blue noise, and the list and marks of the tiles holding a pixel whose words are set aside (`spMarkYoung`). */
const PIXEL_BINDINGS = {
  params: [0, 'uniform'],
  normals: [1, 'float'],
  flags: [2, 'uint'],
  occlusion: [3, 'float'],
  history: [4, 'uint'],
  historyOut: [5, { store: F.history }],
  vectors: [6, 'uint'],
  shading: [7, 'uint'],
  shadingOut: [8, { store: F.shading }],
  keptDepth: [12, 'float'],
  keptDepthOut: [13, { store: F.keptDepth }],
  blue: [15, 'float'],
  giNew: [16, { store: F.nearBounce, access: 'read-only' }],
  giHistory: [17, { store: F.nearBounce, access: 'read-only' }],
  giOut: [18, { store: F.nearBounce }],
  youngTiles: [19, 'buffer'],
  youngMarks: [20, 'buffer'],
} as const

/** The temporal pass's bindings: the pixels', and what the integration of the probes left of each pixel — its light
 *  with the share of it that moves, its rough specular and its back, one texel (`VIEW_PROBE_FORMATS.integrated`) —,
 *  and, where the integration is downsampled, the texel of it each pixel reads (`offsets`). Nine sampled textures, ten
 *  with the offsets, which with the reflection group's five are under the stage's sixteen; three storage textures, the
 *  words it writes (six with the short-range illumination's three). */
export const TEMPORAL_BINDINGS = bindingTable({
  ...PIXEL_BINDINGS,
  integrated: [9, 'uint'],
  offsets: [14, 'uint'],
  pixelTiles: [21, 'buffer-read'],
})

const B = TEMPORAL_BINDINGS.at

/** The layout of the temporal pass's group: the occlusion is read as a float, or, with the bent normal, as the word that
 *  holds it; the short-range global illumination's three textures (this image's, the history's and the one written) are
 *  bound where the level gathers it (`gi`); the offsets are read where the integration is downsampled (`integrate` above
 *  one). */
export const temporalEntries = (bentNormal: boolean, integrate: number, gi = false) =>
  TEMPORAL_BINDINGS.entries
    .filter((entry) => entry.binding !== B.offsets || integrate > 1)
    .filter((entry) => gi || ![B.giNew, B.giHistory, B.giOut].includes(entry.binding))
    .map((entry) =>
      entry.binding === B.occlusion && bentNormal
        ? computeTextureEntry(B.occlusion, 'uint')
        : entry,
    )

/**
 * WHAT THE LAST IMAGE KEPT at a pixel, weighed over the four texels of its history (`spKeptOf`): the light, the rough
 * specular light and the backface's, brought from the last image's pre-exposure to this one's (`spHistoryExposure`), the occlusion with the direction of the open sky (`xyz`, `w`: `spBentUnpack`, not
 * unit once weighed), their means, and the weight held; a texel that kept none (no occlusion in its word: no lit surface
 * was there) gives none.
 */
const SP_KEPT = wgslBlock(
  'SP_KEPT',
  [unpackLight, SP_BENT_WGSL],
  `@group(0) @binding(${B.history}) var historyIn:texture_2d<u32>;
struct SpKept{light:vec3f,rough:vec3f,back:vec3f,occlusion:vec4f,held:f32,}
fn spKeptOf(h:SpHistory)->SpKept{
 var light=vec3f(0.0);
 var rough=vec3f(0.0);
 var back=vec3f(0.0);
 var occlusion=vec4f(0.0);
 var held=0.0;
 for(var i=0u;i<4u;i++){
  if(h.weights[i]>0.0){
   let word=textureLoad(historyIn,h.texel+vec2i(i32(i&1u),i32(i>>1u)),0);
   if(word.w!=0u){
    light+=unpackLight(word.x)*h.weights[i];
    rough+=unpackLight(word.y)*h.weights[i];
    back+=unpackLight(word.z)*h.weights[i];
    occlusion+=spBentUnpack(word.w)*h.weights[i];
    held+=h.weights[i];
   }
  }
 }
 if(held<=0.0){return SpKept(vec3f(0.0),vec3f(0.0),vec3f(0.0),vec4f(0.0),0.0);}
 // The light was kept under the last image's pre-exposure: brought to this image's.
 let exposed=spHistoryExposure()/held;
 return SpKept(light*exposed,rough*exposed,back*exposed,occlusion/held,held);
}`,
)

/** The short-range global illumination the last image kept where the pixel's history stands (`spKeptGi`): the colours of
 *  the four texels `h` names, by their weights, brought to this image's pre-exposure (`spHistoryExposure`), none where it has none. */
const SP_KEPT_GI = wgslBlock(
  'SP_KEPT_GI',
  [],
  `@group(0) @binding(${B.giNew}) var giNew:texture_storage_2d<${F.nearBounce},read>;
@group(0) @binding(${B.giHistory}) var giHistory:texture_storage_2d<${F.nearBounce},read>;
@group(0) @binding(${B.giOut}) var giOut:texture_storage_2d<${F.nearBounce},write>;
fn spKeptGi(h:SpHistory)->vec3f{
 var sum=vec3f(0.0);
 for(var i=0u;i<4u;i++){
  if(h.weights[i]>0.0){sum+=textureLoad(giHistory,h.texel+vec2i(i32(i&1u),i32(i>>1u))).rgb*h.weights[i];}
 }
 return sum*(spHistoryExposure()/max(dot(h.weights,vec4f(1.0)),1e-5));
}`,
)

/** The share a pixel's new sample takes of a history of `frames` (`spShareOf`, the engine's accumulation share,
 *  `accumulationShare`, of a history `longest` frames long at most): `1 / (1 + frames)`; where the new sample is not
 *  `trusted` and the history holds an image at least, it leans on four times its count and length, `1 / (1 + 4 · frames)`. */
const SP_SHARE = wgslBlock(
  'SP_SHARE',
  [ACCUMULATION_WGSL],
  `fn spShareOf(frames:f32,longest:f32,trusted:bool)->f32{
 let leans=!trusted&&frames>=1.0;
 return accumulationShare(select(frames,4.0*frames,leans),1.0,select(longest,4.0*longest,leans)+1.0);
}`,
)

/** The words a pixel sets aside (`spAsideOf`): its frames word `code` with the bit `SP_ASIDE` up where its history is
 *  young, light's or occlusion's (`spYoungSettled`), or, while the view of the history's frames is drawn
 *  (`SP_FLAG_HISTORY_VIEW`), whatever it holds — and only where the young history's words are held
 *  (`SP_FLAG_YOUNG_HISTORY`). The young tiles the temporal pass lists (`spMarkYoung`): the tile of a pixel whose word
 *  holds the bit is marked, and appended to the list by the first of its pixels to mark it (`spYoungTiles`). A
 *  workgroup is a tile (`SP_GROUP` is `PIXEL_TILE_SIDE`): its first pixel to set its words aside alone marks the tile
 *  (`spTileMarked`, the workgroup's, cleared by its first thread before the pass's barrier). */
const SP_MARK_YOUNG = wgslBlock(
  'SP_MARK_YOUNG',
  [
    spYoungTiles(B.youngMarks),
    listWgsl({ name: 'youngTiles', group: 0, binding: B.youngTiles, entry: 'u32', append: true }),
  ],
  `fn spAsideOf(code:u32)->u32{
 let young=min(spFramesHeld(code),spOcclusionFramesHeld(code))<spYoungSettled();
 return code|select(0u,SP_ASIDE,spFlag(SP_FLAG_YOUNG_HISTORY)&&(young||spFlag(SP_FLAG_HISTORY_VIEW)));
}
var<workgroup> spTileMarked:atomic<u32>;
fn spMarkYoung(pixel:vec2u,code:u32){
 if(!spAside(code)){return;}
 if(atomicOr(&spTileMarked,1u)!=0u){return;}
 let tile=spPixelTile(pixel);
 if(atomicOr(&youngMarks[spYoungMark(tile)],1u)!=0u){return;}
 let slot=youngTilesAppend(1u,1u);
 youngTiles.entries[slot]=tile.x|(tile.y<<16u);
}`,
)

/** The temporal kernel's head: its targets, its pixel and its surface (one that is no lit surface written and left),
 *  the occlusion's texel and the light the integration left. */
const spTemporalHead = (gi: boolean) =>
  `@group(0) @binding(${B.historyOut}) var historyOut:texture_storage_2d<${F.history},write>;
@group(0) @binding(${B.shadingOut}) var shadingOut:texture_storage_2d<${F.shading},write>;
@group(0) @binding(${B.keptDepthOut}) var keptDepthOut:texture_storage_2d<${F.keptDepth},write>;
@compute @workgroup_size(SP_GROUP,SP_GROUP)
fn temporal(@builtin(workgroup_id) group:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_id) inGroup:vec3u,@builtin(local_invocation_index) lane:u32){
 // A workgroup a tile of pixels of the list (\`spListedPixelTile\`): a tile that showed no surface in this image nor the two before holds
 // zeros in both textures it is written into in turn, and is left be.
 let listed=spListedPixelTile(group,groups);
 if(listed.z==0u){return;}
 let id=vec3u(listed.xy*SP_GROUP+inGroup.xy,0u);
 // Where the integration applied the occlusion to the light already, the history keeps none of it.
 let occluded=spFlag(SP_FLAG_OCCLUSION)&&!spFlag(SP_FLAG_OCCLUSION_IN_INTEGRATION);
 // Whether the occlusion's neighbourhood clamps its history (an occlusion searched and kept in time, the clamp's scale
 // above zero): there the occlusion keeps its own count, which the light's motion leaves whole, an occluder that moved
 // being followed by the clamp; else the share of the light that moves cuts it.
 let clamps=occluded&&spFlag(SP_FLAG_OCCLUSION_TEMPORAL)&&sp.occlusion.w>0.0;
 // THE WORKGROUP'S OCCLUSION CELLS (\`spFillCells\`), read once for its pixels where a pick weighs them (a downsampled
 // occlusion) or a neighbourhood is taken (the clamp, the young history's words), every thread its share before any reads.
 let cells=occluded&&(SP_OCCLUSION_DOWNSAMPLE>1u||clamps||spFlag(SP_FLAG_YOUNG_HISTORY));
 if(cells){spFillCells(id.xy,lane);}
 if(lane==0u){atomicStore(&spTileMarked,0u);}
 workgroupBarrier();
 if(any(id.xy>=sp.size.xy)){return;}
 let at=vec2i(id.xy);
 let local=vec2u(lane%SP_GROUP,lane/SP_GROUP);
 let s=spSurfaceAt(id.xy);
 // A pixel that is no lit surface keeps no light, but the depth it showed.
 if(!s.lit){
  textureStore(historyOut,at,vec4u(0u));
  ${gi ? 'textureStore(giOut,at,vec4f(0.0));\n  ' : ''}textureStore(shadingOut,at,vec4u(0u));
  textureStore(keptDepthOut,at,vec4f(s.z,0.0,0.0,0.0));
  return;
 }
 // @cut surface keep: if(s.z+s.P.x+s.N.y+select(0.0,1.0,s.foliage)<-1e30){textureStore(keptDepthOut,at,vec4f(1.0));}
 let longest=f32(sp.counts.x);
 // The texel of the occlusion a pixel reads and the depth test of its history are drawn at the stochastic lighting's
 // frame, the words' dither at the probes' gather state's.
 let noise=blueNoiseScalar(id.xy,sp.frames.z);
 let dither=blueNoiseScalar(id.xy,sp.frames.x);
 var pick=SpOcclusionPick(vec2i(0),vec2i(0),true);
 if(occluded){pick=spOcclusionCell(at,s,noise);}
 let fresh=spFreshAt(at);
 let integrated=spFreshOf(fresh.texel);
 // A light the probes only estimated, no probe standing on the pixel's plane (its noise below zero, \`SpPicked.estimated\`).
 let estimated=integrated.noise<0.0;
 let freshLight=integrated.light;
 // @cut fresh keep: if(freshLight.x+freshLight.w+integrated.rough.y+integrated.back.z+f32(pick.cell.x+pick.moved.y)+select(0.0,1.0,fresh.valid)+dither+longest<-1e30){textureStore(keptDepthOut,at,vec4f(1.0));}
`

/** The temporal kernel's counts: the history reprojected, the images its light holds and the share of that light that moves,
 *  and the occlusion's count. */
const SP_TEMPORAL_KEPT = ` let h=spReproject(id.xy,s.P,s.N,s.foliage,noise);
 let kept=spKeptOf(h);
 // @cut reproject keep: if(kept.light.x+kept.rough.y+kept.back.z+kept.occlusion.w+kept.held+h.weights.y<-1e30){textureStore(keptDepthOut,at,vec4f(1.0));}
 // The light's count: the images the history holds and this one, the longest at most, cut by the share of the light that moves
 // (\`spFastAmount\`: this image's, or the history's where it is more, held to its most) to \`(1 − fast) · longest\`: the count the
 // light is blended by and kept for the next image; none with no history. The occlusion's own count is cut alike where no clamp holds it.
 // This image's share is kept wherever the history is read, a pixel that holds none too.
 var frames=0.0;
 var fast=0.0;
 var occlusionFrames=0.0;
 let amount=select(0.0,spFastAmount(abs(freshLight.a)),spFlag(SP_FLAG_TEMPORAL));
 if(kept.held>0.0){
  let before=spHistoryKept(h);
  fast=max(amount,min(before.y,sp.motion.z));
  frames=min(min(before.x+1.0,longest),(1.0-fast)*longest);
  let own=min(before.z+1.0,longest);
  occlusionFrames=select(min(own,(1.0-fast)*longest),own,clamps);
 }
 // @cut history keep: if(frames+amount+fast+occlusionFrames<-1e30){textureStore(keptDepthOut,at,vec4f(1.0));}`

/** The temporal kernel's light: this image's read of the probes blended with the pixel's history. */
const SP_TEMPORAL_LIGHT = ` let reading=freshLight.a>0.0&&fresh.valid;
 // The occlusion is trusted where the light was read and an occlusion texel could stand for the pixel.
 let trusted=reading&&pick.valid;
 // THE LIGHT, its rough specular and its back: the history's, this image's read entering at one over one and the count
 // (\`spShareOf\`), at one over one and four times it where the pixel read none; with no history, this image's read alone.
 var light=freshLight.rgb;
 var rough=integrated.rough;
 var back=integrated.back;
 if(kept.held>0.0){
  let share=spShareOf(frames,longest,reading);
  light=mix(kept.light,light,share);
  rough=mix(kept.rough,rough,share);
  back=mix(kept.back,back,share);
 }
 // The history keeps the occlusion as the search found it: the strength a pixel with backface diffuse light takes it at is the lighting's.
 var occlusion=select(vec4f(0.0,0.0,1.0,1.0),spOcclusionTexel(pick.cell),occluded);`

/** The temporal kernel's occlusion: its neighbourhood, its history held to it and blended. */
const spTemporalOcclusion = (bentNormal: boolean, gi: boolean) =>
  `${gi ? ' var gathered=select(vec3f(0.0),textureLoad(giNew,pick.cell).rgb,occluded);\n' : ''} // The occlusion's neighbourhood this image: the box the clamp holds a history to, and what the young history's filter
 // holds a young pixel's neighbours to — taken where the clamp holds a history, and wherever the occlusion searched is
 // young, a pixel with no history first of all. Its mean and its deviation are kept beside the counts.
 let hooded=(clamps&&kept.held>0.0)||(occluded&&spFlag(SP_FLAG_YOUNG_HISTORY)&&occlusionFrames<spYoungSettled());
 var hood=array<vec4f,2>(vec4f(0.0),vec4f(0.0));
 if(hooded){hood=spOcclusionHood(pick,local,s);}
 // THE OCCLUSION'S OWN SAMPLE where its clamp holds it: its neighbourhood's mean, the box's centre, not its one texel (one
 // draw of two slices and three steps a side, which under a mover spread over the whole range from texel to texel).
 if(hooded&&clamps){occlusion=hood[0];}
 if(kept.held>0.0){
  var historyOcclusion=${bentNormal ? 'kept.occlusion' : 'vec4f(0.0,0.0,1.0,kept.occlusion.w)'};
  if(clamps){
   let spread=hood[1]*sp.occlusion.w;
   let unclamped=historyOcclusion.w;
   historyOcclusion=clamp(historyOcclusion,hood[0]-spread,hood[0]+spread);
   // A history the clamp moved holds this image's neighbourhood, not its images: past a dead zone of the box's own spread
   // (and a step of the word), which the micro-clamps of a still view's noise stay under, how far it moved cuts the
   // occlusion's count, wholly at twice that. Where a mover stands over or beside the pixel — a tenth of its probes' rays
   // at least on moving surfaces — the zone is the word's step alone: a history the box moves there holds an occluder
   // that moved on. A far mover a few rays in a hundred see moves no occluder of the pixel: the zone whole there.
   let stirred=sp.motion.z>0.0&&fast>=sp.motion.z;
   let dead=select(spread.w,0.0,stirred)+1.0/255.0;
   occlusionFrames=min(occlusionFrames,longest*(1.0-saturate((abs(historyOcclusion.w-unclamped)-dead)/dead)));
  }
  occlusion=select(occlusion,mix(historyOcclusion,occlusion,spShareOf(occlusionFrames,longest,trusted)),spFlag(SP_FLAG_OCCLUSION_TEMPORAL));
${gi ? '  gathered=mix(spKeptGi(h),gathered,spShareOf(frames,longest,trusted&&!estimated));\n' : ''} }
 // @cut blend keep: if(light.x+rough.y+back.z+occlusion.w+occlusion.x<-1e30){textureStore(keptDepthOut,at,vec4f(1.0));}
`

/** The temporal kernel's words written: the light and the occlusion the lighting reads, the counts and the depth. */
const spTemporalWritten = (bentNormal: boolean, gi: boolean) =>
  ` let direction=${bentNormal ? 'select(s.N,normalize(occlusion.xyz),dot(occlusion.xyz,occlusion.xyz)>1e-8)' : 's.N'};
 let noHistory=!reading&&kept.held<=0.0;
 let word=vec4u(
  packLight(ditherLight(max(makeFinite3(light),vec3f(0.0)),dither)),
  packLight(ditherLight(max(makeFinite3(rough),vec3f(0.0)),dither)),
  packLight(ditherLight(max(makeFinite3(back),vec3f(0.0)),dither)),
  spBentPack(direction*clamp(occlusion.w,1.0/255.0,1.0)));
 // @cut pack keep: if(f32(word.x^word.y^word.z^word.w)+select(0.0,1.0,noHistory)<-1e30){textureStore(keptDepthOut,at,vec4f(1.0));}
 textureStore(historyOut,at,select(word,vec4u(0u),noHistory));
 let neighbourhood=select(0u,spDeviationOf(hood[1].w)|spHoodMeanOf(hood[0].w),hooded);
 let code=spAsideOf(select(spFramesOf(frames,amount,occlusionFrames)|neighbourhood,0u,noHistory));
${gi ? ' textureStore(giOut,at,vec4f(select(gathered,vec3f(0.0),noHistory),0.0));\n' : ''} textureStore(shadingOut,at,vec4u(spShadingPack(s.N,s.foliage),code,0u,0u));
 textureStore(keptDepthOut,at,vec4f(s.z,0.0,0.0,0.0));
 spMarkYoung(id.xy,code);
}`

/**
 * THE TEMPORAL PASS: each pixel's light, rough specular and back — this image's read of the probes (`spFreshAt`, what
 * the integration left of it, `integratePassWgsl.ts`) — and its near occlusion, each blended with its history: the one
 * place the past of the indirect light is kept, the probes keeping none of theirs. The history is where the pixel's surface
 * was in the last image (`spReproject`: its four texels, bilinear, each kept only where its own depth is the one
 * the point is expected at and it has backface diffuse light as the pixel does).
 * - THE LIGHT'S COUNT, up to `sp.counts.x` (`viewProbeMaxFramesAccumulated`): the images its history holds and this one,
 *   cut where the light moves — the share of it that moves (`spFastAmount`: past a fifth, over `viewProbeFastUpdateFraction`,
 *   to `viewProbeMaxFastUpdate` at most; the history's own share, held to that most, where it is more) leaves
 *   `(1 − share) · longest` images at most. The light, the rough specular and the back take this image's read at one over one
 *   and that count, at one over one and four times it where the pixel read no probe (`spShareOf`); with no history, this
 *   image's read whole. The cut count is the one kept, with this image's share of moving light.
 * - THE OCCLUSION'S COUNT, its own, its new sample entering at the same law (leaning on four times its count where the
 *   light read no probe or no occlusion texel could stand for the pixel). Where the occlusion's 3 × 3 clamp holds it
 *   (`viewProbeOcclusionClampScale` above zero) it is cut by how far the clamp moved it past a dead zone of the box's
 *   deviation and a step of the word (the step alone where a mover stands over or beside the pixel: the share of the light
 *   that moves at its most); where no clamp holds it, by the light's share that moves, as the short-range illumination's is.
 * - Where the clamp holds the occlusion, its fresh sample is its 3 × 3's mean, not the pixel's one texel; its mean and
 *   deviation are kept beside the frames (`spHoodMeanOf`, `spDeviationOf`) wherever the neighbourhood is taken, for the
 *   young history's filter.
 * - A pixel that read no probe and holds no history keeps nothing (the young history's filter gives it its neighbours' words).
 * The pixel's normal with its kind, its counts with the share that moves, the device depth it showed (whatever its
 * surface) are kept for the next image, its light, rough specular, back and occlusion in the words the lighting reads
 * (the occlusion's direction, with the bent normal, the unit direction of the blend; else the surface's own normal).
 * Where the integration applied the occlusion to the light already the history keeps no occlusion: its amount is one. A
 * pixel on no lit surface keeps no light. Where a count is young the frames word sets the pixel's words aside
 * (`spAsideOf`, `SP_ASIDE`) and its tile is listed (`spMarkYoung`) for the young history's filter (`youngWgsl.ts`).
 */
const spTemporal = (bentNormal: boolean, integrate: number, gi: boolean) =>
  wgslBlock(
    `SP_TEMPORAL(${bentNormal}, ${integrate}, ${gi})`,
    [
      spFresh(integrate, B.integrated, B.offsets),
      ...(gi ? [SP_KEPT_GI] : []),
      spOcclusionCells(B.occlusion, bentNormal),
      SP_KEPT,
      SP_BENT_WGSL,
      packLight,
      ditherLight,
      makeFinite3,
      SP_SHARE,
      SP_MARK_YOUNG,
    ],
    [
      spTemporalHead(gi),
      SP_TEMPORAL_KEPT,
      SP_TEMPORAL_LIGHT,
      spTemporalOcclusion(bentNormal, gi),
      spTemporalWritten(bentNormal, gi),
    ].join('\n'),
  )

/** The temporal pass's program over the occlusion's `downsample` (kept with the bent normal where `bentNormal`) and
 *  `samples` of a tile, blending the light the probes' integration left, run at the reduction `integrate`. */
export const temporalShader = (
  downsample: number,
  samples: readonly [number, number],
  bentNormal: boolean,
  integrate: number,
  gi = false,
) =>
  wgslProgram(
    `${spParams(B.params)}
${wgslConsts({ SP_OCCLUSION_DOWNSAMPLE: downsample, SP_GROUP: PIXEL_TILE_SIDE })}`,
    [
      spCommon(samples),
      spSurface(B.normals, B.flags),
      spHistory(B.shading, B.keptDepth, B.vectors),
      blueNoiseWgsl(0, B.blue),
      spPixelTileList(B.pixelTiles),
      spTemporal(bentNormal, integrate, gi),
    ],
  )
