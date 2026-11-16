import { withoutBindings } from '../../../gpu/core/computeBindings.ts'
import { oncePerDeviceKey } from '../../../gpu/core/oncePerDevice.ts'
import { wgslBlock, type WgslDecl } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { ditherLight, packLight } from '../../../gpu/core/smallFloatWgsl.ts'
import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../../gpu/dispatch/grid.ts'
import { listWgsl } from '../../../gpu/dispatch/list.ts'
import { DIRECT_LIGHT_WGSL } from '../../direct/lightWgsl.ts'
import {
  surfaceHitBindingsFrom,
  surfaceHitCardsLayoutEntries,
  surfaceHitLayoutEntries,
  surfaceHitWgsl,
} from '../../surfaceCache/hitWgsl.ts'
import {
  WORD_LIGHT_FORMAT,
  withLightAtlasEntry,
  type LightAtlasFormat,
} from '../../../gpu/core/lightAtlasFormat.ts'
import { atlasEntry } from '../atlas.ts'
import { bounceBindingsWgsl } from '../gridWgsl.ts'
import { BOUNCE_CM_WGSL } from '../tracedHitWgsl.ts'
import { spCacheRead } from './cacheReadWgsl.ts'
import { SP_CACHE_RECORD } from './cacheRecordWgsl.ts'
import { SP_TARGET_DITHER, spCommon, spParams } from './commonWgsl.ts'
import { spProbeRecords, spReach } from './probesWgsl.ts'
import { rayFogLayoutEntries, type RayFogBindings } from '../../reflections/rayFog.ts'
import { rayFogWgsl } from './rayFogWgsl.ts'
import { SCREEN_PROBE_FORMATS as F, bindingTable } from './screenProbeLayout.ts'
import { spRays } from './traceWgsl.ts'
import { poseTableEntry, sceneHitVelocityAt } from '../../rays/sceneTrace/sceneHitVelocityWgsl.ts'
import { spLightChangesRead } from './lightChangesWgsl.ts'

/** The scene stage's bindings: the probes' records and pixels, the ray words, the radiance and ends written (the ends read and
 *  written in place), the cascades' uniform, the lights (the sky they hold), the image's light changes (`lightChangesWgsl.ts`), the list
 *  of the rays the screen left, the engine's blue noise, the radiance cache's maps and the gather of it each probe's rays share
 *  (`SP_CACHE_RECORD`, the rays' pass's). */
export const TRACE_SCENE_BINDINGS = bindingTable({
  params: [0, 'uniform'],
  info: [1, { store: F.info, access: 'read-only' }],
  normal: [2, 'uint'],
  pixels: [4, 'buffer-read'],
  ray: [5, { store: F.ray, access: 'read-only' }],
  radiance: [6, { store: F.trace }],
  hit: [7, { store: F.hit, access: 'read-write' }],
  bounceGrid: [8, 'uniform'],
  lights: [10, 'buffer-read'],
  changes: [11, 'uniform'],
  sceneRays: [12, 'buffer-read'],
  blue: [17, 'float'],
  cacheFinal: [18, 'uint'],
  cacheRaw: [19, 'uint'],
  cacheSky: [20, 'float'],
  cacheRecord: [21, 'uint'],
})
/** Where the stage reads the poses a hit's placement is carried by (`stHitVelocity`): the cut's worlds and the poses the last drawn frame drew, in group 0 after the fog's reads. */
export const TRACE_SCENE_POSES = { worlds: 40, previous: 41 } as const
/** The atlas of the cascades' probes, which the radiance cache's lookup reads the probes' table in. */
export const TRACE_SCENE_PROBES = 9
/** Where the stage reads what its hits find: the global field its rays are marched through, its object grid and the surface cache
 *  (`../../surfaceCache/hitWgsl.ts`), from binding 22. */
