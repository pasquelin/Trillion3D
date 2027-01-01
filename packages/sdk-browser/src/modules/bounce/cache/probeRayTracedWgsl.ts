import {
  NO_SCENE_MASKS,
  sceneMaskKey,
  type SceneMaskPrograms,
} from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { sceneMaskWgsl } from '../../../lighting/rays/sceneTrace/sceneMaskWgsl.ts'
import { sceneTraceWgsl } from '../../../lighting/rays/sceneTrace/sceneTraceWgsl.ts'
import { CACHE_LIT_MARKING_WGSL } from './cacheLitMark.ts'
import type { SurfaceHitBindings } from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { PROBE_RAY_WGSL } from '../../../lighting/bounce/probeRayWgsl.ts'
import { tracedHitLightWgsl } from '../../../lighting/bounce/tracedHitWgsl.ts'

/** What a hit brings back: the light of its imprints, or, where it is marked for the hit shading's passes, its mark. */
const hitAnswer = (hitShaded: boolean) =>
  hitShaded
    ? 'probeMark=vec2u(cacheLitMark(hit.placement,hit.record,hit.frontFace,hit.twoSided),bitcast<u32>(hit.distance));'
    : 'out.lighting=tracedHitLight(hit,origin,d,side,cache.traced.y,cache.traced.z,coord);'

/**
 * THE RAY OF A WORLD PROBE CAST THROUGH THE SCENE'S TRIANGLES (`probeRay`, answering what `probeRayWgsl.ts`'s does): the same ray,
 * traced against the primitives' acceleration structures (`../rays/sceneTrace/sceneTraceWgsl.ts`, in group `scene.group`) where the
 * scene has them, instead of marched through the world field.
 *
 * The ray leaves the probe's centre `origin` along `d` (nothing along the normal: it has none), from `begin` metres to the probes'
 * `reach` less the pullback bias (`cache.traced.x`, never before `begin`), ignoring the translucent primitives and culling no face, so
 * that a ray that starts inside a wall finds it and leaks less; the self-intersections are not avoided. It passes by the placements whose
 * pose moved since the last drawn frame (`ST_SKIP_MOVING`, the culling's word): a probe's maps are kept for the images till it is traced
 * again, and a mover held in them stays where the ray met it, each probe its own age — the soft blotches a car leaves on a wall behind
 * it. The cache holds the still world; a mover is found this image by the view probes' own rays, which trace past their reach where
 * a mover's box lies on their way (`screen/moversWgsl.ts`). A trace that stopped before
 * its walk was whole (`stComplete`) and found nothing is a black hit at the end of the ray; one that found a hit keeps the hit's light. A
 * ray that hits nothing and was whole leaves the scene (`open`, the caller reading the sky along it). A hit brings the light of the imprints of the
 * placement it met (`tracedHitLight`, `tracedHitWgsl.ts`: the sampling depth bias is `cache.traced.y`, centimetres, and a hit nearer than
 * `cache.traced.z` centimetres brings none), each a hit all the same, and the answer says whether the surface faces the ray and whether it is
 * two-sided (`front`, `twoSided`). The ray is taken to the eye's frame the scene trace works in (`cache.eye`). A program that calls it
 * declares the cache's parameters (`cache`, `PROBE_CACHE_PARAMS`).
 *
 * With `hitShaded` a hit is not lit from the imprints but marked for the hit shading's passes (`./cacheHitShadedWgsl.ts`): `probeMark` holds the mark word
 * (`CACHE_LIT_MARK`, the key of the hit's material in its low fifteen bits, `litMaterialKey`, and whether the surface faces the ray and is two-sided) and the
 * distance of the hit, and the answer's light is none; a ray that marks nothing leaves it zero.
 */
export const probeRayTracedWgsl = (
  imprints: Pick<SurfaceHitBindings, 'group' | 'imprints' | 'instances'>,
  scene: { readonly group: number; readonly first: number },
  light: LightAtlasFormat,
  programs: SceneMaskPrograms = NO_SCENE_MASKS,
  hitShaded = false,
) =>
  wgslBlock(
    `probeRayTracedWgsl(${imprints.group},${imprints.imprints},${imprints.instances},${scene.group},${scene.first},${light},${sceneMaskKey(programs)},${hitShaded})`,
    [
      PROBE_RAY_WGSL,
      sceneTraceWgsl(scene.group, scene.first, programs),
      ...(hitShaded
        ? [CACHE_LIT_MARKING_WGSL, sceneMaskWgsl(scene.group, scene.first, programs)]
        : [tracedHitLightWgsl(imprints, scene, light, programs)]),
    ],
    `fn probeRay(origin:vec3f,d:vec3f,begin:f32,reach:f32,side:f32,coord:vec2u)->ProbeRay{
 var out=ProbeRay(vec3f(0.0),1.0,max(reach-cache.traced.x,begin),0u,true,false);
 let end=out.distance;
 let hit=stTrace(StRay(origin-cache.eye.xyz,d,begin,end,ST_SKIP_TRANSLUCENT|ST_SKIP_MOVING));
 out.steps=stSteps;
 if(hit.hit){
  out.front=hit.frontFace;
  out.twoSided=hit.twoSided;
 }
 if(!hit.hit){
  if(!stComplete){out.open=0.0;}
  return out;
 }
 out.open=0.0;
 out.distance=hit.distance;
 ${hitAnswer(hitShaded)}
 return out;
}`,
  )
