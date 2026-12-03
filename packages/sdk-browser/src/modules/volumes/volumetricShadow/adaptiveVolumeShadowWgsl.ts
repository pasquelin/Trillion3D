import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'

/**
 * THE ADAPTIVE VOLUMETRIC SHADOW MAP'S WORDS. A texel of the map is a list of samples along its ray, a sample being a distance `x` and the
 * luminance of the transmittance there (`tau`); the list is read two ways.
 *
 * - While it is built, a linked list in a fixed run of `maxSampleCount` entries a texel: an entry is two words, the distance as a float in
 *   the first and, in the second, the transmittance as a half float in the high half and the indices of the entry before and after (eight
 *   bits each, 0xFF for none) in the low.
 * - Once compressed, an indirection entry a texel (four words: the offset of its samples with their count, and the first and last
 *   distance) and, in an atlas, its samples, two levels: every fourth sample first, then the samples themselves offset by one, each a word of
 *   a distance in 16 bits over the texel's range and the transmittance as a half float.
 */
export const ADAPTIVE_VOLUME_SHADOW_WGSL = wgslBlock(
  'ADAPTIVE_VOLUME_SHADOW_WGSL',
  [],
  `const ADAPTIVE_VOLUME_SHADOW_NULL=0xFFu;
const ADAPTIVE_VOLUME_SHADOW_NO_OFFSET=0x3FFFFFFu;
const ADAPTIVE_VOLUME_SHADOW_MAX_HALF=65504.0;
struct AdaptiveVolumeShadowSample{x:f32,tau:f32,}
struct AdaptiveVolumeShadowIndirection{pixelOffset:u32,sampleCount:i32,beginX:f32,endX:f32,}

fn adaptiveVolumeShadowSample(x:f32,tau:f32)->AdaptiveVolumeShadowSample{return AdaptiveVolumeShadowSample(x,tau);}
fn adaptiveVolumeShadowLinearIndex(face:u32,pixel:vec2u,res:vec2i)->u32{return face*u32(res.x*res.y)+pixel.y*u32(res.x)+pixel.x;}
fn adaptiveVolumeShadowAlign4(v:i32)->i32{return (v+3)&~3;}
fn adaptiveVolumeShadowTopLevelCount(count:i32)->i32{return adaptiveVolumeShadowAlign4(count)>>2u;}

/** A distance as a 16-bit fixed point over the texel's range; a range of none gives zero. */
fn adaptiveVolumeShadowPackX(x:f32,ind:AdaptiveVolumeShadowIndirection)->u32{
 let extent=ind.endX-ind.beginX;
 if(extent==0.0){return 0u;}
 return u32(clamp((x-ind.beginX)/extent,0.0,1.0)*ADAPTIVE_VOLUME_SHADOW_MAX_HALF);
}
fn adaptiveVolumeShadowUnpackX(quantized:u32,ind:AdaptiveVolumeShadowIndirection)->f32{
 return clamp(f32(quantized)/ADAPTIVE_VOLUME_SHADOW_MAX_HALF,0.0,1.0)*(ind.endX-ind.beginX)+ind.beginX;
}
fn adaptiveVolumeShadowPackSample(s:AdaptiveVolumeShadowSample,ind:AdaptiveVolumeShadowIndirection)->u32{
 return adaptiveVolumeShadowPackX(s.x,ind)|(pack2x16float(vec2f(0.0,s.tau))&0xFFFF0000u);
}
fn adaptiveVolumeShadowUnpackSample(packed:u32,ind:AdaptiveVolumeShadowIndirection)->AdaptiveVolumeShadowSample{
 return AdaptiveVolumeShadowSample(adaptiveVolumeShadowUnpackX(packed&0xFFFFu,ind),unpack2x16float(packed).y);
}

fn adaptiveVolumeShadowListSample(entry:vec2u)->AdaptiveVolumeShadowSample{
 return AdaptiveVolumeShadowSample(bitcast<f32>(entry.x),unpack2x16float(entry.y).y);
}
fn adaptiveVolumeShadowListSetSample(entry:vec2u,s:AdaptiveVolumeShadowSample)->vec2u{
 return vec2u(bitcast<u32>(s.x),(entry.y&0xFFFFu)|(pack2x16float(vec2f(0.0,s.tau))&0xFFFF0000u));
}
fn adaptiveVolumeShadowListPrev(entry:vec2u)->u32{return (entry.y>>8u)&ADAPTIVE_VOLUME_SHADOW_NULL;}
fn adaptiveVolumeShadowListNext(entry:vec2u)->u32{return entry.y&ADAPTIVE_VOLUME_SHADOW_NULL;}
fn adaptiveVolumeShadowListSetPrev(entry:vec2u,link:u32)->vec2u{
 return vec2u(entry.x,(entry.y&0xFFFF00FFu)|((link&ADAPTIVE_VOLUME_SHADOW_NULL)<<8u));
}
fn adaptiveVolumeShadowListSetNext(entry:vec2u,link:u32)->vec2u{
 return vec2u(entry.x,(entry.y&0xFFFFFF00u)|(link&ADAPTIVE_VOLUME_SHADOW_NULL));
}

fn adaptiveVolumeShadowPackIndirection(ind:AdaptiveVolumeShadowIndirection)->vec4u{
 return vec4u(((ind.pixelOffset&ADAPTIVE_VOLUME_SHADOW_NO_OFFSET)<<6u)|(u32(ind.sampleCount)&0x3Fu),bitcast<u32>(ind.beginX),bitcast<u32>(ind.endX),0u);
}
fn adaptiveVolumeShadowUnpackIndirection(packed:vec4u)->AdaptiveVolumeShadowIndirection{
 return AdaptiveVolumeShadowIndirection((packed.x>>6u)&ADAPTIVE_VOLUME_SHADOW_NO_OFFSET,i32(packed.x&0x3Fu),bitcast<f32>(packed.y),bitcast<f32>(packed.z));
}`,
)
