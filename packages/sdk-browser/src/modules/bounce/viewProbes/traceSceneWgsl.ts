import { withoutBindings } from '../../../gpu/core/computeBindings.ts'
import { oncePerDeviceKey } from '../../../gpu/core/oncePerDevice.ts'
import { wgslBlock, type WgslDecl } from '../../../../../math/src/wgsl/decl.ts'
import { rayNoiseTexel } from './reuseWgsl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { ditherLight, packLight } from '../../../gpu/core/smallFloatWgsl.ts'
import { DIRECT_LIGHT_WGSL } from '../../../lighting/direct/lightWgsl.ts'
import {
  surfaceHitBindingsFrom,
  surfaceHitImprintsLayoutEntries,
  surfaceHitLayoutEntries,
  surfaceHitWgsl,
} from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import {
  WORD_LIGHT_FORMAT,
  withLightAtlasEntry,
  type LightAtlasFormat,
} from '../../../gpu/core/lightAtlasFormat.ts'
import { atlasEntry } from '../../../lighting/bounce/atlas.ts'
import { bounceBindingsWgsl } from '../../../lighting/bounce/gridWgsl.ts'
import { BOUNCE_CM_WGSL } from '../../../lighting/bounce/tracedHitWgsl.ts'
import { spCacheRead } from '../../../lighting/bounce/screen/cacheReadWgsl.ts'
import { SP_CACHE_RECORD } from './cacheRecordWgsl.ts'
import { SP_FAR_PENDING, SP_MESH_HIT, SP_RAY_CONE, spListedRays } from './listedRaysWgsl.ts'
import { SP_TARGET_DITHER, spCommon, spParams } from '../../../lighting/bounce/screen/commonWgsl.ts'
import { spProbeRecords, spReach } from './probesWgsl.ts'
import { rayFogLayoutEntries, type RayFogBindings } from '../../../lighting/rays/view/rayFog.ts'
import { rayFogWgsl } from '../../../lighting/bounce/screen/rayFogWgsl.ts'
import {
  VIEW_PROBE_FORMATS as F,
  bindingTable,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { spRays } from './traceWgsl.ts'
import {
  poseTableEntry,
  sceneHitVelocityAt,
} from '../../../lighting/rays/sceneTrace/sceneHitVelocityWgsl.ts'
import { VIEW_PRE_EXPOSED_WGSL } from '../../../post/exposure/preWgsl.ts'

/** The scene stage's bindings: the probes' records and pixels, the ray words, the radiance and ends written (the ends read and
 *  written in place), the cascades' uniform, the lights (the sky they hold), the list of the rays the screen left, the engine's blue
 *  noise, the probe cache's maps and the gather of it each probe's rays share (`SP_CACHE_RECORD`, the rays' pass's). */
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
  sceneRays: [12, 'buffer-read'],
  blue: [17, 'float'],
  cacheFinal: [18, 'uint'],
  cacheRaw: [19, 'uint'],
  cacheSky: [20, 'float'],
  cacheRecord: [21, 'uint'],
})
/** Where the stage reads the poses a hit's placement is carried by (`stHitVelocity`): the cut's worlds and the poses the last drawn frame drew, in group 0 after the fog's reads. */
export const TRACE_SCENE_POSES = { worlds: 40, previous: 41 } as const
/** The atlas of the cascades' probes, which the probe cache's lookup reads the probes' table in. */
export const TRACE_SCENE_PROBES = 9
/** Where the stage reads what its hits find: the global field its rays are marched through, its object grid and the surface atlas
 *  (`../../../lighting/surfaceAtlas/hitWgsl.ts`), from binding 22. */
export const TRACE_SCENE_HIT = surfaceHitBindingsFrom(0, 22)
/** Where the stage reads the fog's cubemap and its sampler, where the height fog is laid over the light of its rays (`viewProbeHeightFogOnGI`). */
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
 *  reads, the rays of the meshes finding their hit without it (`surfaceHitImprintsLayoutEntries`): a stage binds as many
 *  storage buffers as a device grants. */
export const traceMeshSceneEntries = (fog: boolean, light: LightAtlasFormat) =>
  sceneStageEntries(
    fog,
    light,
    [TRACE_SCENE_BINDINGS.at.sceneRays],
    surfaceHitImprintsLayoutEntries(TRACE_SCENE_HIT, light),
  )

const meshSceneLayouts = [false, true].map((fog) =>
  oncePerDeviceKey((device: GPUDevice, light: LightAtlasFormat) =>
    device.createBindGroupLayout({
      label: 'Trillion3D VIEW_PROBE_MESHES scene',
      entries: traceMeshSceneEntries(fog, light),
    }),
  ),
)
/** That layout, once a device, a fog and a light: what the kernel is compiled over and its group is made on. */
export const traceMeshSceneLayout = (device: GPUDevice, fog: boolean, light: LightAtlasFormat) =>
  meshSceneLayouts[+fog](device, light)

