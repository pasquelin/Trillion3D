import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { makeFinite3 } from '../../../../../math/src/wgsl/integer.ts'
import {
  clipToFramebuffer,
  ndcToPixel,
  pixelToNdc,
  screenEdgeVignette,
  slabPerspective,
} from '../../../../../math/src/wgsl/projection.ts'
import { interleavedGradientNoise } from '../../../../../math/src/wgsl/sampling.ts'
import { listWgsl } from '../../../gpu/dispatch/list.ts'
import { WORKGROUP_THREADS } from '../../../gpu/dispatch/grid.ts'
import { ditherLight, packLight } from '../../../gpu/core/smallFloatWgsl.ts'
import { PIXEL_MODEL, pixelModelOf } from '../../../materials/surface/pixelModel.ts'
import { SUBSURFACE_FLAG } from '../../../materials/surface/subsurface.ts'
import { SURFACE_MODEL_MASK, UNLIT_FLAG } from '../../../materials/surface/surfaceModelWord.ts'
import { blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { SCREEN_MARCH_WGSL } from '../../../visibility/hiz/gpu/screenMarch.ts'
import { SCREEN_MARCH_END_WGSL } from '../../../visibility/hiz/gpu/screenMarchBase.ts'
import type { MarchLanes } from '../../../visibility/hiz/gpu/screenMarchLanes.ts'
import { screenTraceDepthThresholdScale } from '../../../lighting/distanceField/representationWgsl.ts'
import {
  castFunctionWgsl,
  SS_FURTHEST_WGSL,
} from '../../../lighting/screenSpaceTracing/rayCastWgsl.ts'
import { REFLECTION_CONSTANTS_WGSL } from '../../../lighting/reflections/constantsWgsl.ts'
import {
  REFLECTION_DEPTH_BINDING,
  REFLECTION_GROUP,
} from '../../../lighting/rays/view/viewLayout.ts'
import { spCompact, type SceneCompaction } from '../../../lighting/rays/compactWgsl.ts'
import { spCommon, spParams } from '../../../lighting/bounce/screen/commonWgsl.ts'
import { spHistoryDepth } from '../../../lighting/bounce/screen/historyWgsl.ts'
import { SP_CACHE_DITHER, spProbes } from './probesWgsl.ts'
import { spReuse, spReusedRays } from './reuseWgsl.ts'
import {
  VIEW_PROBE_FORMATS as F,
  PROBE_PIXEL_BINDINGS,
  bindingTable,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { STILL_PAST_WGSL, spVectors } from '../../../lighting/bounce/screen/vectorsWgsl.ts'
import {
  SP_THIN_FEATURE,
  SP_FIXED_TOLERANCE,
} from '../../../lighting/bounce/screen/traceFeatureWgsl.ts'
import { VIEW_PRE_EXPOSED_WGSL } from '../../../post/exposure/preWgsl.ts'

/** The screen trace's bindings: the probes' records and pixels, the ray words, the last image's pixels (their depths, the ones it
 *  was lit at) and the surfaces' vectors, the radiance and ends written, the list the rays the screen left are
 *  appended to. */
export const TRACE_SCREEN_BINDINGS = bindingTable({
  ...PROBE_PIXEL_BINDINGS,
  ray: [5, 'uint'],
  keptDepth: [6, 'float'],
  vectors: [7, 'uint'],
  radiance: [8, { store: F.trace }],
  hit: [9, { store: F.hit }],
  historyInfo: [10, 'float'],
  historyGather: [11, 'float'],
  sceneRays: [12, 'buffer'],
  flags: [13, 'uint'],
  blue: [14, 'float'],
  disocclusion: [15, 'buffer-read'],
  moving: [16, 'buffer-read'],
  historyOpen: [17, 'float'],
})

const S = TRACE_SCREEN_BINDINGS.at
/** What the screen's stage reads of the last image for the probes that reuse it, where they are traced a share an image. */
const REUSED: readonly number[] = [S.historyInfo, S.historyGather, S.disocclusion, S.moving]
/** The entries of the screen trace's group, the last image's with them where the probes are traced a share an image (`amortized`), its extra
 *  occlusion too where they keep one (`extraAo`). */
export const traceScreenEntries = (amortized: boolean, extraAo: boolean) =>
  TRACE_SCREEN_BINDINGS.entries.filter(({ binding }) =>
    binding === S.historyOpen ? amortized && extraAo : amortized || !REUSED.includes(binding),
  )

/** The list of the rays the screen left to the scene, as the screen stage appends to it. */
const SCENE_RAYS_LIST = listWgsl({
  name: 'sceneRays',
  group: 0,
  binding: S.sceneRays,
  entry: 'u32',
  append: true,
})

/** The ray a trace texel stands for: its direction from the probe, by the octahedron texel the ray word names
 *  (or the texel itself, with no importance sampling) and the point of it the tile's blue noise picks. A kernel that
 *  reads it names the ray words at `words` — a sampled texture, or, where `stored`, a texture read as the storage it is written
 *  through: no sampled texture of the stage's sixteen spent on it —, the probes' pixels at `pixels` and the blue noise at `noise`;
 *  `spRayWordAt` reads a ray word. */
export const spRays = (words: number, pixels: number, noise: number, stored = false) =>
  wgslBlock(
    `spRays(${words}, ${pixels}, ${noise}, ${stored})`,
    [blueNoiseWgsl(0, noise), SP_CACHE_DITHER],
    `${
      stored
        ? `@group(0) @binding(${words}) var rayWords:texture_storage_2d<${F.ray},read>;
fn spRayWordAt(at:vec2i)->u32{return textureLoad(rayWords,at).r;}`
        : `@group(0) @binding(${words}) var rayWords:texture_2d<u32>;
fn spRayWordAt(at:vec2i)->u32{return textureLoad(rayWords,at,0).r;}`
    }
@group(0) @binding(${pixels}) var<storage,read> probePixels:array<u32>;
/** The texel the noise of the ray \`t\` of the probe \`index\` is drawn at: the tile the probe stands in (\`spProbeTile\`, from its pixel, never its
 *  atlas row — the adaptive probes are numbered in the order the threads reached them, which differs from run to run —, so a view casts the same
 *  rays every run), its rays side by side. */
fn spRayNoiseTexel(index:u32,t:vec2u)->vec2u{
 return spProbeTile(index,probePixels[index])*SP_TRACE+t;
}
fn spRayDirection(atlas:vec2u,t:vec2u,index:u32)->vec3f{
 var coord=t;
 var size=f32(SP_TRACE);
 if(spFlag(SP_FLAG_IMPORTANCE)){
  let word=spRayWordAt(vec2i(atlas*SP_TRACE+t));
  coord=spRayCoord(word);
  size=f32(spRayMip(spRayLevel(word),SP_TRACE));
 }
 return equalAreaDecode((vec2f(coord)+blueNoiseVec2(spProbeTile(index,probePixels[index]),sp.mode.w))/size);
}`,
  )

/**
 * WHERE A HIT WAS IN THE LAST IMAGE, and what it moved by: the device position its surface's vector names
 * (`spMotionOf`) — for a surface that does not move by itself, the pixel it was found at, where the camera's motion alone carries
 * it (`stillPast`). Then its texel (held in the image, as a clamped point read is), the clip position it is expected at there (a moving hit's
 * depth moved with it, `spStoodClip`), whether the
 * hit is kept there (its vignette over the noise: a share of them dropped as the hit nears the edge, in this image and in the last).
 */
export const SP_HIT_HISTORY = wgslBlock(
  'SP_HIT_HISTORY',
  [STILL_PAST_WGSL, ndcToPixel, pixelToNdc, screenEdgeVignette],
  `struct SpHistoryHit{texel:vec2i,expected:vec4f,speed:f32,kept:bool,}
fn spHitHistory(H:vec3f,hitPoint:vec3f,noise:f32)->SpHistoryHit{
 var out=SpHistoryHit(vec2i(0),vec4f(0.0),0.0,false);
 let expected=reflectionView.radianceViewProj*vec4f(hitPoint,1.0);
 if(expected.w<=0.0){return out;}
 let motion=spMotionOf(vec2i(floor(H.xy)),hitPoint,stillPast(expected));
 let stood=spStoodClip(motion,hitPoint,expected);
 if(stood.w<=0.0){return out;}
 let last=vec2i(reflectionView.radiance.xy)-vec2i(1);
 let texel=clamp(vec2i(floor(ndcToPixel(motion.ndc,reflectionView.radiance.xy))),vec2i(0),last);
 let vignette=min(screenEdgeVignette(pixelToNdc(H.xy,view.viewport.xy)),screenEdgeVignette(motion.ndc));
 return SpHistoryHit(texel,stood,motion.speed,vignette>=noise);
}`,
)

/**
 * THE FIXED-STEP CAST'S SHARED PARTS (`SP_FIXED_CAST`), for the passes that cast rays over the furthest depth from a point of the screen (the probes' fixed-step trace, the near occlusion's stochastic hemisphere): `ssFurthest`, the furthest depth of the pyramid at a view texture coordinate and mip of the chain that starts at half the image's size — the finished
 * depth's where the pyramid is built with the planes, else the culling layer's, the same depth —, `spFixedWide`, the world length of `pixels` of the image's width at a point's depth, and
 * `spFixedRay`, the screen-space ray (`SsRay`) from a point along a direction over at most `reach` (and 95 % of its depth toward the eye), its step taken back to the border of the image,
 * its tolerance `spFixedTolerance` with `slope`.
 */
export const SP_FIXED_CAST = wgslBlock(
  'SP_FIXED_CAST',
  [
    castFunctionWgsl(false, true),
    SS_FURTHEST_WGSL,
    SP_FIXED_TOLERANCE,
    SCREEN_MARCH_END_WGSL,
    slabPerspective,
  ],
  `fn spFixedWide(P:vec3f,pixels:f32)->f32{
 let slab=reflectionView.slab;
 return pixels*slab.x*select(1.0,(reflectionView.viewProj*vec4f(P,1.0)).w,slabPerspective(slab));
}
fn spFixedRay(P:vec3f,d:vec3f,reach:f32,slope:f32)->SsRay{
 let slab=reflectionView.slab;
 let startClip=reflectionView.viewProj*vec4f(P,1.0);
 let toward=reflectionView.viewProj*vec4f(d,0.0);
 let ends=select(select(1e30,0.95*(slab.y-startClip.z)/toward.z,toward.z>0.0),select(1e30,-0.95*startClip.w/toward.w,toward.w<0.0),slabPerspective(slab));
 let span=min(reach,ends);
 let start=startClip.xyz/startClip.w;
 let endClip=reflectionView.viewProj*vec4f(P+d*span,1.0);
 var step=endClip.xyz/endClip.w-start;
 step*=screenMarchEnd(start.xy*vec2f(0.5,-0.5)+vec2f(0.5),step.xy*vec2f(0.5,-0.5),vec2f(1.0));
 return SsRay(start,step,spFixedTolerance(start.z,step.z,span,slope),true);
}`,
)

/** The screen's cast of a probe's ray (its begin and its march): the ray's span and where it crosses the framebuffer, and the march along it. */
const screenCastText = (lanes: MarchLanes) => `const SP_CLEAN_MISS_OFFSET:f32=0.02;
@group(0) @binding(${S.flags}) var sceneFlags:texture_2d<u32>;
/** What the screen answers: whether it did, whether what it met moves against the probe (\`spHitMoving\`), the radiance of the last image
 *  at the hit, the distance. */
struct SpSeen{hit:bool,moving:bool,radiance:vec3f,distance:f32,}
/** A probe's ray before its march: whether the screen is traced along it at all (\`live\`), where it leaves the probe, its clip positions, the span it may go, the way it
 *  crosses the framebuffer (\`S0\`, \`delta\`, \`end\`) and the scale and thickness of the surface it is marched against. */
struct SpScreenCast{live:bool,origin:vec3f,A:vec4f,B:vec4f,span:f32,S0:vec3f,delta:vec3f,end:f32,scale:f32,thickness:f32,}
fn spScreenNone()->SpScreenCast{
 return SpScreenCast(false,vec3f(0.0),vec4f(0.0),vec4f(0.0),0.0,vec3f(0.0),vec3f(0.0),0.0,1.0,1.0);
}
/** The begin of the screen stage: the ray's cast (\`aimed\`), not live where the screen is not traced along it. */
fn spScreenBegin(probe:SpProbe,pixel:vec2u,d:vec3f)->SpScreenCast{
 var aimed=spScreenNone();
 // A RAY INTO THE PROBE'S OWN SURFACE (below its plane) is not the screen's: it meets that surface at once, a crossing the march's
 // untested first step hides (#1598). Marched, it was taken by the face the image shows behind it — its own a few pixels from a
 // convex edge, the face across the edge a pixel or two from it — whose light the pixels across the edge, which read the probe within
 // their plane's tolerance (\`spBehind\`), took into their own hemisphere: a tall box's lit side bled into its dark front, for ever (the
 // importance sampling drew the bright direction again). The scene stage answers it from its own start, a bias off along the
 // normal and the ray (\`spMarch\`): the surface there, or, near a convex edge, what lies past the edge. A sheet lit through its back
 // casts its back rays to the scene as before; hair, whose normal bounds no solid, keeps its rays unless the setting keeps it out.
 if(((probe.foliage||!probe.hair)&&dot(probe.N,d)<0.0)||(probe.hair&&spFlag(SP_FLAG_SKIP_HAIR_HITS))){return aimed;}
 let flags=textureLoad(sceneFlags,vec2i(pixel),0).r;
 let z=hizOpaqueDepth(vec2i(pixel));
 let corner=worldAt(vec2f(pixel)+vec2f(1.0),z);
 var origin=probe.P+probe.N*(abs(dot(corner-probe.P,probe.N))*2.0);
 if(probe.hair){origin+=d*sp.screen.x;}
 let A=reflectionView.viewProj*vec4f(origin,1.0);
 if(A.w<=0.0||any(abs(A.xy)>vec2f(A.w))){return aimed;}
 let size=view.viewport.xy;
 let toward=reflectionView.viewProj*vec4f(d,0.0);
 // A ray toward the eye ends where its depth is a hundredth of its origin's view depth, under either projection: a perspective's clip w is the
 // view depth; an orthographic one's is the gap of the device depth to the eye's plane (\`slab.y\`), which the ray's rise (\`toward.z\`) closes.
 let ends=select(select(1e30,0.99*(reflectionView.slab.y-A.z)/toward.z,toward.z>0.0),select(1e30,-0.99*A.w/toward.w,toward.w<0.0),slabPerspective(reflectionView.slab));
 let span=min(spMaxTrace(),ends);
 let S0=clipToFramebuffer(A,size);
 let B=A+toward*span;
 let delta=clipToFramebuffer(B,size)-S0;
 let end=screenMarchEnd(S0.xy,delta.xy,size);
 let scale=screenTraceDepthThresholdScale(flags,sp.trace.x);
 let thickness=select(REFLECTION_THICKNESS,sp.tuning.w/reflectionView.slab.x,slabPerspective(reflectionView.slab))*scale;
 aimed=SpScreenCast(true,origin,A,B,span,S0,delta,end,scale,thickness);
 return aimed;
}
/** The march of the screen along a aimed, \`live\` false for a thread with no ray to march, which still takes part in it where the march counts the lanes still walking (\`screenMarchLanes.ts\`). */
fn spScreenMarch(aimed:SpScreenCast${lanes === 'none' ? '' : ',occupancy:u32'})->ScreenHit{
 return screenMarch(aimed.S0,aimed.delta,select(0.0,aimed.end,aimed.live),aimed.thickness,sp.tuning.w*aimed.scale,reflectionView.slab,sp.counts.z,spFlag(SP_FLAG_FULL_RES_DEPTH)${lanes === 'none' ? '' : ',occupancy'});
}`

/** What the screen answers of the ray once marched: the last image's radiance at a hit, and the end of the stage. */
const screenAnswerText = `/** What the last image answers of a hit of the screen at \`H\` (framebuffer position and device depth), world point \`hitPoint\`, \`seen\` holding its distance: dropped near the border of
 *  this image or of the last, where the last image shows another surface there, or on a surface the settings keep the probes from; else the radiance of the last image. */
fn spScreenHit(probe:SpProbe,H:vec3f,hitPoint:vec3f,d:vec3f,noise:f32,seen0:SpSeen)->SpSeen{
 var seen=seen0;
 let previous=spHitHistory(H,hitPoint,noise);
 if(!previous.kept){return seen;}
 // A perspective's device depth falls with distance: past a few metres the setting alone would pass any surface, so the gap is held to a tenth of the depth too.
 let tolerance=select(sp.tuning.z,min(sp.tuning.z,0.1*previous.expected.z/previous.expected.w),slabPerspective(reflectionView.slab));
 if(spDeviceGap(spKeptDepth(previous.texel),previous.expected)>=tolerance*mix(0.5,2.0,noise)){return seen;}
 if(spFlag(SP_FLAG_SKIP_FOLIAGE_HITS)||spFlag(SP_FLAG_SKIP_HAIR_HITS)||spFlag(SP_FLAG_SKIP_UNLIT_HITS)){
  let hitFlags=textureLoad(sceneFlags,vec2i(floor(H.xy)),0).r;
  if(spFlag(SP_FLAG_SKIP_FOLIAGE_HITS)&&((hitFlags&${SUBSURFACE_FLAG}u)!=0u||pixelModelOf(hitFlags)==${PIXEL_MODEL.subsurface}u)){return seen;}
  if(spFlag(SP_FLAG_SKIP_HAIR_HITS)&&pixelModelOf(hitFlags)==${PIXEL_MODEL.hair}u){return seen;}
  if(spFlag(SP_FLAG_SKIP_UNLIT_HITS)&&(hitFlags&${SURFACE_MODEL_MASK}u)==${UNLIT_FLAG}u){return seen;}
 }
 seen.hit=true;
 // The last image holds its light multiplied by the pre-exposure it was lit with: taken out; the sky light that leaks onto the hit joins it.
 seen.radiance=max(makeFinite3(textureLoad(reflectionImage,previous.texel,0).rgb),vec3f(0.0))*reflectionView.radiance.w+spSkyLeak(d,seen.distance);
 seen.moving=spHitMoving(probe,previous.speed);
 return seen;
}
/** The end of the screen stage: what the screen answers of a live ray (\`aimed\`), \`marched\` its march. */
fn spScreenEnd(probe:SpProbe,aimed:SpScreenCast,marched:ScreenHit,d:vec3f,noise:f32)->SpSeen{
 var seen=SpSeen(false,false,vec3f(0.0),0.0);
 let origin=aimed.origin;
 let A=aimed.A;
 let B=aimed.B;
 let span=aimed.span;
 let S0=aimed.S0;
 let delta=aimed.delta;
 let end=aimed.end;
 let size=view.viewport.xy;
 if(marched.t<0.0||marched.plane.x<=0.0){
  // The point the march stopped at: a share of the screen's way turned into the share of the clip's.
  let stop=select(marched.t,marched.above,marched.t<0.0);
  let along=stop*A.w/(stop*A.w+(1.0-stop)*max(B.w,1e-6));
  seen.distance=min(distance(origin+d*(span*along),probe.P)+SP_CLEAN_MISS_OFFSET,spMaxTrace());
  return seen;
 }
 let H=S0+delta*marched.t;
 let hitPoint=worldAt(H.xy,H.z);
 seen.distance=min(distance(hitPoint,probe.P),spMaxTrace());
 if(sp.trace.y>0.0&&spThinFeature(S0,delta,end,marched.t,size,sp.trace.y)){return seen;}
 return spScreenHit(probe,H,hitPoint,d,noise,seen);
}`

/** The fixed-step trace, where the screen is not walked hierarchically. */
const screenFixedText = (hierarchical: boolean) =>
  `${
    hierarchical
      ? ''
      : `/** The screen's answer by a fixed number of steps over the furthest depth (\`ssCast\`, 16 steps from the pyramid's first level, a rough surface of 0.2, stopping at the first
 *  sample behind a surface), the ray cast from the probe's own point over at most a fifth of the screen's width at its depth, ending short of the eye plane (95 % of its depth),
 *  starting a step offset by the noise of its texel \`coord\`: a hit that is no uncertain one goes through the same checks as the hierarchical walk's (\`spScreenHit\`). */
fn spScreenTraceFixed(probe:SpProbe,pixel:vec2u,d:vec3f,noise:f32,coord:vec2u)->SpSeen{
 var seen=SpSeen(false,false,vec3f(0.0),0.0);
 let aimed=spScreenBegin(probe,pixel,d);
 if(!aimed.live){return seen;}
 let size=view.viewport.xy;
 let ray=spFixedRay(probe.P,d,min(spMaxTrace(),spFixedWide(probe.P,0.2*size.x)),2.0*aimed.scale);
 let traced=ssCast(ray,0.2,16u,interleavedGradientNoise(vec2f(coord)+vec2f(0.5),0.0)-0.9,1.0);
 let hit=traced.found&&!traced.uncertain;
 let H=vec3f(traced.hit.xy*size,traced.hit.z);
 let hitPoint=worldAt(H.xy,H.z);
 // A ray that stopped behind a surface writes no distance: the word stays zero.
 if(traced.uncertain&&!hit){return seen;}
 seen.distance=min(distance(hitPoint,probe.P)+select(SP_CLEAN_MISS_OFFSET,0.0,hit),spMaxTrace());
 if(!hit){return seen;}
 return spScreenHit(probe,H,hitPoint,d,noise,seen);
}
`
  }`

/** The one-call entry of the screen stage, where the march has no lanes to count. */
const screenTraceEntryText = (lanes: MarchLanes, hierarchical: boolean) =>
  `${
    lanes === 'none' && hierarchical
      ? `fn spScreenTrace(probe:SpProbe,pixel:vec2u,d:vec3f,noise:f32)->SpSeen{
 let aimed=spScreenBegin(probe,pixel,d);
 if(!aimed.live){return SpSeen(false,false,vec3f(0.0),0.0);}
 return spScreenEnd(probe,aimed,spScreenMarch(aimed),d,noise);
}`
      : ''
  }`

/**
 * THE SCREEN'S ANSWER TO A PROBE'S RAY: the previous lit image, at the point the ray meets in the depth. The ray leaves the
 * probe's surface twice a pixel's corner off its normal (the depth is point-sampled: a pixel's depth sticks out of the plane it
 * stands for), goes as far as a ray looks — what the image shows of a far hit is the light it was lit with, which the world's probes only approach, and a street's
 * sun comes back to its walls from far along it — and marches the depth pyramid (`screenMarch`, a surface `sp.tuning.w` of its depth thick, times `viewProbeThicknessScaleWithoutField` where the probe's surface has no distance field (`screenTraceDepthThresholdScale`) — the setting `viewProbeRelativeDepthThickness` times the projection's scale —, `sp.counts.z` iterations, down to the full-resolution depth by the setting `hizFullResDepth`). A
 * start off the screen, a hit near its edge, a hit the last image lit another surface at (its device depth then, in the history's depths,
 * against the one expected within `sp.tuning.z`, widened or narrowed by the noise), or on a thin
 * sheet that transmits light (`SUBSURFACE_FLAG`, the surface buffer's mark of backface diffuse light, or the subsurface shading model, by the setting `viewProbeSkipFoliageHits`), on hair (`viewProbeSkipHairHits`) or on an unlit surface (`viewProbeSkipUnlitHits`), or one with a thin feature in front of it (`spThinFeature`, `viewProbeThicknessCertaintySteps` samples, taken only where foliage hits are kept), is a miss, the next
 * stage's. A ray the screen answers keeps the radiance the last image lit its hit with, and is moving when what it met moves
 * against the probe (`spHitMoving`: their speeds' difference over the probe's depth, a metre at least); every ray keeps its
 * distance: to the hit, even a dropped one, or, a miss, to where the march stopped (the last place it proved the ray clear, `above`)
 * and two centimetres past it: the scene trace starts there. A probe casts no ray into its own surface (below its plane, hair excepted): the scene stage answers it
 * (`spScreenBegin`); a hair pixel's ray starts `viewProbeScreenTracesHairBias` along itself, and casts none where hair hits are skipped.
 */
const spScreenTraceBlock = (lanes: MarchLanes, hierarchical: boolean) =>
  wgslBlock(
    `SP_SCREEN_TRACE(${lanes}, ${hierarchical})`,
    [
      SP_HIT_HISTORY,
      SP_THIN_FEATURE,
      interleavedGradientNoise,
      clipToFramebuffer,
      slabPerspective,
      screenTraceDepthThresholdScale,
      pixelModelOf,
      makeFinite3,
      ...(hierarchical ? [] : [SP_FIXED_CAST]),
    ],
    [
      screenCastText(lanes),
      screenAnswerText,
      screenFixedText(hierarchical),
      screenTraceEntryText(lanes, hierarchical),
    ].join('\n'),
  )

/** What the entry adds where the probes are traced a share an image: a probe whose turn this image is not reads the last image's light in
 *  place of tracing (`spReuseOf`), none of its rays marched nor listed. */
const REUSE_ASKED = ` let stands=probePixels[index];
 let reuse=spReuseOf(index,probe,vec2u(stands&0xffffu,stands>>16u),spProbeTile(index,stands));
`
/** The end word of a ray's own trace: none where it was not marched. */
const TRACED_END =
  'select(0u,spHitWord(seen.distance,seen.moving),live&&spFlag(SP_FLAG_SCREEN_TRACES))'
/** The light, under the image's pre-exposure, and the end a ray's lane writes: those its trace found, or, where its probe may reuse, those `spReusedOr` gives it. */
const TRACED_ENDS = ` textureStore(radianceOut,vec2i(at),vec4u(packLight(ditherLight(preExposed(seen.radiance),noise)),0u,0u,0u));
 textureStore(hitOut,vec2i(at),vec4u(${TRACED_END},0u,0u,0u));
`
const REUSED_ENDS = ` let answer=spReusedOr(reuse,t,preExposed(seen.radiance),${TRACED_END});
 textureStore(radianceOut,vec2i(at),vec4u(packLight(ditherLight(answer.light,noise)),0u,0u,0u));
 textureStore(hitOut,vec2i(at),vec4u(answer.hit,0u,0u,0u));
`

/**
 * THE SCREEN STAGE, a group a probe, a thread each of its rays. It writes every ray's radiance (`packLight`, dithered by the ray's noise) and end, and lists, for the scene stage,
 * every ray the screen did not answer — those that left the screen, whose hit was dropped or that reached the end of the screen's range: the probe cache answers what the near
 * scene leaves of them —: the threads that want a place rank themselves in the order of their lanes (`spCompact`), the group takes its place in the list once (`sceneRaysAppend`,
 * the dispatch raised with it), each entry the ray's texel (the distance the screen left it at is its end's, which the scene stage reads). A group a probe of the
 * list of those on a lit surface (`spListedAtlas`); a ray the importance casts nowhere lists none.
 */
const spTraceScreenEntry = (
  lanes: MarchLanes,
  hierarchical: boolean,
  compaction: SceneCompaction,
  amortized: boolean,
) =>
  wgslBlock(
    `SP_TRACE_SCREEN_ENTRY(${lanes}, ${hierarchical}, ${compaction}${amortized ? ', amortized' : ''})`,
    [SCENE_RAYS_LIST, packLight, ditherLight, VIEW_PRE_EXPOSED_WGSL, spCompact(compaction)],
    `@group(0) @binding(${S.radiance}) var radianceOut:texture_storage_2d<${F.trace},write>;
@group(0) @binding(${S.hit}) var hitOut:texture_storage_2d<${F.hit},write>;
var<workgroup> sceneBase:u32;
@compute @workgroup_size(SP_TRACE,SP_TRACE)
fn traceScreen(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
 // A group a probe of the list of those on a lit surface (\`spListedAtlas\`), past its end none: the same for every lane of the group.
 if(!spListed(group.xy)){return;}
 let atlas=spListedAtlas(group.xy);
 let index=spIndexOf(atlas);
 let probe=spProbeOrDead(atlas);
 let t=vec2u(lane%SP_TRACE,lane/SP_TRACE);
 let at=atlas*SP_TRACE+t;
 // A ray the importance casts nowhere (a direction no pixel asks, \`SP_RAY_NONE\`) is neither marched nor listed for the scene.
${amortized ? REUSE_ASKED : ''} let live=probe.depth>0.0${amortized ? '&&!reuse.reused' : ''}&&!(spFlag(SP_FLAG_IMPORTANCE)&&spRayNone(spRayWordAt(vec2i(at))));
 if(lane==0u){
  spCompactBegin();
 }
 ${lanes === 'polyfill' ? 'screenMarchLane=lane;\n ' : ''}workgroupBarrier();
 var seen=SpSeen(false,false,vec3f(0.0),0.0);
 // The noise of a ray is drawn at its texel of the traces' atlas.
 let noise=interleavedGradientNoise(vec2f(at)+vec2f(0.5),f32(sp.frames.${amortized ? 'y' : 'x'}%SP_TILE_JITTERS));
${
  lanes === 'none'
    ? ` if(live&&spFlag(SP_FLAG_SCREEN_TRACES)){
  let own=probePixels[index];
  let pixel=vec2u(own&0xffffu,own>>16u);
  seen=${hierarchical ? 'spScreenTrace(probe,pixel,spRayDirection(atlas,t,index),noise)' : 'spScreenTraceFixed(probe,pixel,spRayDirection(atlas,t,index),noise,at)'};
 }
`
    : ` // The march counts the lanes still walking: every thread of the group takes part in it, in uniform control flow, those with no ray with none to march.
 var aimed=spScreenNone();
 let direction=spRayDirection(atlas,t,index);
 if(live&&spFlag(SP_FLAG_SCREEN_TRACES)){
  let own=probePixels[index];
  aimed=spScreenBegin(probe,vec2u(own&0xffffu,own>>16u),direction);
 }
 let marched=spScreenMarch(aimed,sp.frames.w);
 if(aimed.live){seen=spScreenEnd(probe,aimed,marched,direction,noise);}
`
} let wants=live&&!seen.hit;
 let slot=spCompactRank(wants,lane);
 workgroupBarrier();
 if(lane==0u){sceneBase=sceneRaysAppend(spCompactTotal(),${WORKGROUP_THREADS}u);}
 workgroupBarrier();
 if(wants){sceneRays.entries[sceneBase+slot]=at.x|(at.y<<16u);}
${amortized ? REUSED_ENDS : TRACED_ENDS}}`,
  )

/** The screen trace's program over `side × side` rays a probe and `samples` of a tile; where the probes are traced a share an image
 *  (`amortized`), the last image's light read for the others, its extra occlusion with it where they keep one (`extraAo`). */
export const traceScreenShader = (
  side: number,
  samples: readonly [number, number],
  lanes: MarchLanes = 'none',
  hierarchical = true,
  compaction: SceneCompaction = 'polyfill',
  amortized = false,
  extraAo = false,
) =>
  wgslProgram(
    `${spParams(S.params)}
${wgslConsts({ SP_TRACE: side })}`,
    [
      REFLECTION_CONSTANTS_WGSL,
      SCREEN_MARCH_WGSL(
        REFLECTION_GROUP,
        REFLECTION_DEPTH_BINDING,
        lanes,
        lanes === 'polyfill' ? side * side : undefined,
      ),
      spCommon(samples),
      spProbes(S.info, S.normal, S.counts),
      spRays(S.ray, S.pixels, S.blue),
      spVectors(S.vectors),
      spHistoryDepth(S.keptDepth),
      spScreenTraceBlock(lanes, hierarchical),
      ...(amortized
        ? [
            spReuse(S.historyInfo, S.disocclusion),
            spReusedRays(S.historyGather, S.moving, extraAo ? S.historyOpen : undefined),
          ]
        : []),
      spTraceScreenEntry(lanes, hierarchical, compaction, amortized),
    ],
  )