export const TRACE_SCENE_HIT = surfaceHitBindingsFrom(0, 22)
/** Where the stage reads the fog's cubemap and its sampler, where the height fog is laid over the light of its rays (`screenProbeHeightFogOnGI`). */
export const TRACE_SCENE_FOG: RayFogBindings = { cubemap: 38, sampler: 39 }
/** The layout of group 0 of the scene stage and of the meshes' trace: all but the bindings `left` out, what a hit is
 *  read with being `hit`. */
const sceneStageEntries = (
  fog: boolean,
  light: LightAtlasFormat,
  left: readonly number[],
  hit: readonly GPUBindGroupLayoutEntry[],
) => [
  ...withoutBindings(
    withLightAtlasEntry(TRACE_SCENE_BINDINGS.entries, TRACE_SCENE_BINDINGS.at.cacheFinal, light),
    left,
  ),
  atlasEntry(TRACE_SCENE_PROBES),
  ...hit,
  ...rayFogLayoutEntries(TRACE_SCENE_FOG, fog),
  poseTableEntry(TRACE_SCENE_POSES.worlds),
  poseTableEntry(TRACE_SCENE_POSES.previous),
]

/** The layout of the scene stage's group 0, with the fog's reads where `fog` says, the field's coarse mip read filtered
 *  where `filterableMip` (`spMarchWgsl`). */
export const traceSceneEntries = (
  fog: boolean,
  light: LightAtlasFormat = WORD_LIGHT_FORMAT,
  filterableMip: boolean,
) =>
  sceneStageEntries(fog, light, [], surfaceHitLayoutEntries(TRACE_SCENE_HIT, light, filterableMip))

/** @internal The layout of the meshes' trace's group 0, read by `meshTraceLimits.test.ts`: the scene stage's but the rays it marches and the global field its hit
 *  reads, the rays of the meshes finding their hit without it (`surfaceHitCardsLayoutEntries`): a stage binds as many
 *  storage buffers as a device grants. */
export const traceMeshSceneEntries = (fog: boolean, light: LightAtlasFormat) =>
  sceneStageEntries(
    fog,
    light,
    [TRACE_SCENE_BINDINGS.at.sceneRays],
    surfaceHitCardsLayoutEntries(TRACE_SCENE_HIT, light),
  )

const meshSceneLayouts = [false, true].map((fog) =>
  oncePerDeviceKey((device: GPUDevice, light: LightAtlasFormat) =>
    device.createBindGroupLayout({
      label: 'Trillion3D SCREEN_PROBE_MESHES scene',
      entries: traceMeshSceneEntries(fog, light),
    }),
  ),
)
/** That layout, once a device, a fog and a light: what the kernel is compiled over and its group is made on. */
export const traceMeshSceneLayout = (device: GPUDevice, fog: boolean, light: LightAtlasFormat) =>
  meshSceneLayouts[+fog](device, light)

const C = TRACE_SCENE_BINDINGS.at

/** The mark the hit word (`spHitWord`) of a ray holds when the traced stage (`traceTracedWgsl.ts`) left it to the radiance cache: `SP_FAR_PENDING`, all its bits set — a
 *  value no distance word holds, its exponent whole —, until `traceFar` answers it. */
export const SP_FAR_PENDING = wgslBlock(
  'SP_FAR_PENDING',
  [],
  'const SP_FAR_PENDING:u32=0xffffffffu;',
)

/** The bit of a ray's hit word (`spHitWord`: the distance in the bits under the sign, the moving flag in the lowest) that says a hit of the meshes' fields answered the ray (`traceMeshWgsl.ts`): the scene stage leaves it. */
export const SP_MESH_HIT = wgslBlock('SP_MESH_HIT', [], 'const SP_MESH_HIT:u32=0x80000000u;')

/** The width of the cone of a ray of the scene stage (`spRayCone`): the texels a side of the grid the ray's trace texel is a texel of. A program
 *  that names it declares the rays (`spRays`) and `SP_TRACE`. */
