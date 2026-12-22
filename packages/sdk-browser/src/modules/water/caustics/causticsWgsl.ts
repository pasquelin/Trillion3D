import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { WAVE_FLOATS, WAVE_TERMS } from '../../deformation/engine.ts'
import {
  CAUSTIC_DRAW_BINDINGS as D,
  CAUSTIC_LAY_BINDINGS as L,
  CAUSTIC_LEVEL_BINDINGS as M,
  CAUSTIC_MAP_SIDE,
  CAUSTIC_QUADS,
  CAUSTIC_SLICES,
  CAUSTIC_WINDOWS,
  WATER_INDEX,
} from './layout.ts'

/** The map's uniform: the depths of its slices, its windows (centre, width, width of the drawn surface), the way the sun's
 *  light travels, the metres the mean refracted ray goes across per metre down, and the count of waves. */
const CAUSTIC_MAP_WGSL = wgslBlock(
  'CAUSTIC_MAP_WGSL',
  [],
  `struct CausticMap{slices:vec4f,windows:array<vec4f,${CAUSTIC_WINDOWS}>,sun:vec4f,shear:vec2f,waves:u32,pad:u32,}
@group(0) @binding(${D.map}) var<uniform> causticMap:CausticMap;`,
)

/**
 * THE DRAW OF THE MAP. Each vertex of a flat grid is a point of the rest surface: the waves carry it (`WAVE_TERMS`, the
 * formula the physics and the drawn surface read), the sun's ray is refracted at its normal and followed down to the
 * slice's depth. The light a triangle brings is what its surface catches of the sun — its area seen from the sun, carried
 * back to the rest plane along the sun's rays —, over the area it falls on: summed by the additive blend, the light is only
 * moved. An instance is a slice of a window.
 */
const CAUSTIC_DRAW_WGSL = wgslBlock(
  'CAUSTIC_DRAW_WGSL',
  [CAUSTIC_MAP_WGSL],
  `@group(0) @binding(${D.waves}) var<storage,read> positions:array<f32>;
const CAUSTIC_SIDE:u32=${CAUSTIC_QUADS + 1}u;
/** Where the light that meets the rest point at falls at depth, in the map's coordinates (xy), and the point of the
 *  rest plane the same light would have crossed (zw). */
fn causticLanding(at:vec2f,depth:f32)->vec4f{
 let p=vec3f(at.x,0.0,at.y);
 var d=vec3f(0.0);
 var n=vec3f(0.0,1.0,0.0);
 for(var i=0u;i<causticMap.waves;i++){
  let b=i*${WAVE_FLOATS}u;
  ${WAVE_TERMS}
 }
 let sun=causticMap.sun.xyz;
 let ray=refract(sun,normalize(n),${1 / WATER_INDEX});
 let place=at+d.xz;
 let fall=max(depth+d.y,0.0)/max(-ray.y,0.05);
 return vec4f(place+ray.xz*fall-causticMap.shear*depth,place-sun.xz*(d.y/sun.y));
}
struct CausticVertex{@builtin(position) position:vec4f,@location(0) source:vec2f,@location(1) @interpolate(flat) slice:u32,}
@vertex fn vsCaustic(@builtin(vertex_index) vertex:u32,@builtin(instance_index) instance:u32)->CausticVertex{
 let slice=instance%${CAUSTIC_SLICES.length}u;
 let window=causticMap.windows[instance/${CAUSTIC_SLICES.length}u];
 let cell=vec2f(f32(vertex%CAUSTIC_SIDE),f32(vertex/CAUSTIC_SIDE))/${CAUSTIC_QUADS}.0;
 let landing=causticLanding(window.xy+(cell-vec2f(0.5))*window.w,causticMap.slices[slice]);
 let across=(landing.xy-window.xy)*2.0/window.z;
 // The source in texels of the window: its area a pixel is then the light's concentration.
 return CausticVertex(vec4f(across.x,-across.y,0.5,1.0),landing.zw*(${CAUSTIC_MAP_SIDE}.0/window.z),slice);
}
@fragment fn fsCaustic(in:CausticVertex)->@location(0) vec4f{
 let across=dpdx(in.source);
 let down=dpdy(in.source);
 // Held under the half float's range: a triangle seen edge on has no width.
 let light=min(abs(across.x*down.y-across.y*down.x),256.0);
 return light*vec4f(vec4u(in.slice)==vec4u(0u,1u,2u,3u));
}`,
)

/** A level of the map from the finer one: the mean of four texels, so every level keeps the light. */
const CAUSTIC_LEVEL_WGSL = wgslBlock(
  'CAUSTIC_LEVEL_WGSL',
  [],
  `@group(0) @binding(${M.finer}) var causticFiner:texture_2d_array<f32>;
@group(0) @binding(${M.coarser}) var causticCoarser:texture_storage_2d_array<rgba16float,write>;
@compute @workgroup_size(8,8,1) fn csCausticLevel(@builtin(global_invocation_id) id:vec3u){
 let base=id.xy*2u;
 let sum=textureLoad(causticFiner,base,id.z,0)+textureLoad(causticFiner,base+vec2u(1u,0u),id.z,0)
  +textureLoad(causticFiner,base+vec2u(0u,1u),id.z,0)+textureLoad(causticFiner,base+vec2u(1u,1u),id.z,0);
 textureStore(causticCoarser,id.xy,id.z,sum*0.25);
}`,
)