const C = TRACE_SCENE_BINDINGS.at

/** The bindings of the scene stage's group 0 a stage a pass adds reads (`screenStageShader`): the parameters, the cascades and the cache's maps. */
const ADDED_STAGE_READS: readonly number[] = [
  C.params,
  C.bounceGrid,
  C.cacheFinal,
  C.cacheRaw,
  C.cacheSky,
  TRACE_SCENE_PROBES,
]

/** Of the scene stage's `entries`, a layout's or a bind group's, those an added stage reads. */
export const addedStageReads = <Entry extends { binding: number }>(entries: readonly Entry[]) =>
  entries.filter(({ binding }) => ADDED_STAGE_READS.includes(binding))

/** @internal The layout of an added stage's group 0, read by `hairStageLimits.test.ts`: of the scene stage's, what its program reads and no storage
 *  buffer, so that the stage's own group has all a device grants a stage. */
export const addedStageSceneEntries = (light: LightAtlasFormat) =>
  addedStageReads(sceneStageEntries(false, light, [], []))

/** That layout, once a device and a light: what the kernel is compiled over and its group is made on. */
export const addedStageSceneLayout = oncePerDeviceKey(
  (device: GPUDevice, light: LightAtlasFormat) =>
    device.createBindGroupLayout({
      label: 'Trillion3D VIEW_PROBE_STAGE scene',
      entries: addedStageSceneEntries(light),
    }),
)

/**
 * ONE RAY MARCHED THROUGH THE WORLD FIELD (`spMarchRay`), from `start` (metres) along a direction over `[begin, reach]`, its
 * light read where it meets a surface: the march is the field's (`gdfTrace`: its step the distance read, its surface expanded by the
 * ray's time, and, where `dithered`, a ray stopped on a sample no mesh covers by noise, drawn at the ray's texel `coord` and the image's turn). The
 * light of a hit is the surface atlas's final lighting (`scGlobalHit`, `../../../lighting/surfaceAtlas/hitWgsl.ts`), the footprint of the ray's
 * cone at the hit — the cone the equal-area octahedron gives a texel of `side` texels a side (`scConeTangent`) — its radius. A hit also names its point (metres) and the object of the grid whose imprints lit it (`instance`, all ones for none), which the scene stage tells the speed of (`spHitPlacementMoving`). Lengths are metres for the
 * probes, centimetres for the field and the cache. `spMarch` is a probe's ray: it leaves a point the bias (`sp.scene.x`) off the probe's
 * surface along its normal (turned toward the ray on a probe with backface diffuse light) and again along itself, `begin` and `reach` are measured from there, and it is dithered.
 * `filterableMip`: the field's coarse mip is read through the hardware's filter, on a device with `float32-filterable`; the layout says the same (`traceSceneEntries`).
 */
