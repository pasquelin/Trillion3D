import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'

/** The Morton code of a voxel's three coordinates, ten bits each, and back (`mortonEncode3`,
 *  `mortonDecode3`): the order the strands' voxel mips and the volumes' voxel grid walk. */
export const MORTON = wgslBlock(
  'HAIR_VOXEL_MORTON_WGSL',
  [],
  `fn mortonCode3(x:u32)->u32{
 var v=x&0x3ffu;
 v=(v|(v<<16u))&0x030000ffu;
 v=(v|(v<<8u))&0x0300f00fu;
 v=(v|(v<<4u))&0x030c30c3u;
 v=(v|(v<<2u))&0x09249249u;
 return v;
}
fn reverseMortonCode3(x:u32)->u32{
 var v=x&0x09249249u;
 v=(v|(v>>2u))&0x030c30c3u;
 v=(v|(v>>4u))&0x0300f00fu;
 v=(v|(v>>8u))&0x030000ffu;
 v=(v|(v>>16u))&0x000003ffu;
 return v;
}
fn mortonEncode3(v:vec3u)->u32{return mortonCode3(v.x)|(mortonCode3(v.y)<<1u)|(mortonCode3(v.z)<<2u);}
fn mortonDecode3(m:u32)->vec3u{return vec3u(reverseMortonCode3(m),reverseMortonCode3(m>>1u),reverseMortonCode3(m>>2u));}`,
)
