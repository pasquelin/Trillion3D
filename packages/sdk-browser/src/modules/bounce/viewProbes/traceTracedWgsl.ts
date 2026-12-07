import {
  NO_SCENE_MASKS,
  sceneMaskKey,
  type SceneMaskPrograms,
} from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { dagReadLayoutEntries } from '../../../geometry/dag/shader/bindings.ts'
import { computeBufferEntry } from '../../../gpu/core/computeBindings.ts'
import { ditherLight, packLight } from '../../../gpu/core/smallFloatWgsl.ts'
import { DIRECT_LIGHT_WGSL } from '../../../lighting/direct/lightWgsl.ts'
import {
  SCENE_HIT_VELOCITY_WGSL,
  sceneHitVelocityEntry,
} from '../../../lighting/rays/sceneTrace/sceneHitVelocityWgsl.ts'
import { sceneTraceAvoidWgsl } from '../../../lighting/rays/sceneTrace/avoidWgsl.ts'
import { sceneMaskedLayoutEntries } from '../../../lighting/rays/sceneTrace/sceneMaskWgsl.ts'
import { surfaceHitImprintsLayoutEntries } from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import { WORD_LIGHT_FORMAT, type LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { bounceBindingsWgsl } from '../../../lighting/bounce/gridWgsl.ts'
import { tracedHitLightWgsl } from '../../../lighting/bounce/tracedHitWgsl.ts'
import { LIT_MATERIAL_WGSL } from '../../../lighting/rays/hit/pathWgsl.ts'
import { spCommon, spParams } from '../../../lighting/bounce/screen/commonWgsl.ts'
import { spProbeRecords, spReach } from './probesWgsl.ts'
import { rayFogLayoutEntries } from '../../../lighting/rays/view/rayFog.ts'
import {
  TRACE_TRACED_FOG,
  TRACE_TRACED_HIT,
  TRACE_TRACED_SCENE,
} from '../../../lighting/rays/sceneTrace/tracedBindings.ts'
import { rayFogWgsl } from '../../../lighting/bounce/screen/rayFogWgsl.ts'
import {
  VIEW_PROBE_FORMATS as F,
  bindingTable,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { SP_FAR_PENDING, SP_RAY_CONE, spListedRays } from './listedRaysWgsl.ts'
import { spRays } from './traceWgsl.ts'
import { spMoversWgsl } from './moversWgsl.ts'
import { VIEW_PRE_EXPOSED_WGSL } from '../../../post/exposure/preWgsl.ts'

/**
 * THE SCENE STAGE'S RAYS CAST THROUGH THE SCENE'S TRIANGLES (`traceTriangles`): the stage that answers the rays the screen left when
 * the scene has acceleration structures, in place of the march through the world field (`traceSceneWgsl.ts`, which the
 * image keeps until this program is compiled and wherever the scene trace is not made). It is split from the probe cache's answer
 * (`traceFar`, there) by WebGPU's limits of sixteen sampled textures and eight storage buffers a stage: the cut's four record tables and the
 * scene trace's three buffers leave no room for the cache's maps.
 *
 * A thread is a listed ray (`spListed`). The ray leaves the probe's surface along the normal by `viewProbeHardwareRayTracingNormalBias`
 * (turned toward the ray on a probe with backface diffuse light), from where the screen lost it — its end, `missed` — pulled
 * back by the pull-back bias (not nearer than the ray bias, `viewProbeHardwareRayTracingBias`, the hair's for a hair pixel) to the
 * probe's reach (`spLocalReachBiased` at the probe's `spCacheDither`, no nearer than the ray bias): a ray whose start is not before its end is not traced. It passes the translucent
 * primitives and avoids the geometry it starts on as `surfaceAtlasHardwareRayTracingAvoidSelfIntersections` says (`SELF_INTERSECTION`):
 * the back faces of the primitives that are not two-sided culled; or traced again from past a first hit that is a back face nearer than
 * the trace's `skipBackFaceDistance` or a two-sided hit nearer than its `skipTwoSidedDistance`; or such hits passed as it travels.
 * A trace that stopped before its walk was whole and held no hit is a hit, black, at the ray's end; one that held a hit lights it as a whole trace does.
 * The light of a hit is the surface atlas's, read at its point from the imprints of the placement it met (`scHitPlacement` by the object the hit
 * names: the rank of its root, or the stand-in of its HLOD cell's actor, `scEvaluateMeshImprints`: the coarse pages, no feedback), with the hit's normal and the footprint of the ray's cone
 * at the hit, over `sp.tracedHit.x` centimetres of depth bias; nothing from a hit nearer than `sp.tracedHit.y` centimetres, nor from the back
 * of a one-sided primitive. A hit writes its light, dithered by the probe tile's blue noise (`ditherLight`), and its distance (no
 * further than the furthest a ray looks), moving when the speed of the probe's surface and the speed of the placement the hit met
 * (`stHitVelocity`: its point less where the last image drew it) differ by more than the setting's share of the probe's depth (a metre at least); a ray that hit nothing writes the mark that leaves it to
 * the probe cache (`SP_FAR_PENDING`) and keeps its light as the screen left it. Where the height fog is laid over the light of the probes' rays
 * (`viewProbeHeightFogOnGI`), a hit's light is fogged (`spRayFogged`, `rayFogWgsl.ts`) before it is written, from where the ray started (`spTracedStart`) over the distance it hit at.
 * The probe cache holds no mover (`../probeRayTracedWgsl.ts`): a ray that crosses a mover's cluster past its reach (`movers`, `moversWgsl.ts`) is
 * traced on to where it leaves that cluster's box, so a mover it meets there, and what it hides, are this image's (`spMoversReach`).
 */
export const TRACE_TRACED_BINDINGS = bindingTable({
  params: [0, 'uniform'],
  info: [2, { store: F.info, access: 'read-only' }],
  normal: [3, 'uint'],
  pixels: [4, 'buffer-read'],
  ray: [5, { store: F.ray, access: 'read-only' }],
  radiance: [8, { store: F.trace }],
  hit: [14, { store: F.hit, access: 'read-write' }],
  bounceGrid: [11, 'uniform'],
  sceneRays: [12, 'buffer-read'],
  blue: [13, 'float'],
  movers: [30, 'uniform'],
})
/** The five top bits, all set, of a ray's word in the trace's radiance texture: they mark a hit to light again where it stands (the hit shading's passes), the low fifteen bits holding the key of its material (`litMaterialKey`). A packed light never sets them all (the blue's exponent field tops at 11110), so a bright ray is never taken for a mark. */
export const SP_LIT_MARK = 0xf8000000

/** The cells' table the coverage names without reading: declared, in no layout. */
const TRACED_CELL_TABLE = 15
/** The layout of the stage's group 0: its own bindings, the cut's tables and the poses the last image drew, the imprints a hit reads, and, where `fog`, the lights and the fog's reads. */
export const traceTracedEntries = (fog: boolean, light: LightAtlasFormat = WORD_LIGHT_FORMAT) => [
  ...TRACE_TRACED_BINDINGS.entries,
  ...dagReadLayoutEntries(),
  sceneHitVelocityEntry(),
  ...surfaceHitImprintsLayoutEntries(TRACE_TRACED_HIT, light),
  ...(fog ? [computeBufferEntry(TRACE_TRACED_FOG.lights, 'read-only-storage')] : []),
  ...rayFogLayoutEntries(TRACE_TRACED_FOG, fog),
]
/** The layout of the stage's scene trace group. */
export const traceTracedSceneEntries = () => sceneMaskedLayoutEntries(TRACE_TRACED_SCENE.first)

const T = TRACE_TRACED_BINDINGS.at

/** The text of the traced ray: its start off the surface and the ray itself; with `hitShaded` a hit on a triangle is not lit here but marked (`spTracedMark`: the hit shading's bit and the key of the hit's material, for the passes that follow). */
/** Where the ray `d` of `probe` starts (`spTracedStart`): off the surface along its normal (turned toward the ray on a probe with backface diffuse light) by the normal bias. */
export const SP_TRACED_START = wgslBlock(
  'SP_TRACED_START',
  [],
  `fn spTracedStart(probe:SpProbe,d:vec3f)->vec3f{
 var normal=probe.N;
 if(probe.foliage&&dot(normal,d)<0.0){normal=-normal;}
 return probe.P+sp.traced.y*normal;
}`,
)

const spTracedRayText = (
  hitShaded: boolean,
) => `struct SpTraced{radiance:vec3f,distance:f32,hit:bool,speed:f32,}
${hitShaded ? 'var<private> spTracedMark:u32=0u;\n' : ''}
/** The ray \`d\` of \`probe\` that the screen left at \`missed\` metres, to the \`reach\` of its cell — on to where it leaves a mover's cluster it crosses
 *  past it (\`spMoversReach\`) —, traced against the scene's triangles; \`speed\` the metres the placement it hit moved since the last image. */
fn spTracedRay(probe:SpProbe,d:vec3f,missed:f32,reach:f32,side:f32)->SpTraced{
 var rayBias=sp.traced.x;
 if(probe.hair){rayBias=max(rayBias,sp.traced.z);}
 var tMin=max(missed,rayBias);
 let origin=spTracedStart(probe,d);
 // Past its reach the probe cache answers, which holds no mover: a mover's cluster on the way is traced through, this image.
 let tMax=spMoversReach(origin-view.display.yzw,d,max(reach,rayBias));
 var out=SpTraced(vec3f(0.0),tMax,false,0.0);
 if(!(tMin<tMax)){return out;}
 // The pull-back is applied only to a ray that did not reach its end, so that it is not traced again.
 tMin=max(tMin-sp.traced.w,rayBias);
 // Avoids the geometry the ray starts on as the setting says (stTraceAvoiding).
 let hit=stTraceAvoiding(origin-view.display.yzw,d,tMin,tMax,u32(sp.tracedHit.z));
 // A trace that stopped before its walk was whole and held no hit is a black hit at the ray's end; one that held a hit keeps its light.
 if(!hit.hit){
  out.hit=!stComplete;
  return out;
 }
 out.hit=true;
 out.distance=hit.distance;
 // No pose moved since the poses the last drawn frame drew were kept: the hit's placement stands where it stood, its speed exactly zero.
 if(spFlag(SP_FLAG_POSES_MOVING)){out.speed=length(stHitVelocity(hit.placement,origin-view.display.yzw+d*hit.distance,stParams.eyeXY,stEyeZ()));}
${
  hitShaded
    ? ` // The hit is lit again where it stands (the hit shading's passes); the key of its material sorts it.
 spTracedMark=${SP_LIT_MARK}u|(litMaterialKey(hit.placement,hit.record)&0x7fffu);`
    : ` // A hit too near to tell from the surface itself would light it with its own light; the back of a one-sided surface has no imprints.
 out.radiance=tracedHitLight(hit,origin,d,side,sp.tracedHit.x,sp.tracedHit.y,vec2u(0u));`
}
 return out;
}`

/** The radiance a ray cast through the scene's triangles finds (`spTracedRay`), and the distance it went. */
const spTracedRayWgsl = (
  light: LightAtlasFormat,
  programs: SceneMaskPrograms,
  hitShaded: boolean,
) =>
  wgslBlock(
    `SP_TRACED_RAY(${light},${sceneMaskKey(programs)},${hitShaded})`,
    [
      SP_TRACED_START,
      sceneTraceAvoidWgsl(TRACE_TRACED_SCENE.group, TRACE_TRACED_SCENE.first, programs),
      spMoversWgsl(T.movers),
      SCENE_HIT_VELOCITY_WGSL,
      hitShaded
        ? LIT_MATERIAL_WGSL
        : tracedHitLightWgsl(TRACE_TRACED_HIT, TRACE_TRACED_SCENE, light, programs),
    ],
    spTracedRayText(hitShaded),
  )

/** The light of a hit (`spTracedLit`), `ray` of `probe` along `d`: the height fog laid over it, from where the ray started over the distance it hit at, where `fog`
 *  (`spRayFogged`, `rayFogWgsl.ts`), which reads the lights the stage then binds; the light of the hit as it is otherwise. */
const spTracedLit = (
  fog: boolean,
  light: LightAtlasFormat,
  programs: SceneMaskPrograms,
  hitShaded: boolean,
) =>
  wgslBlock(
    `spTracedLit(${fog},${light},${sceneMaskKey(programs)},${hitShaded})`,
    fog
      ? [
          spTracedRayWgsl(light, programs, hitShaded),
          DIRECT_LIGHT_WGSL,
          rayFogWgsl(TRACE_TRACED_FOG),
        ]
      : [spTracedRayWgsl(light, programs, hitShaded)],
    `${fog ? `@group(0) @binding(${TRACE_TRACED_FOG.lights}) var<storage,read> directLights:DirectLights;\n` : ''}fn spTracedLit(ray:SpTraced,probe:SpProbe,d:vec3f)->vec3f{
 return ${fog ? 'spRayFogged(ray.radiance,spTracedStart(probe,d),d,ray.distance,true)' : 'ray.radiance'};
}`,
  )

/** The stage, a thread a listed ray: its texel and where the screen left it read, a hit's light and the ray's end written. */
const traceTriangles = (
  fog: boolean,
  light: LightAtlasFormat,
  programs: SceneMaskPrograms,
  hitShaded: boolean,
) =>
  wgslBlock(
    `SP_TRACE_TRIANGLES(${fog},${light},${sceneMaskKey(programs)},${hitShaded})`,
    [
      spListedRays(T.sceneRays),
      SP_RAY_CONE,
      spTracedRayWgsl(light, programs, hitShaded),
      SP_FAR_PENDING,
      ditherLight,
      packLight,
      VIEW_PRE_EXPOSED_WGSL,
      spTracedLit(fog, light, programs, hitShaded),
    ],
    `@group(0) @binding(${T.radiance}) var radianceOut:texture_storage_2d<${F.trace},write>;
@group(0) @binding(${T.hit}) var hitIo:texture_storage_2d<${F.hit},read_write>;
@compute @workgroup_size(WORKGROUP_THREADS)
fn traceTriangles(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) groups:vec3u){
 let listed=spListed(id,groups);
 if(!listed.ok){return;}
 let texel=vec2i(listed.at);
 let t=listed.at%SP_TRACE;
 let index=spIndexOf(listed.atlas);
 let own=probePixels[index];
 let probe=listed.probe;
 let reach=spLocalReachBiased(probe.P,0u,spCacheDither(index));
 var ray=SpTraced(vec3f(0.0),reach,false,0.0);
 let direction=spRayDirection(listed.atlas,t,index);
 if(spFlag(SP_FLAG_SCENE_TRACES)){
  ray=spTracedRay(probe,direction,spHitDistance(textureLoad(hitIo,texel).r),reach,spRayCone(listed.atlas,t));
  // A marked hit is lit by the hit shading's passes, which add the sky light that leaks onto it.
  if(ray.hit${hitShaded ? '&&spTracedMark==0u' : ''}){ray.radiance+=spSkyLeak(direction,ray.distance);}
 }
 let end=min(ray.distance,spMaxTrace());
 if(!ray.hit){
  textureStore(hitIo,texel,vec4u(SP_FAR_PENDING,0u,0u,0u));
  return;
 }
${
  hitShaded
    ? ` // A hit on a triangle leaves its mark for the hit shading's passes, which write its light; a black hit at the ray's end is lit as it stands.
 if(spTracedMark!=0u){textureStore(radianceOut,texel,vec4u(spTracedMark,0u,0u,0u));}else{
  let noise=blueNoiseVec2(spProbeTile(index,own),sp.mode.w).y;
  textureStore(radianceOut,texel,vec4u(packLight(ditherLight(preExposed(spTracedLit(ray,probe,direction)),noise)),0u,0u,0u));
 }
 textureStore(hitIo,texel,vec4u(spHitWord(end,spHitMoving(probe,ray.speed)),0u,0u,0u));`
    : ` let lit=spTracedLit(ray,probe,direction);
 let moving=spHitMoving(probe,ray.speed);
 let noise=blueNoiseVec2(spProbeTile(index,own),sp.mode.w).y;
 textureStore(radianceOut,texel,vec4u(packLight(ditherLight(preExposed(lit),noise)),0u,0u,0u));
 textureStore(hitIo,texel,vec4u(spHitWord(end,moving),0u,0u,0u));`
}
}`,
  )

/** The stage's program over `side × side` rays a probe and `samples` of a tile, laying the height fog over the light of its hits where `fog`; with `hitShaded` the hits on triangles are marked for the hit shading's passes (`hitShadedWgsl.ts`) in place of being lit from the imprints. */
export const traceTracedShader = (
  side: number,
  samples: readonly [number, number],
  fog: boolean,
  light: LightAtlasFormat = WORD_LIGHT_FORMAT,
  programs: SceneMaskPrograms = NO_SCENE_MASKS,
  hitShaded = false,
) =>
  wgslProgram(
    `${spParams(T.params)}
${wgslConsts({ SP_TRACE: side })}`,
    [
      bounceBindingsWgsl(0, T.bounceGrid, TRACED_CELL_TABLE),
      spCommon(samples),
      spReach,
      spProbeRecords(T.info, T.normal, true),
      spRays(T.ray, T.pixels, T.blue, true),
      traceTriangles(fog, light, programs, hitShaded),
    ],
  )
