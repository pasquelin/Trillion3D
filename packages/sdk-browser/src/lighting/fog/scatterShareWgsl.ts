import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'

/**
 * WHAT THE FOG DRAWN INTO TEXTURES OF ITS OWN (`separateWgsl.ts`) SHARES WITH THE THIN WATER, which shows the sky under it:
 * `fogScatterAmount`, the share of the lit image a fog of transmittance `through` scatters, by the amount's scale and power (`scatter`,
 * `xy`), and what it leaves; and the sky's share of a water pixel, colour by colour, packed beside the water's reflectance (`skySharePack`) — nothing where
 * the water shows no sky. The alpha byte, 255 for water that shows none, holds the last share from 128 up. Where the reflectance is one
 * grey, its first byte holds it, the green and blue ones the red and green shares, and the roughness is written negative; a coloured
 * reflectance (a metal) keeps its three bytes and one share, the largest.
 */
export const FOG_SCATTER_AMOUNT_WGSL = wgslBlock(
  'FOG_SCATTER_AMOUNT_WGSL',
  [],
  `fn fogScatterAmount(through:f32,scatter:vec2f)->f32{
 let base=saturate(saturate(1.0-through)*scatter.x);
 return select(pow(base,scatter.y),1.0,scatter.y==0.0);
}
// What the fog of transmittance \`through\` leaves of the image once it took the share it scatters.
fn fogScatterLeft(through:f32,scatter:vec2f)->f32{return through*saturate(1.0-fogScatterAmount(through,scatter));}
// What the sky keeps before the fog up to the water (\`front\`) is laid, so that the fog without end (\`whole\`) is laid on it in the end.
fn fogSkyLeft(whole:f32,front:f32,scatter:vec2f)->f32{
 return max(fogScatterLeft(whole,scatter)/max(fogScatterLeft(front,scatter),1e-4),1e-3);
}`,
)

export const SKY_SHARE_WGSL = wgslBlock(
  'SKY_SHARE_WGSL',
  [],
  `fn skyShareGrey(f0:vec3f)->bool{return max(abs(f0.r-f0.g),abs(f0.r-f0.b))<0.002;}
fn skySharePack(f0:vec3f,share:vec3f)->vec4u{
 let last=select(max(share.r,max(share.g,share.b)),share.b,skyShareGrey(f0));
 let bytes=select(f0,vec3f(f0.r,share.rg),skyShareGrey(f0));
 return vec4u(vec3u(round(saturate(bytes)*255.0)),128u+u32(round(saturate(last)*126.0)));
}
fn skyShareRough(f0:vec3f,rough:f32)->f32{return select(rough,-max(rough,1e-4),skyShareGrey(f0));}
fn skyShareHeld(surface:vec4u)->bool{return surface.a>=128u&&surface.a<255u;}
fn skyShareOf(surface:vec4u,rough:f32)->vec3f{
 if(!skyShareHeld(surface)){return vec3f(0.0);}
 let last=f32(surface.a-128u)/126.0;
 return select(vec3f(last),vec3f(vec2f(surface.gb)/255.0,last),rough<0.0);
}
fn skyShareReflectance(surface:vec4u,rough:f32)->vec3f{
 return select(vec3f(surface.rgb),vec3f(f32(surface.r)),skyShareHeld(surface)&&rough<0.0)/255.0;
}`,
)