export const spMarchWgsl = (light: LightAtlasFormat, filterableMip: boolean) =>
  wgslBlock(
    `SP_MARCH(${light},${filterableMip})`,
    [surfaceHitWgsl(TRACE_SCENE_HIT, light, filterableMip), BOUNCE_CM_WGSL],
    `/** A march: the light of what it met, whether it met anything, at what distance (metres), its point and the object whose imprints lit it;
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
 // no reading of what the ray meets: the ray is one that met nothing, the probe cache's or the sky's along it. A ray into the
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
 * THE SCENE STAGE'S ANSWER TO A PROBE'S RAY the screen did not answer: the march through the world field from where the screen
 * lost the ray (two biases back; the screen's end, `missed`) to the reach of the probe's cell (`spLocalReachBiased` at its `spCacheDither`: as far as the
 * probe cache is asked to be traced before it is read, the scene's limit where it covers none) — the surface atlas's light at a hit,
 * the sky light that leaks onto it weighed at the distance of the hit from where the march began —, then, for a ray the march left (the cache's eight probes gathered for it alone, none for a ray that hit), the light the probe cache holds along it and its distance as the
 * end (`spFarOf`: the environment's light and the furthest a ray looks where the cache covers none; a ray the cache's probes met no surface along keeps the furthest a ray looks too). The sky light that leaks onto what the ray found joins its light (`spSkyLeak`,
 * at the ray's end), and, where `fog`, the height fog (`spRayFogged`, `rayFogWgsl.ts`) is laid over the whole from the probe's own point over the end the ray reached — the
 * distance of the hit of a march, the cache's distance or the furthest a ray looks for a ray that hit nothing —, the light written once (`spRayLit`). A hit of the field's march moves as a hit of the scene's triangles does (`spHitPlacementMoving`): the field holds no velocity, so the hit takes the speed of the placement whose imprints lit it, and keeps in the ray's word, as its end, the reach it
 * was marched to, not the distance it hit at: a grazing hit's distance is noise the filters cannot remove.
 */
const sceneRay = (fog: boolean, light: LightAtlasFormat, filterableMip: boolean) =>
  wgslBlock(
    `SP_SCENE_RAY(${fog},${light},${filterableMip})`,
    fog
      ? [
          spMarchWgsl(light, filterableMip),
          SCENE_POSES,
          rayFogWgsl(TRACE_SCENE_FOG),
          SP_CACHE_RECORD,
        ]
      : [spMarchWgsl(light, filterableMip), SCENE_POSES, SP_CACHE_RECORD],
    `struct SpScene{radiance:vec3f,word:u32,}
@group(0) @binding(${C.cacheRecord}) var cacheRecord:texture_2d<u32>;
/** What the probe cache answers along \`d\` from the probe at the atlas place \`atlas\`: its eight probes round it, in the level the probe's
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
/** Whether what a ray of \`probe\` met at the world point \`point\` (metres) on the object of the grid \`instance\` (all ones for none) moves against
 *  it: that object is a placement the poses moved (\`SP_FLAG_POSES_MOVING\`; none, or a still image, never moves), at the speed it went at since
 *  the last drawn frame (\`stHitVelocity\`, the point from the eye) against the probe's (\`spHitMoving\`). Neither the global field nor a mesh's
 *  holds a velocity: a hit of either takes its placement's (\`traceMeshes\`), an HLOD cell's stand-in the root's it stands for (\`scHitPose\`: its
 *  instance is its own id, no index of the poses); a march's miss names no object, nor a stand-in the table does not hold. */
fn spHitPlacementMoving(probe:SpProbe,instance:u32,point:vec3f)->bool{
 if(instance==0xffffffffu||!spFlag(SP_FLAG_POSES_MOVING)){return false;}
 let pose=scHitPose(instance);
 if(pose==0xffffffffu){return false;}
 let speed=length(stHitVelocity(pose,point-view.display.yzw,sp.eyeXY,sp.eyeZ));
 return spHitMoving(probe,speed);
}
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
 // The march keeps its reach as the hit's end: the moving bit alone tells a ray that met a mover.
 return SpScene(spRayLit(radiance,probe,d,end,march.hit),spHitWord(stored,spHitPlacementMoving(probe,march.instance,march.point)));
}`,
  )

/** The scene stage, a thread a listed ray: its texel and where the screen left it read, its radiance and end written. `traceFar` is the
 *  probe cache's answer to the rays the traced stage left (`SP_FAR_PENDING`): the rays whose word carries the mark, alone. */
const traceSceneStage = (
  fog: boolean,
  light: LightAtlasFormat,
  filterableMip: boolean,
  amortized: boolean,
) =>
  wgslBlock(
    `SP_TRACE_SCENE(${fog},${light},${filterableMip}${amortized ? ',amortized' : ''})`,
    [
      spListedRays(C.sceneRays),
      SP_RAY_CONE,
      sceneRay(fog, light, filterableMip),
      SP_FAR_PENDING,
      SP_MESH_HIT,
      packLight,
      ditherLight,
      SP_TARGET_DITHER,
      VIEW_PRE_EXPOSED_WGSL,
    ],
    `@group(0) @binding(${C.radiance}) var radianceOut:texture_storage_2d<${F.trace},write>;
@group(0) @binding(${C.hit}) var hitIo:texture_storage_2d<${F.hit},read_write>;
@group(0) @binding(${C.lights}) var<storage,read> directLights:DirectLights;
fn spTraceLight(light:vec3f,texel:vec2i)->u32{
 return packLight(ditherLight(preExposed(light),spTargetDither(vec2u(texel),0)));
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
 let scene=spSceneRay(ray.probe,spRayDirection(ray.atlas,t,index),spHitDistance(textureLoad(hitIo,texel).r),${rayNoiseTexel(amortized)},spRayCone(ray.atlas,t),spCacheDither(index),ray.atlas);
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
 textureStore(hitIo,texel,vec4u(spHitWord(far.stored,false),0u,0u,0u));
}`,
  )

/** The scene stage's program over `side × side` rays a probe and `samples` of a tile, laying the height fog over the light of its rays where `fog`. */
export const traceSceneShader = (
  side: number,
  samples: readonly [number, number],
  fog: boolean,
  /** What the program holds beside the scene stage's entries: the meshes' stage (`traceMeshWgsl.ts`). */
  extra: readonly WgslDecl[] = [],
  /** The format the probe cache's final maps are stored in. */
  light: LightAtlasFormat = WORD_LIGHT_FORMAT,
  /** Whether the field's coarse mip is read through the hardware's filter (`spMarchWgsl`). */
  filterableMip: boolean,
  /** Whether a probe is traced once in a period of images (`rayNoiseTexel`). */
  amortized = false,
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
      traceSceneStage(fog, light, filterableMip, amortized),
      ...extra,
    ],
  )
