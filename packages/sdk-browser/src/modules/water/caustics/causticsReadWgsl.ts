import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import {
  CAUSTIC_FEET,
  CAUSTIC_MAP_SIDE,
  CAUSTIC_REACH_AT as R,
  CAUSTIC_REACH_WORDS,
  CAUSTIC_WINDOWS,
} from './layout.ts'

/** Where a program of the lights binds the caustics: the map's uniform and the view's, the map and its sampler, the words that
 *  say what the image drew of it. */
export interface CausticReadBindings {
  readonly map: number
  readonly view: number
  readonly texture: number
  readonly sampler: number
  readonly reach: number
}

/** The map's uniform at `map`: the depths of its slices, its windows (centre, width, width of the drawn surface), the way the sun's
 *  light travels, the metres the mean refracted ray goes across per metre down, and the count of waves. */
export const causticMapWgsl = (map: number) =>
  wgslBlock(
    `causticMapWgsl(${map})`,
    [],
    `struct CausticMap{slices:vec4f,windows:array<vec4f,${CAUSTIC_WINDOWS}>,sun:vec4f,shear:vec2f,waves:u32,pad:u32,slide:vec4f,perMetre:f32,strength:f32,}
@group(0) @binding(${map}) var<uniform> causticMap:CausticMap;`,
  )

/** Where a point given from the eye lies in the map, by the two uniforms at `map` and `view`. */
export const causticPlaceWgsl = (map: number, view: number) =>
  wgslBlock(
    `causticPlaceWgsl(${map}, ${view})`,
    [causticMapWgsl(map)],
    `struct CausticView{toScene:mat4x4f,foot:vec4f,eye:vec2f,pixel:vec2f,level:f32,fade:f32,size:vec2f,rect:vec4u,camera:vec3f,feet:array<vec4f,${CAUSTIC_FEET}>,}
@group(0) @binding(${view}) var<uniform> causticView:CausticView;
/** Whether the point at, from the eye, lies in the basin k. */
fn causticWithin(k:u32,at:vec2f)->bool{let foot=causticView.feet[k];return all(at>=foot.xy)&&all(at<=foot.zw);}
/** The depth of the point P under the water the pattern reaches, 0 out of it: the box of the basins, then each. */
fn causticDepthOf(P:vec3f)->f32{
 let depth=causticView.level-P.y;
 let faded=depth*causticView.fade;
 let out=faded<=0.0||faded>=1.0||any(P.xz<causticView.foot.xy)||any(P.xz>causticView.foot.zw);
 if(out){return 0.0;}
 return select(0.0,depth,${Array.from({ length: CAUSTIC_FEET }, (_, k) => `causticWithin(${k}u,P.xz)`).join('||')});
}
/** The point P at depth carried back to the rest surface along the mean refracted ray. */
fn causticAt(P:vec3f,depth:f32)->vec2f{return P.xz+causticView.eye-causticMap.shear*depth;}
/** The weights of the four slices at depth; what they leave of 1 is the surface's own, where the light is even. */
fn causticWeights(depth:f32)->vec4f{
 let s=causticMap.slices;
 let t=saturate((vec4f(depth)-vec4f(0.0,s.xyz))/(s-vec4f(0.0,s.xyz)));
 return t-vec4f(t.yzw,0.0);
}
/** How far inside window layer the point is: 1 within, 0 at its edge. */
fn causticInside(layer:u32,at:vec2f)->f32{
 let window=causticMap.windows[layer];
 let out=abs(at-window.xy)*2.0/window.z;
 return saturate((1.0-max(out.x,out.y))*8.0);
}`,
  )

/**
 * THE CAUSTICS AS THE SUN'S PASS READS THEM: `causticSunShare(layer, P)`, what the light of the sun of shadow layer `layer` is
 * multiplied by at the point `P` of the world, 1 out of the water and for any sun but the first, which they are planned for. Read where the sun is lit, its shadow
 * already known: no pass over the image, no mask read again and written again. A uniform of zeros answers 1 everywhere.
 */
export const causticsReadWgsl = ({ map, view, texture, sampler, reach }: CausticReadBindings) =>
  wgslBlock(
    `causticsReadWgsl(${map}, ${view}, ${texture}, ${sampler}, ${reach})`,
    [causticPlaceWgsl(map, view)],
    `@group(0) @binding(${texture}) var causticTexture:texture_2d_array<f32>;
@group(0) @binding(${sampler}) var causticLinear:sampler;
@group(0) @binding(${reach}) var<storage,read> causticReach:array<u32,${CAUSTIC_REACH_WORDS}>;
/** The share of window layer at at of the rest plane. Two slices blended lose contrast, their lines lying apart: it is
 *  given back as for patterns alike by half, the mean left at 1. */
fn causticWindow(layer:u32,at:vec2f,weights:vec4f,footprint:f32)->f32{
 let window=causticMap.windows[layer];
 let level=log2(max(footprint*${CAUSTIC_MAP_SIDE}.0/window.z,1.0));
 let held=textureSampleLevel(causticTexture,causticLinear,(at-window.xy)/window.z+vec2f(0.5),layer,level);
 let drawn=vec4f((vec4u(causticReach[${R.used}u+layer])>>vec4u(0u,1u,2u,3u))&vec4u(1u));
 let blend=dot(weights.xyz,weights.yzw);
 return 1.0+dot(weights*drawn,held-vec4f(1.0))*inverseSqrt(1.0-blend);
}
/** The share of the sun's light the point P, from the eye, receives through the waves: 1 out of the water. The pattern
 *  fades with the depth; the pixel's footprint and the sun's disk (0.0093 metre a metre of water) pick the level. */
fn causticShare(P:vec3f)->f32{
 let depth=causticDepthOf(P);
 if(depth<=0.0){return 1.0;}
 let faded=depth*causticView.fade;
 let at=causticAt(P,depth);
 let far=causticInside(1u,at);
 let near=causticInside(0u,at);
 if(max(near,far)<=0.0){return 1.0;}
 let away=length(P);
 // The geometric mean of a pixel's two sides on a level floor: grazing, it is long but thin.
 let pixel=away*causticView.pixel.x*sqrt(away/max(abs(P.y),away*0.02))+causticView.pixel.y;
 let footprint=max(pixel,depth*0.0093);
 let weights=causticWeights(depth);
 var share=1.0;
 if(near<1.0&&far>0.0){share=mix(1.0,causticWindow(1u,at,weights,footprint),far);}
 if(near>0.0){share=mix(share,causticWindow(0u,at,weights,footprint),near);}
 return max(mix(1.0,share,1.0-faded*faded),0.0);
}
fn causticSunShare(layer:u32,P:vec3f)->f32{
 if(layer!=0u){return 1.0;}
 return causticShare(P-causticView.camera);
}`,
  )
