import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { HALF_MAX } from '../../../../math/src/wgsl/constants.ts'

/** The texels a side of a block, and the workgroup's side in blocks. */
export const BC6H_GROUP = 8

/** The entry point of the encoder. */
export const BC6H_ENCODE_ENTRY = 'encodeBc6hBlocks'

/**
 * THE BC6H BLOCKS OF A LEVEL, encoded on the GPU as Unreal adapts a texture of another format into a
 * BC6H pool (`VirtualTextureAdapter.usf`, `CompressBC6HBlock` of `BCCompressionCommon.ush`): mode 11
 * alone — one region, ten-bit endpoints, four-bit indices —, the endpoints the block's least and most
 * light, quantised from their half-float bits, each texel's index its place along the line between
 * them, measured in half-float bits too, the first texel's index held under eight by a swap of the
 * endpoints (its top bit is implied). One invocation a block of the level bound (`level`, read
 * texel by texel, a block past its edge reading its last texels again), written at its place in
 * `blocks`: its rows of blocks a multiple of 256 bytes apart, as a copy from a buffer into a texture
 * reads them. Light is held in what an unsigned half float keeps, 0 to its largest. A block of one
 * colour has no line: every index 0. The CPU twin of the same rule is the tests'
 * (`bc6hBlock.fixture.ts`).
 */
export const BC6H_ENCODE_CODE = wgslProgram(
  `@group(0) @binding(0) var level:texture_2d<f32>;
@group(0) @binding(1) var<storage,read_write> blocks:array<vec4u>;
fn halfBits(x:f32)->f32{return f32(pack2x16float(vec2f(clamp(x,0.0,HALF_MAX),0.0))&0xffffu);}
fn quantised(x:vec3f)->vec3u{return vec3u(vec3f(halfBits(x.x),halfBits(x.y),halfBits(x.z))*1024.0/31744.0);}
fn indexOf(c:vec3f,axis:vec3f,p0:f32,p1:f32)->u32{
 if(p1==p0){return 0u;}
 let along=clamp((halfBits(dot(c,axis))-p0)/(p1-p0),0.0,1.0);
 return u32(clamp(along*14.93333+0.03333+0.5,0.0,15.0));
}
@compute @workgroup_size(${BC6H_GROUP},${BC6H_GROUP}) fn ${BC6H_ENCODE_ENTRY}(@builtin(global_invocation_id) id:vec3u){
 let size=textureDimensions(level);
 let across=(size.x+3u)>>2u;
 if(id.x>=across||id.y>=(size.y+3u)>>2u){return;}
 var texels:array<vec3f,16>;
 var least=vec3f(HALF_MAX);
 var most=vec3f(0.0);
 for(var t=0u;t<16u;t++){
  let at=min(id.xy*4u+vec2u(t&3u,t>>2u),size-1u);
  let c=clamp(textureLoad(level,at,0).rgb,vec3f(0.0),vec3f(HALF_MAX));
  texels[t]=c;
  least=min(least,c);
  most=max(most,c);
 }
 let span=most-least;
 let sum=span.x+span.y+span.z;
 let axis=select(vec3f(0.0),span/sum,sum>0.0);
 var e0=quantised(least);
 var e1=quantised(most);
 var p0=halfBits(dot(least,axis));
 var p1=halfBits(dot(most,axis));
 if(indexOf(texels[0],axis,p0,p1)>7u){
  let e=e0;e0=e1;e1=e;
  let p=p0;p0=p1;p1=p;
 }
 var block=vec4u(3u|(e0.x<<5u)|(e0.y<<15u)|(e0.z<<25u),(e0.z>>7u)|(e1.x<<3u)|(e1.y<<13u)|(e1.z<<23u),(e1.z>>9u)|(indexOf(texels[0],axis,p0,p1)<<1u),0u);
 for(var t=1u;t<8u;t++){block.z|=indexOf(texels[t],axis,p0,p1)<<(t*4u);}
 for(var t=8u;t<16u;t++){block.w|=indexOf(texels[t],axis,p0,p1)<<((t-8u)*4u);}
 blocks[id.y*((across+15u)&0xfffffff0u)+id.x]=block;
}`,
  [HALF_MAX],
)
