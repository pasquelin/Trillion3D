import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { ADAPTIVE_VOLUME_SHADOW_WGSL } from './adaptiveVolumeShadowWgsl.ts'

/**
 * THE READ OF A COMPRESSED TEXEL of the adaptive volumetric shadow map: the transmittance at a distance, from the texel's indirection entry. The
 * distance is found by a binary search over the texel's samples (the second level of the atlas, offset by one from the first), and the
 * transmittance is the exponential fitted to the two samples round it; before the first sample it is one, past the last the last's. The program
 * declares adaptiveVolumeShadowAtlasWord(index) -> u32, a word of the atlas.
 */
export const ADAPTIVE_VOLUME_SHADOW_READ_WGSL = wgslBlock(
  'ADAPTIVE_VOLUME_SHADOW_READ_WGSL',
  [ADAPTIVE_VOLUME_SHADOW_WGSL],
  `
fn adaptiveVolumeShadowSafeRcp(v:f32)->f32{return select(0.0,1.0/v,v>0.0);}
/** The transmittance at z between two samples. A sample that lets nothing through leaves the fit its smallest ratio, not an infinite rate. */
fn adaptiveVolumeShadowInterpolate(a:AdaptiveVolumeShadowSample,b:AdaptiveVolumeShadowSample,z:f32)->f32{
 let delta=max(b.x-a.x,0.0);
 let ratio=max(b.tau*adaptiveVolumeShadowSafeRcp(a.tau),1.0e-30);
 let rate=-log(ratio)*adaptiveVolumeShadowSafeRcp(delta);
 let x=clamp(z-a.x,0.0,delta);
 return saturate(a.tau*exp(-x*rate));
}
fn adaptiveVolumeShadowSampleTexel(packed:vec4u,z:f32)->f32{
 let ind=adaptiveVolumeShadowUnpackIndirection(packed);
 if(z<ind.beginX){return 1.0;}
 var before=AdaptiveVolumeShadowSample(0.0,1.0);
 var after=AdaptiveVolumeShadowSample(0.0,1.0);
 let top=adaptiveVolumeShadowTopLevelCount(ind.sampleCount);
 if(top>0){
  let bottom=ind.pixelOffset+u32(adaptiveVolumeShadowAlign4(top));
  if(z>=ind.endX){return adaptiveVolumeShadowUnpackSample(adaptiveVolumeShadowAtlasWord(bottom+u32(ind.sampleCount-1)),ind).tau;}
  before=adaptiveVolumeShadowUnpackSample(adaptiveVolumeShadowAtlasWord(ind.pixelOffset),ind);
  var low=-1;
  var high=ind.sampleCount-1;
  while(high-low>1){
   let middle=(low+high+1)/2;
   let current=adaptiveVolumeShadowUnpackSample(adaptiveVolumeShadowAtlasWord(bottom+u32(middle)),ind);
   if(z<current.x){high=middle;after=current;}else{low=middle;before=current;}
  }
 }
 return adaptiveVolumeShadowInterpolate(before,after,z);
}
`,
)
