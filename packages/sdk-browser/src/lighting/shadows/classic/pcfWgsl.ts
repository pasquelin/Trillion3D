import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'

/**
 * THE FILTER OF A CLASSIC SHADOW IN THE SHADERS (`pcf.fixture.ts` is its twin, and says what each function is): the visibility of a texel in the map's reversed depth,
 * from the difference of its stored depth and the receiver's taken before the transition scale (a cascade's is about a million, at which a product of each depth
 * would round to a quarter), the 5 by 5 window's filter over the 36
 * visibilities a kernel fetched (row by row), the blur's correction, a cascade's weight, the transition scale of a receiver, a sun's fade-out to the light unshadowed
 * from the depth `fadeout.x` over `1 / fadeout.y` (`shadowFadeoutOf`, none at 0); the sharpening a light asks
 * of its filtered visibility (`SceneLight.shadowSharpen`): its distance from one half stretched by `1 + 7 · sharpen`, the penumbra eight times narrower at 1,
 * the visibility left as it is at 0; and the two in the reference's order (`classicShaped`): sharpened, then squared by the blur's correction
 * (`ShadowProjectionPixelShader.usf`: the sharpen, then `ApplyPCFOverBlurCorrection`), before a cascade's blend and the fade-out.
 */
export const CLASSIC_PCF_WGSL = wgslBlock(
  'CLASSIC_PCF_WGSL',
  [],
  `
fn classicTransitionVisibility(stored:f32,receiver:f32,scale:f32)->f32{
 return saturate(1.0-(stored-receiver)*scale);
}
fn classicPcfWeights(fraction:f32)->array<f32,6>{
 return array<f32,6>(1.0-fraction,1.0,1.0,1.0,1.0,fraction);
}
fn classicPcf5x5(fraction:vec2f,values:array<f32,36>)->f32{
 let wx=classicPcfWeights(fraction.x);
 let wy=classicPcfWeights(fraction.y);
 var sum=0.0;
 for(var y=0u;y<6u;y++){
  for(var x=0u;x<6u;x++){sum+=values[y*6u+x]*wx[x]*wy[y];}
 }
 return sum*0.04;
}
fn classicOverBlurCorrection(visibility:f32)->f32{return visibility*visibility;}
fn classicCascadeBlend(depth:f32,fadePlane:f32,fadeLength:f32)->f32{
 if(fadeLength<=0.0){return 1.0;}
 return 1.0-saturate((depth-fadePlane)/fadeLength);
}
fn classicReceiverTransitionScale(scale:f32,receiverBias:f32,cosine:f32)->f32{
 return scale*(1.0-receiverBias+receiverBias*saturate(cosine));
}
fn classicFadedOut(visibility:f32,depth:f32,fadeout:vec2f)->f32{
 return mix(visibility,1.0,saturate((depth-fadeout.x)*fadeout.y));
}
fn classicSharpened(visibility:f32,sharpen:f32)->f32{
 if(sharpen<=0.0){return visibility;}
 return saturate((visibility-0.5)*(1.0+7.0*sharpen)+0.5);
}
fn classicShaped(filtered:f32,sharpen:f32)->f32{return classicOverBlurCorrection(classicSharpened(filtered,sharpen));}
`,
)
