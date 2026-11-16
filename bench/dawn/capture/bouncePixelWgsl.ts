// The two programs of a road pixel's bounce light (`bouncePixel.ts`, #1598): the entry the integration's own program takes one more
// of (`bouncePick`), and the history's read of the view's textures (`bounceHistory`), each leaving its words where `BOUNCE_AT` says.
import { BOUNCE_AT as A, BOUNCE_SIDE } from './bouncePixelReport.ts'

/** The entry `bouncePick`, appended to the integration's program: its group 2 holds the cell asked and the words. Each probe's light
 *  toward the normal is its irradiance there alone (`spPickedIrradiance` of the one probe). */
export const PICK_WGSL = `struct BounceAsk{cell:vec4u}
@group(2) @binding(0) var<uniform> bounceAsk:BounceAsk;
@group(2) @binding(1) var<storage,read_write> bounceOut:array<u32>;
fn bounceF(i:u32,v:f32){bounceOut[i]=bitcast<u32>(v);}
fn bounceLight(place:vec2u,N:vec3f)->f32{
 let one=SpPicked(array<vec2u,4>(place,place,place,place),vec4f(1.0,0.0,0.0,0.0),true,false);
 return dot(spPickedIrradiance(one,N,1.0),vec3f(0.2126,0.7152,0.0722));
}
@compute @workgroup_size(1) fn bouncePick(){
 let pixel=spIntegratePixel(bounceAsk.cell.xy);
 let s=spSurfaceAt(pixel);
 bounceOut[${A.pixel}]=pixel.x|(pixel.y<<16u);
 bounceOut[${A.kind}]=select(0u,1u,s.lit)|select(0u,2u,s.foliage);
 let depth=spDepthOf(s.P);
 bounceF(${A.depth}u,depth);
 var seen=vec3f(0.0);
 if(!s.foliage){seen=spEyeNormal(pixel,s.P,s.z,s.N);}
 let found=spInterpolation(pixel,s.P,s.N,depth,s.foliage,seen);
 bounceF(${A.plane}u,dot(found.w,vec4f(1.0)));bounceF(${A.gentler}u,dot(found.fallback,vec4f(1.0)));
 let picked=spPickProbes(pixel,s,depth);
 var places=picked.atlas;
 for(var corner=0u;corner<4u;corner++){
  let on=picked.weights[corner]>0.0;
  bounceOut[${A.places}u+corner]=places[corner].x|(places[corner].y<<16u);
  bounceF(${A.weights}u+corner,picked.weights[corner]);
  bounceF(${A.moving}u+corner,select(-1.0,probeMoving[spIndexOf(places[corner])],on));
  bounceF(${A.light}u+corner,select(-1.0,bounceLight(places[corner],s.N),on));
 }
 bounceOut[${A.bits}]=select(0u,1u,picked.valid)|select(0u,2u,picked.estimated);
 bounceF(${A.inverse}u,sp.motion.y);bounceF(${A.most}u,sp.motion.z);
 bounceOut[${A.longest}]=sp.counts.x;bounceOut[${A.uniform}]=sp.counts.y;bounceOut[${A.gridX}]=sp.grid.x;
 bounceOut[${A.tile}]=sp.size.z;
}`

/** The entry `bounceHistory`, a program of its own: at the render pixel, the frames words this image and the last, the fresh texel of
 *  the cell, the light kept; over the texels of the four probes the pick left (read from its words), their direction words as the
 *  probes' history radiance holds them in its alpha, a side of `BOUNCE_SIDE` at most. And the occlusion (`bent` where the level keeps
 *  its bent normal, a word, else a float): this image's search at the pixel's texel of it (the two textures' sizes give the reduction),
 *  and the history's occlusion word the lighting reads and the other turn's (the temporal pass's own, where the young history's filter
 *  set the pixel's words aside). */
export const historyWgsl = (bent: boolean) => `struct BounceAt{pixel:vec4u,cell:vec4u}
@group(0) @binding(0) var<uniform> bounceAt:BounceAt;
@group(0) @binding(1) var<storage,read_write> bounceOut:array<u32>;
@group(0) @binding(2) var shadingNow:texture_2d<u32>;
@group(0) @binding(3) var shadingLast:texture_2d<u32>;
@group(0) @binding(4) var integrated:texture_2d<u32>;
@group(0) @binding(5) var historyNow:texture_2d<u32>;
@group(0) @binding(6) var probeHistory:texture_2d<f32>;
@group(0) @binding(7) var occlusionNow:texture_2d<${bent ? 'u32' : 'f32'}>;
@group(0) @binding(8) var historyLast:texture_2d<u32>;
@compute @workgroup_size(1) fn bounceHistory(){
 let p=vec2i(bounceAt.pixel.xy);
 bounceOut[${A.shadingNow}]=textureLoad(shadingNow,p,0).y;
 bounceOut[${A.shadingLast}]=textureLoad(shadingLast,p,0).y;
 let fresh=textureLoad(integrated,vec2i(bounceAt.cell.xy),0);
 for(var k=0u;k<4u;k++){bounceOut[${A.fresh}u+k]=fresh[k];}
 bounceOut[${A.kept}]=textureLoad(historyNow,p,0).x;
 let reduced=textureDimensions(occlusionNow);
 let searched=textureLoad(occlusionNow,vec2i(min(vec2u(p)*reduced/textureDimensions(historyNow),reduced-vec2u(1u))),0);
 bounceOut[${A.occlusion}]=${bent ? 'searched.r' : 'bitcast<u32>(searched.r)'};
 bounceOut[${A.occlusionNow}]=textureLoad(historyNow,p,0).w;
 bounceOut[${A.occlusionOwn}]=textureLoad(historyLast,p,0).w;
 bounceOut[${A.bent}]=${bent ? '1u' : '0u'};
 let side=min(bounceAt.pixel.z,${BOUNCE_SIDE}u);
 bounceOut[${A.side}]=side;
 for(var corner=0u;corner<4u;corner++){
  let word=bounceOut[${A.places}u+corner];
  let place=vec2u(word&0xffffu,word>>16u);
  for(var t=0u;t<side*side;t++){
   let alpha=textureLoad(probeHistory,vec2i(place*bounceAt.pixel.z+vec2u(t%side,t/side)),0).a;
   bounceOut[${A.directions}u+corner*${BOUNCE_SIDE * BOUNCE_SIDE}u+t]=bitcast<u32>(alpha);
  }
 }
}`