/** The map's read at a point given from the eye. */
const CAUSTIC_READ_WGSL = wgslBlock(
  'CAUSTIC_READ_WGSL',
  [CAUSTIC_MAP_WGSL],
  `struct CausticView{toScene:mat4x4f,foot:vec4f,eye:vec2f,pixel:vec2f,level:f32,fade:f32,size:vec2f,rect:vec4u,layer:u32,pad0:u32,pad1:u32,pad2:u32,}
@group(0) @binding(${L.view}) var<uniform> causticView:CausticView;
@group(0) @binding(${L.caustics}) var causticTexture:texture_2d_array<f32>;
@group(0) @binding(${L.linear}) var causticLinear:sampler;
/** The weights of the four slices at depth; what they leave of 1 is the surface's own, where the light is even. */
fn causticWeights(depth:f32)->vec4f{
 let s=causticMap.slices;
 let t=saturate((vec4f(depth)-vec4f(0.0,s.xyz))/(s-vec4f(0.0,s.xyz)));
 return t-vec4f(t.yzw,0.0);
}
/** The share of window layer at at of the rest plane. */
fn causticWindow(layer:u32,at:vec2f,weights:vec4f,footprint:f32)->f32{
 let window=causticMap.windows[layer];
 let level=log2(max(footprint*${CAUSTIC_MAP_SIDE}.0/window.z,1.0));
 let held=textureSampleLevel(causticTexture,causticLinear,(at-window.xy)/window.z+vec2f(0.5),layer,level);
 return 1.0+dot(weights,held-vec4f(1.0));
}
/** How far inside window layer the point is: 1 within, 0 at its edge. */
fn causticInside(layer:u32,at:vec2f)->f32{
 let window=causticMap.windows[layer];
 let out=abs(at-window.xy)*2.0/window.z;
 return saturate((1.0-max(out.x,out.y))*8.0);
}
/** The share of the sun's light the point P, from the eye, receives through the waves: 1 out of the water. The pattern
 *  fades with the depth; the pixel's footprint and the sun's disk (0.0093 metre a metre of water) pick the level. */
fn causticShare(P:vec3f)->f32{
 let depth=causticView.level-P.y;
 let faded=depth*causticView.fade;
 if(depth<=0.0||faded>=1.0||any(P.xz<causticView.foot.xy)||any(P.xz>causticView.foot.zw)){return 1.0;}
 let at=P.xz+causticView.eye-causticMap.shear*depth;
 let far=causticInside(1u,at);
 if(far<=0.0){return 1.0;}
 let away=length(P);
 // The geometric mean of a pixel's two sides on a level floor: grazing, it is long but thin.
 let pixel=away*causticView.pixel.x*sqrt(away/max(abs(P.y),away*0.02))+causticView.pixel.y;
 let footprint=max(pixel,depth*0.0093);
 let weights=causticWeights(depth);
 let near=causticInside(0u,at);
 var share=1.0;
 if(near<1.0){share=mix(1.0,causticWindow(1u,at,weights,footprint),far);}
 if(near>0.0){share=mix(share,causticWindow(0u,at,weights,footprint),near);}
 return max(mix(1.0,share,1.0-faded*faded),0.0);
}`,
)

/** The lay: each opaque pixel under the water has its sun's shadow multiplied by the waves' share. */
const CAUSTIC_LAY_WGSL = wgslBlock(
  'CAUSTIC_LAY_WGSL',
  [CAUSTIC_READ_WGSL],
  `@group(0) @binding(${L.depth}) var causticDepth:texture_depth_2d;
@group(0) @binding(${L.sunMask}) var sunMask:texture_storage_2d_array<r32float,read_write>;
@compute @workgroup_size(8,8,1) fn csCausticLay(@builtin(global_invocation_id) id:vec3u){
 let pixel=causticView.rect.xy+id.xy;
 if(any(pixel>=causticView.rect.zw)){return;}
 let z=textureLoad(causticDepth,pixel,0);
 // Reversed depth: 0 is the background.
 if(z<=0.0){return;}
 let across=(vec2f(pixel)+vec2f(0.5))/causticView.size*2.0-vec2f(1.0);
 let point=causticView.toScene*vec4f(across.x,-across.y,z,1.0);
 let share=causticShare(point.xyz/point.w);
 if(share==1.0){return;}
 let shadow=textureLoad(sunMask,pixel,causticView.layer).x;
 if(shadow<=0.0){return;}
 textureStore(sunMask,pixel,causticView.layer,vec4f(shadow*share,0.0,0.0,0.0));
}`,
)

export const causticDrawShader = () => wgslModule(CAUSTIC_DRAW_WGSL)
export const causticLevelShader = () => wgslModule(CAUSTIC_LEVEL_WGSL)
export const causticLayShader = () => wgslModule(CAUSTIC_LAY_WGSL)