export const SP_RAY_CONE = wgslBlock(
  'SP_RAY_CONE',
  [],
  `fn spRayCone(atlas:vec2u,t:vec2u)->f32{
 if(!spFlag(SP_FLAG_IMPORTANCE)){return f32(SP_TRACE);}
 return f32(spRayMip(spRayLevel(spRayWordAt(vec2i(atlas*SP_TRACE+t))),SP_TRACE));
}`,
)

/** The ray a thread of a list stands for (`spListedRays`). */
const SP_LISTED = wgslBlock(
  'SP_LISTED',
  [],
  'struct SpListed{ok:bool,at:vec2u,atlas:vec2u,probe:SpProbe,}',
)

/**
 * A LIST OF RAYS as a stage is dispatched over it, a `list` (the rays the screen left, `sceneRays`, at `binding` of group 0; the scene stage's, the meshes' stage's before it
 * reads the first compaction's, `meshRays`, `TRACE_MESH_LIST`): the function of its name (`spListed` for the rays the screen left) is the ray a thread stands for, its texel (the entry), its probe's atlas coordinate and
 * record, `ok` false for a thread past the list or whose probe stands on no lit surface. A program that names it declares the probes' records (`spProbeRecords`) and `SP_TRACE`.
 */
export const spListedRays = (
  binding: number,
  list = { name: 'sceneRays', group: 0, fn: 'spListed' },
) =>
  wgslBlock(
    `spListedRays(${binding}, ${list.name}, ${list.group}, ${list.fn})`,
    [
      listWgsl({ name: list.name, group: list.group, binding, entry: 'u32', append: false }),
      FLAT_INDEX_WGSL,
      WORKGROUP_THREADS_WGSL,
      SP_LISTED,
    ],
    `fn ${list.fn}(id:vec3u,groups:vec3u)->SpListed{
 var out=SpListed(false,vec2u(0u),vec2u(0u),SpProbe(vec3f(0.0),0.0,vec3f(0.0),0.0,false,false));
 let rank=flatIndex(id,groups,WORKGROUP_THREADS);
 if(rank>=${list.name}.count){return out;}
 let entry=${list.name}.entries[rank];
 out.at=vec2u(entry&0xffffu,entry>>16u);
 out.atlas=out.at/SP_TRACE;
 out.probe=spReadProbe(out.atlas);
 out.ok=out.probe.depth>0.0;
 return out;
}`,
  )

/**
 * ONE RAY MARCHED THROUGH THE GLOBAL DISTANCE FIELD (`spMarchRay`), from `start` (metres) along a direction over `[begin, reach]`, its
 * light read where it meets a surface: the march is the field's (`gdfTrace`: its step the distance read, its surface expanded by the
 * ray's time, and, where `dithered`, a ray stopped on a sample no mesh covers by noise, drawn at the ray's texel `coord` and the image's turn). The
 * light of a hit is the surface cache's final lighting (`scGlobalHit`, `../../surfaceCache/hitWgsl.ts`), the footprint of the ray's
 * cone at the hit — the cone the equal-area octahedron gives a texel of `side` texels a side (`scConeTangent`) — its radius. A hit also names its point (metres) and the object of the grid whose cards lit it (`instance`, all ones for none), which the scene stage tells the speed of (`spMarchMoving`). Lengths are metres for the
 * probes, centimetres for the field and the cache. `spMarch` is a probe's ray: it leaves a point the bias (`sp.scene.x`) off the probe's
 * surface along its normal (turned toward the ray on a probe with backface diffuse light) and again along itself, `begin` and `reach` are measured from there, and it is dithered.
 * `filterableMip`: the field's coarse mip is read through the hardware's filter, on a device with `float32-filterable`; the layout says the same (`traceSceneEntries`).
 */
