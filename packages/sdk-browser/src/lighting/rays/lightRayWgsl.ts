// The ray from a surface point to a point drawn on a light (`rtSample`: a sun's disk, a lamp's sphere, a tube's capsule, a
// rectangle's face), which the traced shadows, the hit lighting and the fog's traced sun cast through the scene's triangles.
import { sampleCone } from '../../../../math/src/wgsl/coneSampling.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { sampleSphereEven } from '../../../../math/src/wgsl/sampling.ts'
import { buildSphericalRect, sampleSphericalRect } from '../../../../math/src/wgsl/sphericalRect.ts'
import { lightTraits } from '../direct/lightReachWgsl.ts'
import { RECT_BARN_DOORS_WGSL } from '../direct/rectBarnDoorsWgsl.ts'
import { LIGHT_CAPSULE_WGSL } from '../lightSampling/lightTraceWgsl.ts'

/** The reach of a sun's ray: the sun has no end to be stopped at. */
export const RAY_TRACED_SUN_REACH = '1.0e27'

export const RAY_WGSL = wgslBlock(
  'RAY_TRACED_RAY_WGSL',
  [
    sampleCone,
    sampleSphereEven,
    buildSphericalRect,
    sampleSphericalRect,
    lightTraits,
    LIGHT_CAPSULE_WGSL,
    RECT_BARN_DOORS_WGSL,
  ],
  `struct RtRay{direction:vec3f,reach:f32,valid:bool,}
fn rtLamp(light:DirectLight,P:vec3f,e:vec2f)->RtRay{
 let toLight=light.positionRange.xyz-P;
 let radius=light.shape.x;
 let distance2=dot(toLight,toLight);
 if(distance2<=radius*radius){
  let onSphere=light.positionRange.xyz+sampleSphereEven(e)*radius;
  let toPoint=onSphere-P;
  let reach=max(length(toPoint),1e-6);
  return RtRay(toPoint/reach,reach,true);
 }
 let away=sqrt(distance2);
 let sin2=radius*radius/distance2;
 let sampled=sampleCone(e,sin2,toLight*(1.0/(away+1e-4)),true);
 let cosTheta=dot(sampled.xyz,toLight/away);
 return RtRay(sampled.xyz,away*(cosTheta-sqrt(max(sin2-(1.0-cosTheta*cosTheta),0.0))),true);
}
fn rtTube(light:DirectLight,P:vec3f,e:vec2f)->RtRay{
 let sampled=sampleCapsule(light.positionRange.xyz-P,emitterAxisOf(light),light.shape.x,2.0*tubeHalfLengthOf(light),e);
 return RtRay(sampled.xyz,sampled.w,sampled.w>0.0);
}
fn rtRect(light:DirectLight,P:vec3f,e:vec2f)->RtRay{
 let across=light.shape.xyz;
 let sides=vec2f(length(across),light.shape.w);
 let axis=light.directionCone.xyz;
 let along=across/max(sides.x,1e-12);
 let up=normalize(cross(along,axis));
 let o=light.positionRange.xyz-P;
 // The part of the face its barn doors leave the point; one they hide whole gives no ray.
 let shown=rectShownSpan(o,axis,across,up*sides.y,light.traits.yz);
 if(!(shown.z*shown.w>0.0)){return RtRay(normalize(o),length(o),false);}
 let rect=buildSphericalRect(o+along*shown.x+up*shown.y,along,up,-axis,shown.zw);
 let sampled=sampleSphericalRect(e,rect);
 return RtRay(sampled.direction,sampled.distance,dot(sampled.direction,axis)<=0.0);
}
fn rtSun(light:DirectLight,e:vec2f)->RtRay{
 let sampled=sampleCone(e,light.traits.z*light.traits.z,-light.directionCone.xyz,false);
 return RtRay(sampled.xyz,${RAY_TRACED_SUN_REACH},true);
}
fn rtSample(light:DirectLight,P:vec3f,e:vec2f)->RtRay{
 if(isSun(light)){return rtSun(light,e);}
 if(isRect(light)){return rtRect(light,P,e);}
 if(tubeHalfLengthOf(light)>0.0){return rtTube(light,P,e);}
 return rtLamp(light,P,e);
}`,
)
