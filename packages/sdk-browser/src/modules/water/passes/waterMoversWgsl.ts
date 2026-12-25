import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { VECTOR_CODEC_WGSL } from '../../../post/taa/velocityWgsl.ts'
import { WATER_BED_FORMAT, WATER_TILE_PIXELS } from '../waterLayout.ts'

/** Each texel's vector where its surface moves by itself, else 0. */
export const waterMoversWgsl = () =>
  wgslProgram(
    `
@group(0) @binding(0) var vectors:texture_2d<u32>;
@group(0) @binding(1) var ownOut:texture_storage_2d<${WATER_BED_FORMAT},write>;
@compute @workgroup_size(${WATER_TILE_PIXELS},${WATER_TILE_PIXELS})
fn csWaterMovers(@builtin(global_invocation_id) id:vec3u){
 if(any(id.xy>=textureDimensions(ownOut))){return;}
 let word=textureLoad(vectors,id.xy,0).r;
 textureStore(ownOut,id.xy,vec4u(select(0u,word,hasOwnMotion(word)),0u,0u,0u));
}`,
    [VECTOR_CODEC_WGSL],
  )