export const spMarchWgsl = (light: LightAtlasFormat, filterableMip: boolean) =>
  wgslBlock(
    `SP_MARCH(${light},${filterableMip})`,
    [surfaceHitWgsl(TRACE_SCENE_HIT, light, filterableMip), BOUNCE_CM_WGSL],
    `/** A march: the light of what it met, whether it met anything, at what distance (metres), its point and the object whose cards lit it;
 *  the face of the field there, the side of the field's texel at its level (metres), and whether the hit lies within the near fade's
 *  two texels of the ray's start (\`scGlobalTaken\`: its light faded, to none under one and a half). */
struct SpMarch{lighting:vec3f,hit:bool,distance:f32,point:vec3f,instance:u32,face:vec3f,voxel:f32,near:bool,}
fn spMarchRay(start:vec3f,d:vec3f,begin:f32,reach:f32,side:f32,dithered:bool,coord:vec2u)->SpMarch{
 var out=SpMarch(vec3f(0.0),false,0.0,start,0xffffffffu,vec3f(0.0),0.0,false);
 if(begin>=reach||gdfView.clipmaps==0u){return out;}
 let origin=start*f32(BOUNCE_CM);
 let marched=gdfTraceRay(origin,d,begin*f32(BOUNCE_CM),reach*f32(BOUNCE_CM),1.0,true,dithered,coord,f32(sp.size.w%8u));
 if(marched.hitTime<0.0){return out;}
 out.hit=true;
 out.distance=marched.hitTime/f32(BOUNCE_CM);
 let surface=scGlobalHit(origin,d,marched,scConeTangent(side),true,-1.0,false,vec2u(0u));
 out.lighting=surface.radiance;
 out.point=start+d*out.distance;
 out.instance=surface.instance;
 let voxel=gdfView.centerExtent[marched.clipmap].w*gdfView.texel;
 out.face=surface.face;
 out.voxel=voxel/f32(BOUNCE_CM);
 out.near=marched.hitTime<2.0*voxel;
 return out;
}
/** The normal of the side of \`probe\` a ray along \`d\` leaves by: a leaf's back for a ray that goes through it. */
fn spLeavingNormal(probe:SpProbe,d:vec3f)->vec3f{return select(probe.N,-probe.N,probe.foliage&&dot(probe.N,d)<0.0);}
/** Whether the march \`march\` of a ray leaving the probe \`probe\` by the side of normal \`N\` met that same surface again in the near fade: a hit
 *  within two of the field's texels of the probe's plane, the field's face there turned within 60° of the probe's normal. */
fn spMetOwnSurface(probe:SpProbe,N:vec3f,march:SpMarch)->bool{
 return march.hit&&march.near&&abs(dot(march.point-probe.P,N))<=2.0*march.voxel&&dot(march.face,N)>=0.5;
}
fn spMarch(probe:SpProbe,d:vec3f,begin:f32,reach:f32,coord:vec2u,side:f32)->SpMarch{
 let N=spLeavingNormal(probe,d);
 let march=spMarchRay(probe.P+(N+d)*sp.scene.x,d,begin,reach,side,true,coord);
 // A RAY LEAVING THE PROBE'S SURFACE THAT THE FIELD SAYS MEETS THAT SURFACE AGAIN, in its near fade (#1598): the field of a level a
 // probe stands in is as thick as its texel, and a ray that leaves a flat face at a slant stays within that texel of the face for as
 // long as the slant is low — a van's rear face at 67 m, its rays at 60° and 85° meeting it again 29 to 38 cm on, faded to nothing:
 // more than half the rays black, the face dark and blotchy where the truth is a uniform grey. Such a hit is the probe's own surface,
 // no reading of what the ray meets: the ray is one that met nothing, the radiance cache's or the sky's along it. A ray into the
 // surface, a hit past the fade, one on another surface — a wall across a corner, its face turned from the probe's — are as before.
 if(dot(d,N)>0.0&&spMetOwnSurface(probe,N,march)){
  return SpMarch(vec3f(0.0),false,0.0,march.point,0xffffffffu,vec3f(0.0),0.0,false);
 }
 return march;
}`,
  )

