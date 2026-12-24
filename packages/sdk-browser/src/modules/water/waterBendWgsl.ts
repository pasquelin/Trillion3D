import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'

/** The least value of the water flag that says water (`waterFlag`); past it, the steps of the index. */
const FLAG_WATER = 128
/** The steps the index is told in, from 1 to 2: the values of the byte past the first two. */
const INDEX_STEPS = 126

/**
 * HOW THE WATER BENDS WHAT IT SHOWS, on no uniform: the refraction law, and what the shading leaves of it in the water flag, the
 * last byte of the surface it writes (`waterSpecularBytes`), for the bed's motion (`waterBedMotionWgsl.ts`).
 *
 * - `waterRefract` is the refracted direction of the eye vector `V` through a surface of normal `N`
 *   and relative index `eta`, `w` 1; the reflected one and `w` 0 under a total internal reflection.
 * - `waterFlag` is the flag of a texel of water as a share of 255: at least half (`isWaterPixel`, `fsWaterComposite`), and past it the
 *   index `ior` the bed is seen through where the bed is most of what the texel shows, 0 where it is not. `waterBendOf` reads that index
 *   back from the byte, 0 where there is none, no water included; an index past 2 is told as 2.
 */
export const WATER_BEND_WGSL = wgslBlock(
  'WATER_BEND_WGSL',
  [],
  `fn waterRefract(V:vec3f,N:vec3f,eta:f32)->vec4f{
 let cosI=dot(V,N);
 let cosT2=1.0-eta*eta*(1.0-cosI*cosI);
 if(cosT2<0.0){return vec4f(reflect(-V,N),0.0);}
 let cosT=-select(-1.0,1.0,cosI>=0.0)*sqrt(cosT2);
 return vec4f((eta*cosI+cosT)*N-eta*V,1.0);
}
fn waterFlag(ior:f32)->f32{
 return (${FLAG_WATER}.0+select(0.0,1.0+round(saturate(ior-1.0)*${INDEX_STEPS}.0),ior>0.0))/255.0;
}
fn waterBendOf(flag:u32)->f32{return select(0.0,1.0+f32(max(flag,${FLAG_WATER + 1}u)-${FLAG_WATER + 1}u)/${INDEX_STEPS}.0,flag>${FLAG_WATER}u);}
`,
)
