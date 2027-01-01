import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock, type WgslDecl } from '../../../../../math/src/wgsl/decl.ts'
import { blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { computeStorageTextureEntry } from '../../../gpu/core/computeBindings.ts'
import {
  WORD_LIGHT_FORMAT,
  withLightAtlasEntry,
  type LightAtlasFormat,
} from '../../../gpu/core/lightAtlasFormat.ts'
import { DIRECT_LIGHT_WGSL } from '../../../lighting/direct/lightWgsl.ts'
import { surfaceHitLayoutEntries } from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import { atlasEntry } from '../../../lighting/bounce/atlas.ts'
import { bounceBindingsWgsl } from '../../../lighting/bounce/gridWgsl.ts'
import { spCacheRead } from '../../../lighting/bounce/screen/cacheReadWgsl.ts'
import { spCommon } from '../../../lighting/bounce/screen/commonWgsl.ts'
import { spReach } from '../viewProbes/probesWgsl.ts'
import { bindingTable } from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { spMarchWgsl, TRACE_SCENE_HIT } from '../viewProbes/traceSceneWgsl.ts'
import {
  giFormatWgsl,
  giQuantizeWgsl,
  GI_VISIBLE_WGSL,
} from '../../../lighting/translucentBounce/frameWgsl.ts'
import {
  TRANSLUCENT_BOUNCE_GROUP,
  TRANSLUCENT_BOUNCE_SLOT_SIDE,
} from '../../../lighting/translucentBounce/layout.ts'

/** The trace's bindings in group 0, numbered as the view probes' scene stage numbers what it shares (the parameters, the cascades, the
 *  lights, the blue noise, the probe cache's maps from 18, the distance field and surface atlas from `TRACE_SCENE_HIT`): the
 *  view probes' parameters (`spBase`, copied to `sp` by `giParams`), this volume's frame, the cones' light written, the cascades' uniform and atlas. */
export const TRACE_GI_BINDINGS = bindingTable({
  params: [0, 'uniform'],
  frame: [1, 'uniform'],
  bounceGrid: [8, 'uniform'],
  lights: [10, 'buffer-read'],
  blue: [17, 'float'],
  cacheFinal: [18, 'uint'],
  cacheRaw: [19, 'uint'],
  cacheSky: [20, 'float'],
})
/** The cones' light written, the cascades' atlas. */
export const TRACE_GI_LIGHT = 2
export const TRACE_GI_PROBES = 9
/** The layout of the trace's group 0, the cones' light written in `format`, the probe cache's final maps read in `light`, the field's coarse mip read
 *  through the hardware's filter where `filterableMip` (`traceGiProgram`). */
export const traceGiEntries = (
  format: GPUTextureFormat,
  light: LightAtlasFormat = WORD_LIGHT_FORMAT,
  filterableMip: boolean,
) => [
  ...withLightAtlasEntry(TRACE_GI_BINDINGS.entries, TRACE_GI_BINDINGS.at.cacheFinal, light),
  computeStorageTextureEntry(TRACE_GI_LIGHT, format, 'write-only', '3d'),
  atlasEntry(TRACE_GI_PROBES),
  ...surfaceHitLayoutEntries(TRACE_SCENE_HIT, light, filterableMip),
]

const C = TRACE_GI_BINDINGS.at

/**
 * WHERE A CELL'S POINT IS TRACED FROM (`giTracePoint`): the cell's point at the fraction of it the image's jitter picks, moved forward when
 * the depth is just behind it so that the march does not start inside a surface: where the depth at the point's pixel lies within
 * `gi.depth.y` slices behind the point once the cell is held `gi.depth.x` slices in front of the depth, the point moves forward by what
 * it lacks (a negative `gi.depth.x` asks none). The point's pixel is the cell's own point of the image (`giCellUv`, the point lies on the ray through it)
 * shifted by the jitter the depth was drawn with (`reflectionView.jitter`): no matrix, so no large term far from the origin.
 */
const GI_TRACE_POINT_WGSL = wgslBlock(
  'GI_TRACE_POINT_WGSL',
  [],
  `fn giTracePoint(cell:vec3u)->vec3f{
 var offset=gi.jitter.xyz;
 if(gi.depth.x>=0.0){
  let pixel=giCellUv(vec3f(cell),offset)+reflectionView.jitter.xy*vec2f(0.5,-0.5);
  let z=hizOpaqueDepth(vec2i(pixel*view.viewport.xy));
  if(z>0.0){
   let wanted=giSliceOfDepth(surfaceLinearDepth(worldAt(floor(pixel*view.viewport.xy)+vec2f(0.5),z)))-gi.depth.x;
   let gap=wanted-(f32(cell.z)+offset.z);
   if(gap<0.0&&-gap<gi.depth.y){offset.z+=gap;}
  }
 }
 return giCellPoint(vec3f(cell),offset);
}`,
)

/**
 * THE PARAMETERS THE TRACE READS (`giParams`): the view probes' (`spBase`, the march's: its reach, its biases, the scene traces) copied into the
 * thread's own `sp` — the name every shared function reads them by —, with the probe cache's numbers (the radius scale of the sphere a map is
 * read through, the maps' side and their levels of detail, `sp.cache`) and flags (the cache is read, the sky is kept apart from its light, `sp.mode.z`)
 * the ones of the cache the volume reads, which is its own and not the world's unless shared (`gi.cache`, `gi.spatial.w`).
 */
export const GI_PARAMS_WGSL = wgslBlock(
  'GI_PARAMS_WGSL',
  [],
  `fn giParams(){
 sp=spBase;
 let cached=gi.spatial.w!=0.0;
 sp.cache=vec4f(gi.cache.xyz,sp.cache.w);
 let flags=select(0u,SP_FLAG_CACHE,cached)|select(0u,SP_FLAG_CACHE_SKY,cached&&gi.cache.w!=0.0);
 sp.mode.z=(sp.mode.z&~(SP_FLAG_CACHE|SP_FLAG_CACHE_SKY))|flags;
}`,
)

/** The blue noise of a cell's column and the turn of the image (`giCellNoise`): the jitter of its cones within their texels. */
const GI_CELL_NOISE_WGSL = wgslBlock(
  'GI_CELL_NOISE_WGSL',
  [],
  `fn giCellNoise(cell:vec3u)->vec2f{return blueNoiseVec2(cell.xy,u32(max(gi.jitter.w,0.0)));}`,
)

/**
 * WHAT THE CONES OF A CELL SHARE AND WHERE THEY END WHEN NOTHING STOPS THEM (`GI_CELL_SETUP_WGSL`): `giCellSetup` is done once for a cell's cones —
 * where they start (`giOrigin`, `giTracePoint`), how far they travel (`giReach`: `spLocalReachBiased`, the cascade `gi.temporal.w` coarser than the one
 * that covers the point, the furthest a ray looks, `spMaxTrace`, where the probe cache is not read) and the eight probes round the start. `giFar` is
 * the light of a cone that met nothing: the probe cache's light along it, interpolated between the eight probes round the point (`spFarOf`), the
 * environment's where the cache is not read, and the sky light that leaks (`spSkyLeak`, the view probes' own, from their parameters: the same share, tint,
 * roughness and distance) at the end of the ray: the distance the cache holds, the furthest a ray looks (`spMaxTrace`) where the cache covers none. The cone is the
 * width of a texel of the octahedron of `gi.trace.x` texels a side.
 */
const GI_CELL_SETUP_WGSL = wgslBlock(
  'GI_CELL_SETUP_WGSL',
  [GI_TRACE_POINT_WGSL],
  `/** The number the cache's level is chosen with at the volume's cell (\`cacheCoverage\`): a half, so that a level answers only while the point lies more than half the fade's width inside its edge. */
const GI_COVERAGE_RANDOM:f32=0.5;
var<private> giOrigin:vec3f;
var<private> giReach:f32;
fn giCellSetup(cell:vec3u){
 let bias=u32(gi.temporal.w);
 let cached=gi.spatial.w!=0.0;
 giOrigin=giTracePoint(cell);
 if(cached){spCacheGatherOwnBiased(giOrigin,bias,GI_COVERAGE_RANDOM);}
 giReach=select(spMaxTrace(),spLocalReachBiased(giOrigin,bias,GI_COVERAGE_RANDOM),cached);
}
fn giFar(d:vec3f)->vec3f{
 if(gi.spatial.w!=0.0){
  let far=spFarOf(giOrigin,d,gi.trace.x);
  return far.radiance+spSkyLeak(d,far.distance);
 }
 return reflectionEnvironment(d,0.0)+spSkyLeak(d,spMaxTrace());
}`,
)

/**
 * THE LIGHT ALONG ONE CONE (`giCone`) of the cell in hand, from its point `giOrigin` along `d`: the march through the world field
 * from the cell's point itself (no bias off a surface, no dither: the point is a cell's, not a surface's; `spMarchRay`) to where the
 * probe cache is trusted (`giReach`), the surface atlas's light at a hit with the sky light that leaks at the hit's distance (`spSkyLeak`); for a ray the
 * march leaves — or where it is off — the light of a cone that met nothing (`giFar`).
 */
const giConeWgsl = (light: LightAtlasFormat, filterableMip: boolean) =>
  wgslBlock(
    `GI_CONE_WGSL(${light},${filterableMip})`,
    [spMarchWgsl(light, filterableMip), GI_CELL_SETUP_WGSL],
    `fn giCone(d:vec3f)->vec3f{
 if(gi.depth.w!=0.0&&spFlag(SP_FLAG_SCENE_TRACES)){
  let marched=spMarchRay(giOrigin,d,0.0,giReach,gi.trace.x,false,vec2u(0u));
  if(marched.hit){return marched.lighting+spSkyLeak(d,marched.distance);}
 }
 return giFar(d);
}`,
  )

/**
 * WHAT THE CELLS OF A WORKGROUP SHARE (`GI_SHARED_WGSL`): a workgroup traces a block of `TRANSLUCENT_BOUNCE_GROUP` cone texels a side, which
 * touches at most `TRANSLUCENT_BOUNCE_SLOT_SIDE` cells a side, each with the setup its cones have in common (`giCellSetup`) — whether it is
 * seen, where its cones start, how far they go, the eight probes round the start (`CacheGathered`, copied whole) and the noise —, made once by a lane
 * of the workgroup (`giCellStore`) and read by the threads of the cell's cones (`giCellLoad`) into the private state the cone reads. `giCellShare` is
 * that setup for the texel `id` of a thread: where a cell holds more than one cone, the lanes find the block's cells' in turn (a cell not
 * seen, `giVisible`, is marked so) and the threads read it after the barrier; where a cell holds one, the thread finds its own. The barrier is reached by every thread, the ones
 * beyond the cells made (`gi.window`) included, which see no cell. The direction of a cone is the equal-area octahedron's texel, jittered within it by the blue noise of the cell's column and the
 * turn of the image (`gi.jitter.w`, `giCellNoise`).
 */
export const GI_SHARED_WGSL = wgslBlock(
  'GI_SHARED_WGSL',
  [GI_CELL_SETUP_WGSL, GI_CELL_NOISE_WGSL],
  `const GI_SLOTS:u32=${TRANSLUCENT_BOUNCE_SLOT_SIDE * TRANSLUCENT_BOUNCE_SLOT_SIDE}u;
var<workgroup> giSeen:array<u32,GI_SLOTS>;
var<workgroup> giNoise:array<vec2f,GI_SLOTS>;
var<workgroup> giStartOf:array<vec3f,GI_SLOTS>;
var<workgroup> giReachOf:array<f32,GI_SLOTS>;
var<workgroup> giCacheOf:array<CacheGathered,GI_SLOTS>;
fn giCellStore(slot:u32){
 giStartOf[slot]=giOrigin;
 giReachOf[slot]=giReach;
 giCacheOf[slot]=cacheNow;
}
fn giCellLoad(slot:u32){
 giOrigin=giStartOf[slot];
 giReach=giReachOf[slot];
 cacheNow=giCacheOf[slot];
}
struct GiCellShared{seen:bool,noise:vec2f,}
// The texel of the cones' texture a thread of the dispatch casts: that of the dispatch, from the first cell made (gi.window) on.
fn giConeTexel(at:vec3u)->vec3u{return at+vec3u(gi.window.xy*u32(gi.trace.x),0u);}
fn giCellShare(id:vec3u,lane:u32)->GiCellShared{
 let res=u32(gi.trace.x);
 let cell=vec3u(id.xy/res,id.z);
 let made=vec3u(gi.window.zw,gi.grid.z);
 let inside=all(cell<made);
 var out=GiCellShared(false,vec2f(0.0));
 if(res>1u){
  let first=(id.xy-vec2u(lane%${TRANSLUCENT_BOUNCE_GROUP}u,lane/${TRANSLUCENT_BOUNCE_GROUP}u))/res;
  if(lane<GI_SLOTS){
   let mine=vec3u(first+vec2u(lane%${TRANSLUCENT_BOUNCE_SLOT_SIDE}u,lane/${TRANSLUCENT_BOUNCE_SLOT_SIDE}u),id.z);
   let here=all(mine<made)&&giVisible(mine);
   giSeen[lane]=select(0u,1u,here);
   if(here){giCellSetup(mine);giCellStore(lane);giNoise[lane]=giCellNoise(mine);}
  }
  workgroupBarrier();
  if(inside){
   let slot=(cell.y-first.y)*${TRANSLUCENT_BOUNCE_SLOT_SIDE}u+cell.x-first.x;
   out.seen=giSeen[slot]!=0u;
   if(out.seen){giCellLoad(slot);out.noise=giNoise[slot];}
  }
 }else if(inside){
  out.seen=giVisible(cell);
  if(out.seen){giCellSetup(cell);out.noise=giCellNoise(cell);}
 }
 return out;
}`,
)

/**
 * THE TRACE, a thread a cone: the workgroup covers a block of `TRANSLUCENT_BOUNCE_GROUP` texels a side of the cones' texture, as
 * the cones of a cell are `gi.trace.x` squared texels side by side. What the cones of a cell share is found once (`giCellShare`, `GI_SHARED_WGSL`; a cell not seen, `giVisible`,
 * writes black), the direction of a cone is the equal-area octahedron's texel jittered by the cell's noise, the light its
 * march and the probe cache give (`giCone`), multiplied by the pre-exposure, held to `gi.trace.y` (the ray's largest channel scaled
 * down to it) and written to the format's precision (`giQuantize`, the draw of the written texel).
 */
const giTraceEntry = (format: GPUTextureFormat, light: LightAtlasFormat, filterableMip: boolean) =>
  wgslBlock(
    `GI_TRACE_ENTRY(${format},${light},${filterableMip})`,
    [
      GI_PARAMS_WGSL,
      GI_SHARED_WGSL,
      giConeWgsl(light, filterableMip),
      giQuantizeWgsl(format),
      ...giFormatWgsl(format),
      DIRECT_LIGHT_WGSL,
    ],
    `@group(0) @binding(${TRACE_GI_LIGHT}) var coneLight:texture_storage_3d<${format},write>;
@group(0) @binding(${C.lights}) var<storage,read> directLights:DirectLights;
@compute @workgroup_size(${TRANSLUCENT_BOUNCE_GROUP},${TRANSLUCENT_BOUNCE_GROUP},1)
fn traceCones(@builtin(global_invocation_id) at:vec3u,@builtin(local_invocation_index) lane:u32){
 giParams();
 let id=giConeTexel(at);
 let res=u32(gi.trace.x);
 let cell=vec3u(id.xy/res,id.z);
 let share=giCellShare(id,lane);
 if(any(cell>=vec3u(gi.window.zw,gi.grid.z))){return;}
 var radiance=vec3f(0.0);
 if(share.seen){
  let cone=vec2f(id.xy-cell.xy*res);
  radiance=giCone(equalAreaDecode((cone+share.noise)/f32(res)))*gi.trace.z;
  let most=max(radiance.x,max(radiance.y,radiance.z));
  if(most>gi.trace.y){radiance*=gi.trace.y/most;}
 }
 textureStore(coneLight,id,vec4f(giQuantize(radiance,id.xy,id.z),0.0));
}`,
  )

/** The trace's program, writing the cones' light in `format`, over cones of `side` texels a side an octahedron (the view probes' kernels' constants, a cone as wide as a texel);
 *  `filterableMip` is whether the field's coarse mip is read through the hardware's filter, as in the layout (`traceGiEntries`). */
export const traceGiProgram = (
  format: GPUTextureFormat,
  light: LightAtlasFormat = WORD_LIGHT_FORMAT,
  filterableMip: boolean,
) => giConesProgram(C, TRACE_GI_PROBES, light, giTraceEntry(format, light, filterableMip))

/** A cones' trace program over the bindings `at`: the view probes' parameters (`spBase`, copied to `sp`), this volume's frame, the cascades' uniform with
 *  their atlas at `cells`, the probe cache's maps read in `light` and the blue noise, ahead of the trace's `entry` (`traceGiProgram`, `traceGiTrianglesProgram`). */
export const giConesProgram = (
  at: Readonly<
    Record<
      'params' | 'frame' | 'bounceGrid' | 'blue' | 'cacheFinal' | 'cacheRaw' | 'cacheSky',
      number
    >
  >,
  cells: number,
  light: LightAtlasFormat,
  entry: WgslDecl,
) =>
  wgslProgram(
    `@group(0) @binding(${at.params}) var<uniform> spBase:ViewProbeParams;
var<private> sp:ViewProbeParams;
@group(0) @binding(${at.frame}) var<uniform> gi:TranslucentBounceFrame;`,
    [
      spCommon([1, 1]),
      bounceBindingsWgsl(0, at.bounceGrid, cells),
      spReach,
      spCacheRead(at.cacheFinal, at.cacheRaw, at.cacheSky, 'private', light),
      blueNoiseWgsl(0, at.blue),
      GI_VISIBLE_WGSL,
      entry,
    ],
  )