/** The speed of what a hit of the march met (`stHitVelocity`) over the poses the stage binds (`TRACE_SCENE_POSES`). */
const SCENE_POSES = sceneHitVelocityAt(TRACE_SCENE_POSES.worlds, TRACE_SCENE_POSES.previous)

/**
 * THE SCENE STAGE'S ANSWER TO A PROBE'S RAY the screen did not answer: the march through the global distance field from where the screen
 * lost the ray (two biases back; the screen's end, `missed`) to the reach of the probe's cell (`spLocalReachBiased` at its `spCacheDither`: as far as the
 * radiance cache is asked to be traced before it is read, the scene's limit where it covers none) — the surface cache's light at a hit,
 * the sky light that leaks onto it weighed at the distance of the hit from where the march began —, then, for a ray the march left (the cache's eight probes gathered for it alone, none for a ray that hit), the light the radiance cache holds along it and its distance as the
 * end (`spFarOf`: the environment's light and the furthest a ray looks where the cache covers none; a ray the cache's probes met no surface along keeps the furthest a ray looks too). The sky light that leaks onto what the ray found joins its light (`spSkyLeak`,
 * at the ray's end), and, where `fog`, the height fog (`spRayFogged`, `rayFogWgsl.ts`) is laid over the whole from the probe's own point over the end the ray reached — the
 * distance of the hit of a march, the cache's distance or the furthest a ray looks for a ray that hit nothing —, the light written once (`spRayLit`). A hit of the field's march moves as a hit of the scene's triangles does (`spMarchMoving`): the field holds no velocity, so the hit takes the speed of the placement whose cards lit it, and keeps in the ray's word, as its end, the reach it
 * was marched to, not the distance it hit at: a grazing hit's distance is noise the filters cannot remove. A hit on a surface whose direct light
 * may have changed since the last image (a mover's shadow, a light moved or switched: \`spLightChanged\`) is marked moving as well: the memory by
 * direction drops its light the next image, as it drops a mover's.
 */
