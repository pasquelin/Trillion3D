import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { TAU } from '../../../../math/src/constants.ts'
import { luminance } from '../../../../math/src/wgsl/color.ts'
import { PI } from '../../../../math/src/wgsl/constants.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { TRANSLUCENCY_FRAME, TRANSLUCENCY_KINDS } from './layout.ts'

/**
 * THE TWO-BAND HARMONICS THE VOLUME HOLDS ITS LIGHT IN, written once for the injection, the filter, the surface atlas's radiosity and the
 * surfaces that read it. A light of colour `C` from the unit direction `L` projects to `C · basis(L)` (`lvBasis`): the constant `LV_BASIS_Y0` and
 * the three linear terms `(-LV_BASIS_Y1·y, LV_BASIS_Y1·z, -LV_BASIS_Y1·x)` of the direction. A surface of normal `N` reads the sum of the coefficients times the
 * same basis of `N`, each band scaled by what the cosine lobe keeps of it (`LV_LOBE_L0`, π, the constant band; `LV_LOBE_L1`, 2π/3, the linear one): the
 * irradiance `lvIrradiance` of an ambient light (the constant band, a colour) and a directional light (the three linear bands, kept as the
 * colours' luminance alone, their colour taken from the constant band, `lvNormalisedAmbient`), never negative; `single` reads the constant
 * band alone, whatever the normal. The light is in the units the volume was written in: a reader divides by the pre-exposure that was
 * multiplied in, where one was.
 */
export const TRANSLUCENT_LIGHT_VOLUME_SH_WGSL = wgslBlock(
  'TRANSLUCENT_LIGHT_VOLUME_SH_WGSL',
  [PI, luminance],
  `const LV_BASIS_Y0:f32=${wgslF32(0.282095)};
const LV_BASIS_Y1:f32=${wgslF32(0.488603)};
const LV_LOBE_L0:f32=PI;
const LV_LOBE_L1:f32=${wgslF32(TAU / 3)};
/** The first two bands' basis at the unit direction d: the constant term, then the three linear ones. */
fn lvBasis(d:vec3f)->vec4f{return vec4f(LV_BASIS_Y0,-LV_BASIS_Y1*d.y,LV_BASIS_Y1*d.z,-LV_BASIS_Y1*d.x);}
/** The colour of the constant band with its luminance divided out: the colour the linear bands take. */
fn lvNormalisedAmbient(ambient:vec3f,luminance:f32)->vec3f{return ambient/(luminance+0.00001);}
/** The irradiance on a surface of normal N of the light ambient (the constant band) and directional (the linear bands' luminance). */
fn lvIrradiance(ambient:vec3f,directional:vec3f,N:vec3f,single:bool)->vec3f{
 let constant=ambient*(LV_BASIS_Y0*LV_LOBE_L0);
 if(single){return max(constant,vec3f(0.0));}
 let tint=lvNormalisedAmbient(ambient,luminance(ambient));
 return max(constant+tint*dot(directional,lvBasis(N).yzw*LV_LOBE_L1),vec3f(0.0));
}`,
)

/** The frame's structure (`TRANSLUCENCY_FRAME`) and the two reads of the cascades' cells every pass
 *  shares: the point a cell's centre lies at (`lvCellPoint`) and how far inside the outer cascade's edge a cell is
 *  (`lvBorder`: 1 inside, 0 at the edge, over the cells' tenth of the box, the fade the border cells' light is given
 *  by so that they carry the light that lights every surface past both cascades). */
export const TRANSLUCENT_LIGHT_VOLUME_FRAME_WGSL = wgslBlock(
  'TRANSLUCENT_LIGHT_VOLUME_FRAME_WGSL',
  [],
  `${TRANSLUCENCY_FRAME.wgsl}
fn lvCellPoint(cascade:u32,cell:vec3f)->vec3f{return lv.corner[cascade].xyz+(cell+vec3f(0.5))*lv.scale[cascade].w;}
fn lvBorder(cascade:u32,uvw:vec3f)->f32{
 let cells=lv.corner[cascade].w;
 let faded=uvw*(1.0+4.0*cells)-vec3f(2.0*cells);
 let ramp=saturate((vec3f(0.5)-abs(faded-vec3f(0.5)))*10.0);
 return ramp.x*ramp.y*ramp.z;
}`,
)

/** A cell of the volume as the passes hold it (`LvTexel`): the ambient light's four channels and the directional light's three; and
 *  the slab of the volume's texture a cascade's kind of light lies in (`lvSlab`: ambient 0, directional 1; the slabs `TRANSLUCENCY_KINDS`
 *  to a cascade, `dim` slices each). */
export const TRANSLUCENT_LIGHT_VOLUME_TEXEL_WGSL = wgslBlock(
  'TRANSLUCENT_LIGHT_VOLUME_TEXEL_WGSL',
  [],
  `struct LvTexel{ambient:vec4f,directional:vec3f,}
fn lvSlab(cascade:u32,kind:u32)->u32{return cascade*${TRANSLUCENCY_KINDS}u+kind;}`,
)

/**
 * A SLAB OF A STACKED 3D TEXTURE SAMPLED (`stackedSample`): the texture holds `slabs` volumes of `depth` slices one after the other along its depth;
 * the point `uvw` (0 to 1 along each axis of one volume) is read in slab `slab` with the sampler `smp` — a hardware filter, the edge held —, the
 * depth held half a slice inside the slab so that the filter never mixes two. The translucent light volume and the translucency global
 * illumination volume both read their light so.
 */
export const STACKED_SAMPLE_WGSL = wgslBlock(
  'STACKED_SAMPLE_WGSL',
  [],
  `fn stackedSample(volume:texture_3d<f32>,smp:sampler,uvw:vec3f,depth:f32,slab:f32,slabs:f32)->vec4f{
 let z=clamp(uvw.z*depth,0.5,depth-0.5);
 return textureSampleLevel(volume,smp,vec3f(uvw.xy,(z+slab*depth)/(slabs*depth)),0.0);
}`,
)
