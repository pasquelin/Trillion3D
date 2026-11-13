import { wgslFn } from '../../../../math/src/wgsl/decl.ts'
import { pow2FromExponent } from '../../../../math/src/wgsl/integer.ts'

/**
 * THE UNSIGNED SMALL FLOATS of the 11-11-10 word, which a pass keeps its light in where core WebGPU has no storage
 * format of that name (`r32uint` holds it, and reads and writes it alone):
 * - `packSmallFloat`, `unpackSmallFloat`: a number as the field of `mantissa` bits after five of exponent,
 *   rounded to nearest, held to the format's range (0 to 65024 at six bits, 64512 at five) — below 2⁻¹⁴ the
 *   field is a denormal —, and back;
 * - `packSmallFloatDown`: the same field rounded toward zero (none below zero, NaN as zero, the largest
 *   finite past it), the rounding a stochastic rounding before it is made for;
 * - `packLight`, `unpackLight`: a colour's three channels in the word, the first two of six bits of mantissa, the
 *   third of five, the first in the low bits; a channel under zero is zero;
 * - `ditherLight`: a colour moved by up to half a unit in the last place of the word's mantissas, either way, by a
 *   number `e` of [0, 1) (the unit being the power of two under each channel over two to the mantissa's bits), so that
 *   rounding the result rounds the colour up or down with the odds that make it right on average: what a light
 *   kept over many images, each blended into the last, needs not to drift.
 *
 * THE SHARED-EXPONENT WORD (`packSharedLight`, `unpackSharedLight`): a colour's three channels as nine bits of mantissa each over
 * one exponent of five bits, the largest channel's (the 9-9-9-5 layout of a shared-exponent texel: red in the low bits, the
 * exponent in the top five, a channel worth its mantissa times 2^(exponent − 24)), from 0 to 65408. The largest channel keeps nine
 * bits where the 11-11-10 word keeps six: a light blended into itself over a hundred images and rounded at each, as a history is,
 * stays within a few tenths of a percent of its mean, where the 11-11-10 word's rounding alone moves it by a percent an image.
 * `e` of [0, 1) rounds each channel down or up with the odds that make it right on average (a half rounds to the nearest); the
 * exponent is the largest channel's after that rounding. A channel under zero, or not finite, is the caller's to clear.
 */
const packSmallFloat = wgslFn(
  'packSmallFloat',
  [],
  `fn packSmallFloat(x:f32,mantissa:u32)->u32{
 let top=(30u<<mantissa)|((1u<<mantissa)-1u);
 let v=clamp(x,0.0,131008.0);
 if(v<6.103515625e-5){return min(u32(round(v*f32(1u<<(14u+mantissa)))),top);}
 let shift=23u-mantissa;
 let bits=bitcast<u32>(v);
 return min((((bits>>23u)-112u)<<mantissa)+(((bits&0x7fffffu)+(1u<<(shift-1u)))>>shift),top);
}`,
)

export const packSmallFloatDown = wgslFn(
  'packSmallFloatDown',
  [pow2FromExponent],
  `fn packSmallFloatDown(f:f32,mantissa:u32)->u32{
 if(!(f>0.0)){return 0u;}
 let bits=bitcast<u32>(f);let e=bits>>23u;
 let mask=(1u<<mantissa)-1u;
 if(e<113u){return u32(f*pow2FromExponent(14+i32(mantissa)));}
 if(e>142u){return (30u<<mantissa)|mask;}
 return ((e-112u)<<mantissa)|((bits>>(23u-mantissa))&mask);
}`,
)

export const unpackSmallFloat = wgslFn(
  'unpackSmallFloat',
  [],
  `fn unpackSmallFloat(field:u32,mantissa:u32)->f32{
 let exponent=field>>mantissa;
 let fraction=field&((1u<<mantissa)-1u);
 if(exponent==0u){return f32(fraction)/f32(1u<<(14u+mantissa));}
 return bitcast<f32>(((exponent+112u)<<23u)|(fraction<<(23u-mantissa)));
}`,
)

export const packLight = wgslFn(
  'packLight',
  [packSmallFloat],
  'fn packLight(c:vec3f)->u32{return packSmallFloat(c.x,6u)|(packSmallFloat(c.y,6u)<<11u)|(packSmallFloat(c.z,5u)<<22u);}',
)

export const unpackLight = wgslFn(
  'unpackLight',
  [unpackSmallFloat],
  'fn unpackLight(w:u32)->vec3f{return vec3f(unpackSmallFloat(w&0x7ffu,6u),unpackSmallFloat((w>>11u)&0x7ffu,6u),unpackSmallFloat(w>>22u,5u));}',
)

export const ditherLight = wgslFn(
  'ditherLight',
  [],
  `fn ditherLight(c:vec3f,e:f32)->vec3f{
 let spread=c*vec3f(0.015625,0.015625,0.03125);
 let unit=vec3f(
  bitcast<f32>(bitcast<u32>(spread.x)&0xff800000u),
  bitcast<f32>(bitcast<u32>(spread.y)&0xff800000u),
  bitcast<f32>(bitcast<u32>(spread.z)&0xff800000u),
 );
 return c+unit*(e-0.5);
}`,
)

export const packSharedLight = wgslFn(
  'packSharedLight',
  [],
  `fn packSharedLight(c:vec3f,e:f32)->u32{
 let v=clamp(c,vec3f(0.0),vec3f(65408.0));
 let most=max(v.x,max(v.y,v.z));
 var power=clamp(i32((bitcast<u32>(most)>>23u)&0xffu)-127,-16,15)+1;
 var m=floor(v*exp2(f32(9-power))+vec3f(e));
 if(max(m.x,max(m.y,m.z))>=512.0&&power<16){
  power+=1;
  m=floor(v*exp2(f32(9-power))+vec3f(e));
 }
 let q=vec3u(min(m,vec3f(511.0)));
 return q.x|(q.y<<9u)|(q.z<<18u)|(u32(power+15)<<27u);
}`,
)

export const unpackSharedLight = wgslFn(
  'unpackSharedLight',
  [],
  'fn unpackSharedLight(w:u32)->vec3f{return vec3f(f32(w&511u),f32((w>>9u)&511u),f32((w>>18u)&511u))*exp2(f32(i32(w>>27u)-24));}',
)