const sceneRay = (fog: boolean, light: LightAtlasFormat, filterableMip: boolean) =>
  wgslBlock(
    `SP_SCENE_RAY(${fog},${light},${filterableMip})`,
    fog
      ? [
          spMarchWgsl(light, filterableMip),
          SCENE_POSES,
          spLightChangesRead(C.changes),
          rayFogWgsl(TRACE_SCENE_FOG),
          SP_CACHE_RECORD,
        ]
      : [
          spMarchWgsl(light, filterableMip),
          SCENE_POSES,
          spLightChangesRead(C.changes),
          SP_CACHE_RECORD,
        ],
    `struct SpScene{radiance:vec3f,word:u32,}
@group(0) @binding(${C.cacheRecord}) var cacheRecord:texture_2d<u32>;
/** What the radiance cache answers along \`d\` from the probe at the atlas place \`atlas\`: its eight probes round it, in the level the probe's
 *  number \`dither\` draws (\`spCacheDither\`), those on the side the ray leaves by kept, then what lies past the near scene. A probe on a
 *  surface reads the gather its rays share, which the rays' pass kept where it ran (\`SP_FLAG_IMPORTANCE\`, \`SP_CACHE_RECORD\`); a leaf's
 *  ray, which leaves by either face, and every ray where the rays' pass did not run, gathers its own. */
fn spFarRay(probe:SpProbe,d:vec3f,side:f32,dither:f32,atlas:vec2u)->SpFar{
 if(spFlag(SP_FLAG_CACHE)){
  if(spFlag(SP_FLAG_IMPORTANCE)&&!probe.foliage){
   let at=vec2i(atlas*vec2u(2u,1u));
   spCacheFromRecord(array<vec4u,2>(textureLoad(cacheRecord,at,0),textureLoad(cacheRecord,at+vec2i(1,0),0)),probe.P,probe.N);
  }else{spCacheGatherFacing(probe.P,spLeavingNormal(probe,d),dither);}
 }
 return spFarOf(probe.P,d,side);
}
/** The light of a ray of \`probe\` along \`d\` that reached \`end\` metres, whether it \`hit\` a surface: the \`radiance\` it found, the sky light that leaks onto it and, where the stage lays it, the height fog over the whole. */
fn spRayLit(radiance:vec3f,probe:SpProbe,d:vec3f,end:f32,hit:bool)->vec3f{
 let light=radiance+spSkyLeak(d,end);
${fog ? ' return spRayFogged(light,probe.P,d,end,hit);' : ' return light;'}
}
/** Whether what a ray of \`probe\` met at the world point \`point\` (metres) on the object of the grid \`instance\` (all ones for none) moves: that
 *  object is a placement the poses moved (\`SP_FLAG_POSES_MOVING\`; none, or a still image, never moves), at the speed it went at since the last
 *  drawn frame (\`stHitVelocity\`, the point from the eye) against the probe's, as a pose's speed tells (\`spPoseHitMoving\`: for a probe whose
 *  surface does not move, that placement moved at all). Neither the global field nor a mesh's holds a velocity: a hit of either takes its
 *  placement's (\`spMarchMoving\`, \`traceMeshes\`). */
fn spHitPlacementMoving(probe:SpProbe,instance:u32,point:vec3f)->bool{
 if(instance==0xffffffffu||!spFlag(SP_FLAG_POSES_MOVING)){return false;}
 let speed=length(stHitVelocity(instance,point-view.display.yzw,sp.eyeXY,sp.eyeZ));
 return spPoseHitMoving(probe,speed);
}
/** Whether the hit of the field's march moves: that of the object whose cards lit it (\`spHitPlacementMoving\`). The march keeps its reach as the
 *  hit's end, so this bit alone tells a direction that met a mover. */
fn spMarchMoving(probe:SpProbe,march:SpMarch)->bool{return march.hit&&spHitPlacementMoving(probe,march.instance,march.point);}
fn spSceneRay(probe:SpProbe,d:vec3f,missed:f32,coord:vec2u,side:f32,dither:f32,atlas:vec2u)->SpScene{
 let reach=spLocalReachBiased(probe.P,0u,dither);
 var march=SpMarch(vec3f(0.0),false,0.0,vec3f(0.0),0xffffffffu,vec3f(0.0),0.0,false);
 if(spFlag(SP_FLAG_SCENE_TRACES)){march=spMarch(probe,d,max(sp.motion.w,missed-2.0*sp.scene.x),reach,coord,side);}
 var radiance=march.lighting;
 var end=march.distance;
 var stored=reach;
 if(!march.hit){
  let far=spFarRay(probe,d,side,dither,atlas);
  radiance+=far.radiance;
  end=far.distance;
  stored=far.stored;
 }
 // A hit on a still surface whose direct light changed since the last image is a mover's too (\`spLightChanged\`), and so is a ray that crossed
 // the place a mover left before the end its light came from (\`spCrossesLeft\`).
 let moving=spMarchMoving(probe,march)||(march.hit&&spLightChanged(march.point))||spCrossesLeft(probe.P,probe.P+d*end);
 return SpScene(spRayLit(radiance,probe,d,end,march.hit),spHitWord(stored,moving));
}`,
  )

/** The scene stage, a thread a listed ray: its texel and where the screen left it read, its radiance and end written. `traceFar` is the
 *  radiance cache's answer to the rays the traced stage left (`SP_FAR_PENDING`): the rays whose word carries the mark, alone. */
const traceSceneStage = (fog: boolean, light: LightAtlasFormat, filterableMip: boolean) =>
  wgslBlock(
    `SP_TRACE_SCENE(${fog},${light},${filterableMip})`,
    [
      spListedRays(C.sceneRays),
      SP_RAY_CONE,
      sceneRay(fog, light, filterableMip),
      SP_FAR_PENDING,
      SP_MESH_HIT,
      packLight,
      ditherLight,
      SP_TARGET_DITHER,
    ],
    `@group(0) @binding(${C.radiance}) var radianceOut:texture_storage_2d<${F.trace},write>;
@group(0) @binding(${C.hit}) var hitIo:texture_storage_2d<${F.hit},read_write>;
@group(0) @binding(${C.lights}) var<storage,read> directLights:DirectLights;
fn spTraceLight(light:vec3f,texel:vec2i)->u32{
 return packLight(ditherLight(light,spTargetDither(vec2u(texel),0)));
}
@compute @workgroup_size(WORKGROUP_THREADS)
fn traceScene(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) groups:vec3u){
 let ray=spListed(id,groups);
 if(!ray.ok){return;}
 let texel=vec2i(ray.at);
 // A hit of the meshes' fields answered the ray already.
 if((textureLoad(hitIo,texel).r&SP_MESH_HIT)!=0u){return;}
 let t=ray.at%SP_TRACE;
 let index=spIndexOf(ray.atlas);
 let scene=spSceneRay(ray.probe,spRayDirection(ray.atlas,t,index),spHitDistance(textureLoad(hitIo,texel).r),spRayNoiseTexel(index,t),spRayCone(ray.atlas,t),spCacheDither(index),ray.atlas);
 textureStore(radianceOut,texel,vec4u(spTraceLight(scene.radiance,texel),0u,0u,0u));
 textureStore(hitIo,texel,vec4u(scene.word,0u,0u,0u));
}
@compute @workgroup_size(WORKGROUP_THREADS)
fn traceFar(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) groups:vec3u){
 let ray=spListed(id,groups);
 if(!ray.ok){return;}
 let texel=vec2i(ray.at);
 if(textureLoad(hitIo,texel).r!=SP_FAR_PENDING){return;}
 let t=ray.at%SP_TRACE;
 let index=spIndexOf(ray.atlas);
 let direction=spRayDirection(ray.atlas,t,index);
 let far=spFarRay(ray.probe,direction,spRayCone(ray.atlas,t),spCacheDither(index),ray.atlas);
 textureStore(radianceOut,texel,vec4u(spTraceLight(spRayLit(far.radiance,ray.probe,direction,far.distance,false),texel),0u,0u,0u));
 textureStore(hitIo,texel,vec4u(spHitWord(far.stored,spCrossesLeft(ray.probe.P,ray.probe.P+direction*far.distance)),0u,0u,0u));
}`,
  )

/** The scene stage's program over `side × side` rays a probe and `samples` of a tile, laying the height fog over the light of its rays where `fog`. */
export const traceSceneShader = (
  side: number,
  samples: readonly [number, number],
  fog: boolean,
  /** What the program holds beside the scene stage's entries: the meshes' stage (`traceMeshWgsl.ts`). */
  extra: readonly WgslDecl[] = [],
  /** The format the radiance cache's final maps are stored in. */
  light: LightAtlasFormat = WORD_LIGHT_FORMAT,
  /** Whether the field's coarse mip is read through the hardware's filter (`spMarchWgsl`). */
  filterableMip: boolean,
) =>
  wgslProgram(
    `${spParams(C.params)}
${wgslConsts({ SP_TRACE: side })}`,
    [
      DIRECT_LIGHT_WGSL,
      bounceBindingsWgsl(0, C.bounceGrid, TRACE_SCENE_PROBES),
      spCommon(samples),
      spReach,
      spProbeRecords(C.info, C.normal, true),
      spCacheRead(C.cacheFinal, C.cacheRaw, C.cacheSky, 'private', light),
      spRays(C.ray, C.pixels, C.blue, true),
      traceSceneStage(fog, light, filterableMip),
      ...extra,
    ],
  )
