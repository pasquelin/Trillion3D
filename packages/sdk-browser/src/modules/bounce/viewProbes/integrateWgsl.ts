import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { Frame3, frameAround, intoFrame, outOfFrame } from '../../../../../math/src/wgsl/basis.ts'
import { weightedTonemap, weightedUntonemap } from '../../../../../math/src/wgsl/youngHistory.ts'
import { directionVisibility } from '../../../../../math/src/wgsl/lighting.ts'
import { INVERSE_PI, PI, TWO_PI } from '../../../../../math/src/wgsl/constants.ts'
import { equalAreaDecode, equalAreaEncode } from '../../../../../math/src/wgsl/octahedral.ts'
import {
  bilinear1,
  bilinear3,
  hammersley16,
  sampleSphereEven,
  uniformDiskConcentric,
  visibleGgxHalf,
} from '../../../../../math/src/wgsl/sampling.ts'
import { DIFFUSE_INTEGRAL_METHOD } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { irradianceShader } from '../../../../../sdk-core/src/scene/core/irradianceBasis.ts'
import { IRRADIANCE_PROBE_SIDE } from '../../../../../sdk-core/src/bounce/viewProbeLevels.ts'
import { makeFinite3 } from '../../../../../math/src/wgsl/integer.ts'
import { ditherLight, packLight, unpackLight } from '../../../gpu/core/smallFloatWgsl.ts'
import { PHYSICAL_SURFACE_FLAG } from '../../../materials/surface/physicalLobes.ts'
import { SURFACE_EMISSIVE_AO_WGSL } from '../../../materials/surface/surfaceEmission.ts'
import { LOBE_AXIS_WGSL } from '../../../lighting/lobeAxisWgsl.ts'
import { BOUNCED_OCCLUSION } from '../../../lighting/bounce/screen/indirectWgsl.ts'
import { spCoefficientAtTexture } from './probeTileWgsl.ts'
import { spWay, spWeights } from './probesWgsl.ts'
import {
  INTEGRATE_TILE_MODE,
  INTEGRATE_TILE_MODE_COUNT,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { VIEW_PRE_EXPOSED_WGSL } from '../../../post/exposure/preWgsl.ts'

/** Where the integration finds what it reads: the probes' pixels, each tile's adaptive probes (their count, their list), the
 *  probes' share of rays that move, their irradiance and their filtered radiance, the lobes of the pixels (the physical lobes target), the surfaces' base colour
 *  and metalness and their emission and occlusion; and the levels of detail their filtered radiance holds. */
interface IntegrateBindings {
  pixels: number
  header: number
  indices: number
  moving: number
  irradiance: number
  gather: number
  lobes: number
  base: number
  emissiveAo: number
  /** Whether the probes keep an extra ambient occlusion by normal (`viewProbeExtraAmbientOcclusion`): the alpha of their irradiance, whose harmonics then lie in
   *  the block of the octahedral map's size (`spCoefficientTexel`). */
  extraAo: boolean
  /** Whether the occlusion keeps its bent normal: the diffuse light is then read at the normal turned toward it, as far as the occlusion shuts the sky. */
  bentNormal: boolean
  /** The levels of detail the filtered radiance holds (`probeGather` is one texture of that many levels, the finest with the border); one where the gather holds one level. */
  mips: number
  /** Whether the integral method is the numerical one (`viewProbeDiffuseIntegralMethod` 2): the integration then holds its branch, which only the integration of every pixel at once (`SP_TILE_EVERY`) runs. */
  numerical: boolean
}

/** The probes a pixel reads: their atlas places, their weights (normalised), whether any weighs and whether they only estimate its light
 *  (`estimated`: none stands on its plane). */
const SP_PICKED = wgslBlock(
  'SP_PICKED',
  [spWeights, spWay],
  `struct SpPicked{atlas:array<vec2u,4>,weights:vec4f,valid:bool,estimated:bool,}
/** The least sum of the gentler plane's weights an estimate leans on (\`spPickProbes\`): over the denormals, whatever the device does with them. */
const SP_ESTIMATE_LEAST:f32=1e-30;
/** What the corners but one may hold of the weights' sum for the pixel to rest on that one alone (\`spLoneCorner\`): a 256th. */
const SP_LONE_REST:f32=0.00390625;
fn spCornerProbe(tile:vec2u)->SpProbe{return spReadProbe(tile);}
/** The corner the weights \`w\` rest on alone — the others holding no more than \`SP_LONE_REST\` of their sum —, 4 where none does. */
fn spLoneCorner(w:vec4f)->u32{
 let sum=dot(w,vec4f(1.0));
 let most=max(max(w.x,w.y),max(w.z,w.w));
 if(!(sum>0.0)||sum-most>sum*SP_LONE_REST){return 4u;}
 for(var corner=0u;corner<3u;corner++){if(w[corner]==most){return corner;}}
 return 3u;
}
/** Whether the probe at the atlas place \`place\` stands on the surface of the pixel \`pixel\` (\`s\`) as the image shows it (\`spOnSurfaceOnScreen\`):
 *  its pixel and its point as the atlas holds them. */
fn spProbeOnSurface(pixel:vec2u,s:SpSurface,place:vec2u)->bool{
 let word=probePixels[spIndexOf(place)];
 return spOnSurfaceOnScreen(pixel,s.P,s.N,s.z,vec2u(word&0xffffu,word>>16u),spReadProbe(place).P);
}
struct SpBest{place:vec2u,weight:vec2f,found:bool,}
/** The adaptive probe of the tile \`tile\` that stands nearest the pixel's plane: its atlas place and its weights by the plane alone, the
 *  plane's and the gentler plane's (\`spPlaneWeights\`, \`seen\` the image's normal there, \`spPickProbes\`); none where the tile holds none. */
fn spAdaptiveCorner(tile:vec2u,s:SpSurface,depth:f32,seen:vec3f)->SpBest{
 var best=SpBest(tile,vec2f(0.0),false);
 let at=tile.y*sp.grid.x+tile.x;
 var listed=header[at];
 while(listed!=0u){
  let rank=firstTrailingBit(listed);
  listed&=listed-1u;
  let number=indices[at*SP_SAMPLES+rank];
  if(number>=sp.grid.w){continue;}
  let place=spAtlasOf(sp.counts.y+number);
  let found=spPlaneWeights(s.P,s.N,depth,s.foliage,spReadProbe(place).P,seen);
  if(found.x>best.weight.x){best=SpBest(place,found,true);}
 }
 return best;
}
fn spPickProbes(pixel:vec2u,s:SpSurface,depth:f32)->SpPicked{
 // THE PROBES BEHIND THE PIXEL'S SURFACE weigh less (\`spBehind\`, #1598): beside the probes of a van's rear face, its wheel's under the
 // bumper darkened the face by its share. The image's own normal (\`spEyeNormal\`) tells behind from in front, not the shading normal,
 // which a relief map turns. A sheet's pixel, lit from its back, weighs its probes as before.
 var seen=vec3f(0.0);
 if(!s.foliage){seen=spEyeNormal(pixel,s.P,s.z,s.N);}
 let found=spInterpolation(pixel,s.P,s.N,depth,s.foliage,seen);
 var weights=found.w;
 var fallback=found.fallback;
 var atlas=array<vec2u,4>(found.tile,found.tile+vec2u(1u,0u),found.tile+vec2u(0u,1u),found.tile+vec2u(1u,1u));
 // A UNIFORM PROBE OFF THE PIXEL'S PLANE — its weight by the plane under the minimum, whatever its place — gives way to the adaptive probe
 // of its tile nearest the plane, at the corner's own place (\`blend\`): a probe of the corner's tile weighs nothing where the pixel's four
 // leave that tile, so no tile's border steps; the choice is the plane's alone, the same over a flat surface. The adaptive probe comes in
 // as the uniform one goes (\`ramp\`, none at the minimum): no step where the plane turns either, a hundredth of the corner at most.
 for(var corner=0u;corner<4u;corner++){
  atlas[corner]=min(atlas[corner],sp.grid.xy-vec2u(1u));
  let blend=found.blend[corner];
  if(!(blend>0.0)||weights[corner]>=SP_MIN_WEIGHT*blend){continue;}
  let plane=weights[corner]/blend;
  let ramp=1.0-plane/SP_MIN_WEIGHT;
  let best=spAdaptiveCorner(atlas[corner],s,depth,seen);
  if(best.found&&best.weight.x*ramp>plane){
   weights[corner]=blend*best.weight.x*ramp;
   fallback[corner]=blend*best.weight.y*ramp;
   atlas[corner]=best.place;
  }
 }
 // The weights the pixel rests on: the plane's, else the gentler plane's; under the minimum both, its light is estimated.
 let first=dot(weights,vec4f(1.0))>=SP_MIN_WEIGHT;
 var estimated=!first&&dot(fallback,vec4f(1.0))<SP_MIN_WEIGHT;
 // THE ONE PROBE THE WEIGHTS REST ON, NOT ON THE PIXEL'S SURFACE AS THE IMAGE SHOWS IT (\`spOnSurfaceOnScreen\`) — a car's wheel under its
 // bumper, half weighed by the plane test for a pixel of its rear face 47 cm in front of it at 47 m, the three other corners on the road —:
 // normalised, it was the pixel's whole light, a probe in the wheel's dark nook for an open face. It is no reading of the pixel: the
 // pixel is estimated from the probes round it, that one left out; read as before where no other round it stands on a lit surface.
 var near=found.near;
 let lone=select(4u,spLoneCorner(select(fallback,weights,first)),!estimated&&!s.foliage);
 if(lone<4u&&!spProbeOnSurface(pixel,s,atlas[lone])){
  var others=near;
  others[lone]=0.0;
  if(dot(others,vec4f(1.0))>0.0){
   weights=vec4f(0.0);
   fallback[lone]=0.0;
   near=others;
   estimated=true;
  }
 }
 // EACH SET OF WEIGHTS HANDS THE PIXEL OVER TO THE NEXT as its sum falls under twice its least (\`spHandOver\`): the plane's to the gentler
 // plane's under twice the minimum, the gentler plane's to the probes on a lit surface by their place alone under twice the least an
 // estimate leans on — so that no pixel's light steps where a probe's weight crosses a threshold: at an edge, a corner, a thin thing, the
 // foot of a mover. Over twice the minimum the pixel reads its four as they weigh, bit for bit. THE PIXEL NO PROBE STANDS FOR — a small
 // surface the tile's probes and its adaptive samples all missed —: its light is estimated from the probes nearest its plane (the nearest
 // plane outweighs the others by far: they fall exponentially with the square of its distance), else by their place. Reading none, a
 // pixel was black at every image it was missed. Where no probe round it stands on a lit surface it still reads none.
 let estimate=spHandOver(fallback,near,SP_ESTIMATE_LEAST);
 let all=spHandOver(weights,estimate,SP_MIN_WEIGHT);
 let sum=dot(all,vec4f(1.0));
 let valid=sum>0.0;
 return SpPicked(atlas,select(vec4f(0.0),all/sum,valid),valid,valid&&estimated);
}
/** The weights \`w\`, and the weights \`next\` (normalised) by what they leave under twice \`least\` of their sum: \`w\` whole over it, \`next\` alone
 *  at none, continuous between. */
fn spHandOver(w:vec4f,next:vec4f,least:f32)->vec4f{
 let held=dot(next,vec4f(1.0));
 return w+select(vec4f(0.0),next*(max(2.0*least-dot(w,vec4f(1.0)),0.0)/held),held>0.0);
}`,
)

/** The irradiance of the probes picked at a normal: their nine coefficients blended and evaluated once, or their octahedral maps read. */
const spPickedIrradianceWgsl = (extraAo: boolean) =>
  wgslBlock(
    `SP_PICKED_IRRADIANCE(${extraAo})`,
    [SP_PICKED, bilinear3, spCoefficientAtTexture(extraAo)],
    `const SP_OCT_SIDE:u32=${IRRADIANCE_PROBE_SIDE}u;
/** The octahedral irradiance of probe \`atlas\` at the unit direction \`n\`: its texels read bilinearly. */
fn spOctahedralIrradiance(atlas:vec2u,n:vec3f)->vec3f{
 let border=SP_OCT_SIDE+2u;
 let p=vec2f(atlas*border)+equalAreaEncode(n)*f32(SP_OCT_SIDE)+vec2f(0.5);
 let base=vec2i(floor(p));
 let a=textureLoad(probeIrradiance,base,0).rgb;
 let b=textureLoad(probeIrradiance,base+vec2i(1,0),0).rgb;
 let c=textureLoad(probeIrradiance,base+vec2i(0,1),0).rgb;
 let e=textureLoad(probeIrradiance,base+vec2i(1,1),0).rgb;
 return bilinear3(a,b,c,e,p-floor(p));
}
/** The nine coefficients of probe \`atlas\` (\`spCoefficientAt\`: the texture's, or the workgroup's tile of them), each scaled by \`weight\`, added into \`sum\`. */
fn spAddCoefficients(sum:ptr<function,array<vec3f,9>>,atlas:vec2u,weight:f32){
 for(var k=0u;k<9u;k++){
  (*sum)[k]+=spCoefficientAt(atlas,k)*weight;
 }
}
/** The factor of each band of the harmonics (\`x\` the constant, \`y\` the linear, \`z\` the quadratic) that cuts the cosine lobe to the cone of open sky an occlusion \`ao\` leaves (the zonal expansion of the cone). */
fn spVisibleBands(ao:f32)->vec3f{
 let cosA=sqrt(saturate(1.0-ao));
 let sinA=sqrt(saturate(1.0-cosA*cosA));
 return vec3f(sinA*sinA,1.0-cosA*cosA*cosA,sinA*sinA*(1.0+3.0*cosA*cosA));
}
/** The irradiance of the probes \`picked\` at the normal \`N\`, under the occlusion \`ao\` (one for none): the coefficients cut to the cone of open sky, or the octahedral irradiance times it. */
fn spPickedIrradiance(picked:SpPicked,N:vec3f,ao:f32)->vec3f{
 var places=picked.atlas;
 var irradiance=vec3f(0.0);
 if(spFlag(SP_FLAG_OCTAHEDRAL)){
  for(var corner=0u;corner<4u;corner++){
   if(picked.weights[corner]>0.0){irradiance+=spOctahedralIrradiance(places[corner],N)*picked.weights[corner];}
  }
  return irradiance*ao;
 }
 var sum=array<vec3f,9>();
 for(var corner=0u;corner<4u;corner++){
  if(picked.weights[corner]>0.0){spAddCoefficients(&sum,places[corner],picked.weights[corner]);}
 }
 let coefficients=sum;
 let bands=spVisibleBands(ao);
 return max(${irradianceShader((k) => `coefficients[${k}u]*bands.${k === 0 ? 'x' : k < 4 ? 'y' : 'z'}`, 'N')},vec3f(0.0));
}`,
  )

/** The `samples` of a pixel's rough specular: four. */
const ROUGH_SAMPLES = 4
/** The `samples` of a pixel's diffuse light where its BRDF is sampled: eight. */
const DIFFUSE_SAMPLES = 8

/**
 * THE MODES OF THE INTEGRATION AND ITS DIFFUSE METHODS, as the integration and the classification of its tiles name them. A tile of pixels is integrated in one of three modes
 * (`INTEGRATE_TILE_MODE`: `SP_TILE_SIMPLE`, `SP_TILE_SAMPLED`, `SP_TILE_COMPLETE`), or, where the tiles are not classified, `SP_TILE_EVERY` runs every branch for every pixel;
 * the classification marks a pixel with one bit of the mode it needs (`SP_TILE_BIT_*`, ored over a tile), and the tile takes the most complete. The program names the
 * integral method it integrates the diffuse light by (`SP_INTEGRAL_METHOD`, `viewProbeDiffuseIntegralMethod`): the probes' preintegrated irradiance, a sampling of the pixel's BRDF (always
 * hair's), or the numerical integral. `spTileBitOf` is the bit of a pixel: hair needs the complete mode; a pixel that samples its BRDF or has a rough specular to sample needs the sampled mode,
 * a pixel that needs neither the simple one.
 */
export const SP_DIFFUSE_METHOD = wgslBlock(
  'SP_DIFFUSE_METHOD',
  [],
  `const SP_TILE_SIMPLE:u32=${INTEGRATE_TILE_MODE.simple}u;
const SP_TILE_SAMPLED:u32=${INTEGRATE_TILE_MODE.sampled}u;
const SP_TILE_COMPLETE:u32=${INTEGRATE_TILE_MODE.complete}u;
const SP_TILE_EVERY:u32=${INTEGRATE_TILE_MODE_COUNT}u;
const SP_TILE_BIT_SIMPLE:u32=${1 << INTEGRATE_TILE_MODE.simple}u;
const SP_TILE_BIT_SAMPLED:u32=${1 << INTEGRATE_TILE_MODE.sampled}u;
const SP_TILE_BIT_COMPLETE:u32=${1 << INTEGRATE_TILE_MODE.complete}u;
const SP_METHOD_PREINTEGRATED:u32=${DIFFUSE_INTEGRAL_METHOD.preintegrated}u;
const SP_METHOD_SAMPLED:u32=${DIFFUSE_INTEGRAL_METHOD.sampled}u;
const SP_METHOD_NUMERICAL:u32=${DIFFUSE_INTEGRAL_METHOD.numerical}u;
fn spDiffuseMethod(hair:bool)->u32{return select(SP_INTEGRAL_METHOD,SP_METHOD_SAMPLED,hair);}
fn spTileBitOf(hair:bool,roughLerp:f32)->u32{
 if(hair){return SP_TILE_BIT_COMPLETE;}
 if(spDiffuseMethod(false)==SP_METHOD_SAMPLED||roughLerp<1.0){return SP_TILE_BIT_SAMPLED;}
 return SP_TILE_BIT_SIMPLE;
}`,
)

/**
 * HOW MUCH OF A PIXEL'S ROUGH SPECULAR IS ITS DIFFUSE LIGHT (`spRoughLerp`): one where the traced rays give its reflection whole
 * (`reflectionView.lobe`: the roughness past which no ray is cast and the band under it; `reflectionView.reach.z` for a pixel with backface
 * diffuse light) and carries no physical lobes (`spLobed`: a clear coat,
 * whose base lobe no ray traces, or an anisotropy, which the flag does not tell from it; the flag is the one thing of the lobes a stage
 * that does not read them can see), and, past that, from the band under the roughness `sp.trace.z` (`sp.trace.w` for a pixel with backface
 * diffuse light) to the full width of 0.2 above it.
 */
export const SP_ROUGH_LERP = wgslBlock(
  'SP_ROUGH_LERP',
  [],
  `const SP_ROUGH_BAND:f32=0.2;
fn spLobed(flags:u32)->bool{return (flags&${PHYSICAL_SURFACE_FLAG}u)!=0u;}
fn spRoughLerp(roughness:f32,foliage:bool,lobed:bool)->f32{
 let traced=select(reflectionView.lobe.x,reflectionView.reach.z,foliage);
 if(!lobed&&saturate((traced-roughness)/max(reflectionView.lobe.y,1e-6))>=1.0){return 1.0;}
 let most=select(sp.trace.z,sp.trace.w,foliage);
 return saturate((roughness-most+SP_ROUGH_BAND)/SP_ROUGH_BAND);
}`,
)

/**
 * THE LIGHT THE PROBES GIVE ALONG A DIRECTION: the radiance of the probe at an atlas place along the point of its octahedron `uv` in the level `level` of its filtered radiance
 * (`probeGather`: one texture of `SP_MIP_LEVELS` levels, the border wrapped already, `SP_MIP_BORDER` texels wide at the finest), bilinear (`spProbeRadiance`), and the light the probes
 * `picked` give along a direction, each one's radiance there, weighed (`spProbeLight`); `SP_SAMPLE_SEED` is the scramble of the Hammersley points every pixel draws its samples by,
 * none: the samples of a pixel are its lobe's own points, the same at every image and continuous from pixel to pixel — a scramble by the pixel and the image's rank was a draw only a
 * history of the pixel's light averaged, and no such history is kept (`temporalWgsl.ts`).
 */
const probeLightWgsl = (mips: number) =>
  wgslBlock(
    `SP_PROBE_LIGHT(${mips})`,
    [SP_PICKED, bilinear3, equalAreaEncode],
    `const SP_MIP_LEVELS:u32=${mips}u;
const SP_MIP_BORDER:u32=${2 ** (mips - 1)}u;
const SP_SAMPLE_SEED:vec2u=vec2u(0u);
/** The radiance of the probe at \`atlas\` in the level \`level\` of its filtered radiance (the border wrapped already) at the point \`uv\` of its octahedron: bilinear. */
fn spProbeRadiance(level:u32,atlas:vec2u,uv:vec2f)->vec3f{
 let side=(sp.counts.w+2u*SP_MIP_BORDER)>>level;
 let at=vec2f(atlas*side)+(uv*f32(sp.counts.w)+vec2f(f32(SP_MIP_BORDER)))/f32(1u<<level)-vec2f(0.5);
 let base=vec2i(floor(at));
 let f=at-floor(at);
 var taps=array<vec3f,4>();
 for(var i=0u;i<4u;i++){
  taps[i]=textureLoad(probeGather,base+vec2i(i32(i&1u),i32(i>>1u)),i32(level)).rgb;
 }
 return bilinear3(taps[0],taps[1],taps[2],taps[3],f);
}
/** The light the probes \`picked\` give along the direction \`d\` in the level \`level\`: each one's radiance there, weighed. */
fn spProbeLight(picked:SpPicked,d:vec3f,level:u32)->vec3f{
 let uv=equalAreaEncode(d);
 var places=picked.atlas;
 var sum=vec3f(0.0);
 for(var corner=0u;corner<4u;corner++){
  if(picked.weights[corner]>0.0){sum+=spProbeRadiance(level,places[corner],uv)*picked.weights[corner];}
 }
 return sum;
}`,
  )

/** The declarations of the rough specular: the lobes' texture and the constants of its samples. */
const roughSpecularDeclarations = (
  lobes: number,
) => `@group(0) @binding(${lobes}) var lobesIn:texture_2d<u32>;
const SP_ROUGH_SAMPLES:u32=${ROUGH_SAMPLES}u;
const SP_ROUGH_MIN:f32=0.2;
const SP_ROUGH_BIAS:f32=0.9;`

/** The level of detail a sample reads, and the tonemap its sum is taken in. */
const ROUGH_LEVEL_WGSL = `/** The level of detail the cone of one of the samples reads, the nearest: the cone is the
 *  solid angle of a quarter of the sphere's half, its width in texels of the gather the square root of its share of the sphere. */
fn spRoughLevel()->u32{
 let solidAngle=1.0/f32(SP_ROUGH_SAMPLES);
 let cosHalf=1.0-solidAngle/TWO_PI;
 let texels=sqrt(1.0-cosHalf)*f32(sp.counts.w);
 return u32(floor(clamp(log2(texels),0.0,f32(SP_MIP_LEVELS-1u))+0.5));
}
// The probes' light is pre-exposed; the samples are tonemapped as the light is, the pre-exposure taken out and put back.
fn spTonemap(c:vec3f)->vec3f{return preExposed(weightedTonemap(unPreExposed(c),1.0));}
fn spUntonemap(c:vec3f)->vec3f{return preExposed(weightedUntonemap(unPreExposed(c),1.0));}`

/** The rough specular of a lit pixel: the lobe's frame and widths, the samples drawn over the lobe or the sphere, their light averaged in the tonemapped space. */
const roughSpecularBody = (
  extraAo: boolean,
) => `/** The rough specular of the lit pixel \`pixel\` (surface \`s\`) that reads the probes \`picked\`, whose irradiance at its normal is \`irradiance\`;
 *  \`sky\` the open sky it has (the unit direction in \`xyz\`, the amount in \`w\`), which weighs each sample by the share of its direction the sky leaves;
 *  \`sphere\` whether its samples are drawn over the whole sphere (the hair of a complete tile). */
fn spRoughSpecular(pixel:vec2u,s:SpSurface,picked:SpPicked,irradiance:vec3f,sky:vec4f,sphere:bool)->vec3f{
 let at=vec2i(pixel);
 let roughness=textureLoad(sceneNormals,at,0).w;
 let lobed=spLobed(textureLoad(sceneFlags,at,0).r);
 let blend=spRoughLerp(roughness,s.foliage,lobed);
 let diffuse=irradiance*INVERSE_PI;
 if(blend>=1.0){return diffuse;}
 let alpha=max(roughness,SP_ROUGH_MIN)*max(roughness,SP_ROUGH_MIN);
 var widths=vec2f(alpha);
 var frame=frameAround(s.N);
 if(lobed){
  // An anisotropic lobe is wider along its axis than across it; a cloth's texel holds no axis.
  let texel=textureLoad(lobesIn,at,0);
  if(!lobeIsCloth(texel)){
   let axis=packedLobeAxis(texel,s.N,alpha);
   if(any(axis.xyz!=vec3f(0.0))){
    widths=vec2f(axis.w,packedLobeAcross(texel,alpha));
    frame=Frame3(axis.xyz,cross(s.N,axis.xyz),s.N);
   }
  }
 }
 let V=viewToEye(s.P);
 let v=intoFrame(frame,V);
 let level=spRoughLevel();
 var sum=vec3f(0.0);
 for(var i=0u;i<SP_ROUGH_SAMPLES;i++){
  var e=hammersley16(i,SP_ROUGH_SAMPLES,SP_SAMPLE_SEED);
  e.y=(e.y-0.5)*SP_ROUGH_BIAS+0.5;
  var L=sampleSphereEven(e);
  if(!sphere){
   let H=outOfFrame(visibleGgxHalf(e,widths,v),frame);
   L=2.0*dot(V,H)*H-V;
  }
  var visibility=1.0;
  if(${extraAo ? 'true' : 'spFlag(SP_FLAG_OCCLUSION_IN_INTEGRATION)'}){visibility=directionVisibility(s.N,sky.xyz,sky.w,L);}
  sum+=spTonemap(spProbeLight(picked,L,level)*visibility);
 }
 return mix(spUntonemap(sum/f32(SP_ROUGH_SAMPLES)),diffuse,blend);
}`

/**
 * THE ROUGH SPECULAR of a pixel (`spRoughSpecular`): the light of its specular lobe, read from the probes' radiance instead of a
 * traced ray, for the pixels whose reflection the traced rays do not give whole. How much of it a pixel takes: it is blended to its
 * diffuse light over pi (the mean radiance of its hemisphere) by `spRoughLerp`. Else `ROUGH_SAMPLES` points of
 * the lobe are drawn (`visibleGgxHalf`, the visible normals of a GGX distribution of the roughness held to 0.2 at least, so that no
 * lobe is narrower than two texels of a sixteen-wide probe, round the pixel's normal — the base layer's, under a clear coat —, or, for a pixel with
 * an anisotropic lobe (the lobes target, `lobes`), the widths along and across its axis, in the frame of its axis), each by a Hammersley point, unscrambled (`SP_SAMPLE_SEED`)
 * (the second dimension pulled a tenth toward the middle, away from the grazing normals), turned to the
 * direction a ray leaves the view by (`2 (V·H) H − V`; the point itself, over the whole sphere, for a hair pixel of a complete tile, whose shading is
 * weighed over the sphere when the lighting composes it), and read from the probes the pixel interpolates (`spProbeLight`: each probe's filtered radiance at
 * that direction, bilinear in its octahedron, the border wrapped as an octahedron's, weighed as the diffuse's are; the
 * nearest level the cone of a sample asks, `spRoughLevel`). Where the occlusion is
 * applied during the integration (`viewProbeNearOcclusionApplyDuringIntegration`, off by default), or the probes keep an extra ambient occlusion (`extraAo`),
 * the samples are multiplied by the share of its direction the pixel's open sky leaves (`directionVisibility`: the occlusion's bent normal and amount
 * against the hemisphere); else the lighting applies the occlusion to the rough specular once, after the blend (`screenSpecularOcclusion`). The samples are averaged tonemapped (`light / (1 + luminance)`, of the light the pre-exposure taken out of), so that one bright texel does not flicker the pixel, and the mean
 * mapped back.
 */
const roughSpecularWgsl = (lobes: number, extraAo: boolean, mips: number) =>
  wgslBlock(
    `SP_ROUGH_SPECULAR(${lobes}, ${extraAo}, ${mips})`,
    [
      SP_PICKED,
      SP_ROUGH_LERP,
      probeLightWgsl(mips),
      Frame3,
      frameAround,
      intoFrame,
      outOfFrame,
      hammersley16,
      sampleSphereEven,
      weightedTonemap,
      weightedUntonemap,
      VIEW_PRE_EXPOSED_WGSL,
      INVERSE_PI,
      visibleGgxHalf,
      directionVisibility,
      LOBE_AXIS_WGSL,
      TWO_PI,
    ],
    [roughSpecularDeclarations(lobes), ROUGH_LEVEL_WGSL, roughSpecularBody(extraAo)].join('\n'),
  )

/** The factor (`distantLightRescale`) that puts the diffuse light of a pixel of albedo `albedo`, integrated over its whole hemisphere, under an occlusion `ao`: the light
 *  left of the first bounce by the occlusion, and that of the bounces after it, which the albedo of the occluders (taken to be the pixel's) lights again, summed over all of them. */
const DISTANT_ILLUMINATION = wgslBlock(
  'DISTANT_ILLUMINATION',
  [],
  `fn diffuseBounce0Rescale(ao:f32)->f32{return ao*(1.0+(1.0-ao)/(2.0*sqrt(sqrt(1.0-ao))));}
fn diffuseBounce1Rescale(ao:f32)->f32{
 return 27.576937094210385*ao*pow(1.0-ao,1.5)*exp(-3.3364392003423804*sqrt(sqrt(ao)));
}
fn distantLightRescale(albedo:vec3f,ao:f32)->vec3f{
 let f0=diffuseBounce0Rescale(min(ao,0.999));
 let f1=diffuseBounce1Rescale(min(ao,0.999));
 let tau=1.0-f1/max(1.0-f0,0.00001);
 return vec3f(f0)+albedo/max(vec3f(1.0)-albedo*tau,vec3f(0.00001))*f1;
}`,
)

/**
 * THE DIFFUSE LIGHT OF A PIXEL WHERE ITS BRDF IS SAMPLED (`spSampledDiffuse`): `DIFFUSE_SAMPLES` directions drawn by the diffuse BRDF (`uniformDiskConcentric` lifted to the cosine-weighted
 * hemisphere round the pixel's normal; the whole sphere, `sampleSphereEven`, for a hair pixel of a complete tile), each by a Hammersley point as the rough specular's, the
 * radiance of the probes `picked` along each read in the coarsest level of their filtered radiance, the sum scaled by pi over the count: the cosine weight and the BRDF's cancel the
 * density. The caller puts it under the occlusion (`distantLightRescale`).
 */
const sampledDiffuseWgsl = (mips: number) =>
  wgslBlock(
    `SP_SAMPLED_DIFFUSE(${mips})`,
    [
      probeLightWgsl(mips),
      frameAround,
      outOfFrame,
      hammersley16,
      sampleSphereEven,
      uniformDiskConcentric,
      PI,
    ],
    `const SP_DIFFUSE_SAMPLES:u32=${DIFFUSE_SAMPLES}u;
fn spSampledDiffuse(picked:SpPicked,N:vec3f,sphere:bool)->vec3f{
 let frame=frameAround(N);
 var sum=vec3f(0.0);
 for(var i=0u;i<SP_DIFFUSE_SAMPLES;i++){
  let e=hammersley16(i,SP_DIFFUSE_SAMPLES,SP_SAMPLE_SEED);
  var L=sampleSphereEven(e);
  if(!sphere){
   let disk=uniformDiskConcentric(e);
   L=outOfFrame(vec3f(disk,sqrt(max(1.0-dot(disk,disk),0.0))),frame);
  }
  sum+=spProbeLight(picked,L,SP_MIP_LEVELS-1u);
 }
 return sum*PI/f32(SP_DIFFUSE_SAMPLES);
}`,
  )

/**
 * THE DIFFUSE LIGHT OF A PIXEL INTEGRATED NUMERICALLY (`spNumericalDiffuse`), the slow reference of the integral methods: the radiance of the probes `picked` at every texel of the
 * octahedron, in the finest level of their filtered radiance (inside its border), weighed by the cosine of its direction with the normal — the hemisphere's texels alone, all of them for a pixel with backface
 * diffuse light —, the sum normalised to two pi over the texels counted. The caller puts it under the occlusion (`distantLightRescale`).
 */
const numericalDiffuseWgsl = (mips: number) =>
  wgslBlock(
    `SP_NUMERICAL_DIFFUSE(${mips})`,
    [probeLightWgsl(mips), equalAreaDecode, TWO_PI],
    `fn spNumericalDiffuse(picked:SpPicked,s:SpSurface)->vec3f{
 let res=sp.counts.w;
 let side=res+2u*SP_MIP_BORDER;
 var places=picked.atlas;
 var sum=vec3f(0.0);
 var counted=0u;
 for(var y=0u;y<res;y++){
  for(var x=0u;x<res;x++){
   let d=equalAreaDecode((vec2f(f32(x),f32(y))+vec2f(0.5))/f32(res));
   let cosine=dot(d,s.N);
   if(cosine>0.0||s.backface){
    var radiance=vec3f(0.0);
    for(var corner=0u;corner<4u;corner++){
     if(picked.weights[corner]>0.0){
      radiance+=textureLoad(probeGather,vec2i(places[corner]*side+vec2u(x,y)+vec2u(SP_MIP_BORDER)),0).rgb*picked.weights[corner];
     }
    }
    sum+=radiance*saturate(cosine);
    counted++;
   }
  }
 }
 return select(vec3f(0.0),sum*TWO_PI/f32(counted),counted>0u);
}`,
  )

/**
 * THE EXTRA AMBIENT OCCLUSION OF THE PROBES a pixel reads, at its normal (`spPickedExtraAo`): the octahedral map of each probe (the alpha of the irradiance, a texel of its side and
 * border, the eight-bit code of the occlusion) read bilinearly at the normal, weighed as the diffuse light is; one where the probes keep none. The integration takes it as the occlusion of the diffuse light
 * (`spDiffuse`) and of the directions of the rough specular.
 */
const spExtraAoWgsl = (extraAo: boolean) =>
  wgslBlock(
    `spExtraAo(${extraAo})`,
    [SP_PICKED, equalAreaEncode, bilinear1],
    extraAo
      ? `fn spExtraAoOf(atlas:vec2u,n:vec3f)->f32{
 let border=${IRRADIANCE_PROBE_SIDE + 2}u;
 let p=vec2f(atlas*border)+equalAreaEncode(n)*f32(${IRRADIANCE_PROBE_SIDE})+vec2f(0.5);
 let base=vec2i(floor(p));
 let a=textureLoad(probeIrradiance,base,0).a/255.0;
 let b=textureLoad(probeIrradiance,base+vec2i(1,0),0).a/255.0;
 let c=textureLoad(probeIrradiance,base+vec2i(0,1),0).a/255.0;
 let e=textureLoad(probeIrradiance,base+vec2i(1,1),0).a/255.0;
 return bilinear1(a,b,c,e,p-floor(p));
}
fn spPickedExtraAo(picked:SpPicked,N:vec3f)->f32{
 var places=picked.atlas;
 var ao=0.0;
 for(var corner=0u;corner<4u;corner++){
  if(picked.weights[corner]>0.0){ao+=spExtraAoOf(places[corner],N)*picked.weights[corner];}
 }
 return ao;
}`
      : 'fn spPickedExtraAo(picked:SpPicked,N:vec3f)->f32{return 1.0;}',
  )

/**
 * WHAT THE INTEGRATION'S TARGETS HOLD of the numbers it writes: a light as the 11-11-10 word keeps it (`spPacked` the word, `spStored` its value: moved by a
 * stochastic rounding of the number `e` of [0, 1), the pixel's blue noise of the image's rank modulo eight, then rounded to the word's
 * mantissas), and the share of the light that moves as an eight-bit normalised number (`spStoredMoving`, rounded to the nearest of 255 steps).
 */
const SP_STORED = wgslBlock(
  'SP_STORED',
  [packLight, unpackLight, ditherLight, makeFinite3],
  `fn spPacked(c:vec3f,e:f32)->u32{return packLight(ditherLight(max(makeFinite3(c),vec3f(0.0)),e));}
fn spStored(c:vec3f,e:f32)->vec3f{return unpackLight(spPacked(c,e));}
fn spStoredMoving(moving:f32)->f32{return round(saturate(moving)*255.0)/255.0;}`,
)

/** The declarations of the integration: the probes' pixels, header, indices and motion, their irradiance and gathered light, the surface's base colour and emissive occlusion. */
const integrateDeclarations = (
  at: IntegrateBindings,
) => `@group(0) @binding(${at.pixels}) var<storage,read> probePixels:array<u32>;
@group(0) @binding(${at.header}) var<storage,read> header:array<u32>;
@group(0) @binding(${at.indices}) var<storage,read> indices:array<u32>;
@group(0) @binding(${at.moving}) var<storage,read> probeMoving:array<f32>;
@group(0) @binding(${at.irradiance}) var probeIrradiance:texture_2d<f32>;
@group(0) @binding(${at.gather}) var probeGather:texture_2d<f32>;
@group(0) @binding(${at.base}) var sceneBase:texture_2d<f32>;
@group(0) @binding(${at.emissiveAo}) var emissiveAo:texture_2d<f32>;`

/** The diffuse light of a pixel by the method the setting names. */
const integrateDiffuse = (
  at: IntegrateBindings,
) => `/** The diffuse light of the pixel \`pixel\` (surface \`s\`) that reads the probes \`picked\`, integrated in the mode \`mode\` by its method (\`spDiffuseMethod\`): the irradiance of the probes at the direction \`lit\` (its normal) under the occlusion \`ao\` (the extra ambient occlusion
 *  and, where the near occlusion is applied during the integration, the least of it and that), put
 *  under the multiple bounces of that occlusion on the pixel's albedo (the base colour not metal, capped at \`sp.foliage.w\`); or the pixel's BRDF sampled over the radiance of the probes
 *  (not in the simple mode) or its numerical integral (where every pixel is integrated at once), put under the occlusion by the factor of its distant illumination.
 *  Then, where the setting asks, it is put under the multiple bounces of the material's own occlusion. */
fn spDiffuse(picked:SpPicked,pixel:vec2u,s:SpSurface,ao:f32,lit:vec3f,mode:u32)->vec3f{
 let at=vec2i(pixel);
 let base=textureLoad(sceneBase,at,0);
 let albedo=min(base.rgb*(1.0-base.a),vec3f(sp.foliage.w));
 let method=spDiffuseMethod(s.hair);
 var light=vec3f(0.0);
 if(method==SP_METHOD_PREINTEGRATED){
  light=spPickedIrradiance(picked,lit,ao);
  if(ao>0.0){light*=bouncedOcclusion(albedo,ao)/ao;}
 }else if(method==SP_METHOD_SAMPLED&&mode!=SP_TILE_SIMPLE){
  light=spSampledDiffuse(picked,s.N,s.hair&&mode>=SP_TILE_COMPLETE)*distantLightRescale(albedo,ao);
 }${
   at.numerical
     ? `else if(method==SP_METHOD_NUMERICAL&&mode==SP_TILE_EVERY){
  light=spNumericalDiffuse(picked,s)*distantLightRescale(albedo,ao);
 }`
     : ''
 }
 if(spFlag(SP_FLAG_MATERIAL_AO)){light*=bouncedOcclusion(albedo,surfaceEmissiveAo(at,textureLoad(sceneFlags,at,0).r).a);}
 return light;
}`

/** What the probes give a lit pixel (`SpIntegrated`). */
const SP_PROBES_READ = `/** What the probes give a lit pixel: its diffuse light in \`light.rgb\` and the share of it that moves in \`light.a\` (zero where no
 *  probe weighs), its rough specular and its back, and, below zero, that they only estimate its light (\`noise\`,
 *  \`SpPicked.estimated\`). */
struct SpIntegrated{light:vec4f,rough:u32,back:u32,noise:f32,}
`

/** A lit pixel's integration (`spIntegrate`): its diffuse light, its rough specular and, where
 *  asked, its back, the diffuse light read at the bent normal where the occlusion keeps one. */
const spIntegrateFn = (at: IntegrateBindings) =>
  `fn spIntegrate(pixel:vec2u,cell:vec2u,s:SpSurface,mode:u32,withBack:bool,sky:vec4f)->SpIntegrated{
 let depth=spDepthOf(s.P);
 // The four probes round the pixel, read as they stand: no draw of one of them, no jitter of the point they are read from,
 // which only a history of the pixel's light averaged.
 let picked=spPickProbes(pixel,s,depth);
 if(!picked.valid){return SpIntegrated(vec4f(0.0),0u,0u,0.0);}
 var places=picked.atlas;
 var moving=0.0;
 for(var corner=0u;corner<4u;corner++){
  if(picked.weights[corner]>0.0){moving+=probeMoving[spIndexOf(places[corner])]*picked.weights[corner];}
 }
 let ao=min(sky.w,spPickedExtraAo(picked,s.N));
 // With the bent normal the diffuse light is read at the normal turned toward it by as much as the occlusion shuts the sky: the surface's own where it shuts none.
 let lit=${at.bentNormal ? 'normalize(mix(sky.xyz,s.N,ao))' : 's.N'};
 let diffuse=spDiffuse(picked,pixel,s,ao,lit,mode);
 let e=blueNoiseScalar(cell,sp.size.w%8u);
 // An estimate is told below zero, which the temporal pass reads (\`estimated\`).
 var out=SpIntegrated(vec4f(spStored(diffuse,e),spStoredMoving(max(moving,0.004))),0u,0u,select(0.0,-1.0,picked.estimated));
 if(mode==SP_TILE_SIMPLE){out.rough=spPacked(diffuse*INVERSE_PI,e);}
 else{out.rough=spPacked(spRoughSpecular(pixel,s,picked,diffuse,vec4f(sky.xyz,ao),s.hair&&mode>=SP_TILE_COMPLETE),e);}
 if(withBack){out.back=spPacked(spPickedIrradiance(picked,-s.N,1.0),e);}
 return out;
}`

/** What the probes give a lit pixel: its diffuse light, its rough specular and, where asked, its back. */
const integrateEntry = (at: IntegrateBindings) => SP_PROBES_READ + spIntegrateFn(at)

/**
 * THE INTEGRATION: each pixel reads its irradiance from the probes round it (`spIntegrate`, which the integration's kernel calls for
 * the pixel of every cell of a tile, `cell` the texel it is written to, whose noise rounds the targets' light, `mode` the mode its tile is integrated in, `SP_DIFFUSE_METHOD`). The probes it reads are the four uniform ones round it (`spInterpolation`, bilinear between their
 * pixels, each by how near its plane the pixel lies), read as they stand: no probe of the four drawn, no jitter of the point it
 * reads them from — draws a history of the pixel's light averaged, and no such history is kept (`temporalWgsl.ts`). What stands
 * in for them is the weights' own continuity (`spPickProbes`): a place weight that is whole at a probe's pixel and none at its
 * neighbours', a corner off the pixel's plane giving way to its tile's adaptive probe at the corner's own place and as the
 * uniform one goes, each set of weights handing the pixel over to the next (the gentler plane's, then the place's alone) as its
 * sum falls (`spHandOver`); and the probes' spatial filter, which makes neighbours on a surface agree. A pixel no probe stands
 * on the plane of has its light estimated (`SpPicked.estimated`, its noise -1): the gentler plane's weights however little they
 * weigh, else the probes on a lit surface by their place alone. Where it read nothing it held nothing and was black at
 * every image a small surface was missed. Only a pixel no probe round it on a lit surface stands for reads nothing (its alpha is
 * zero: the temporal pass shows the last image's light there). The alpha of a pixel that reads probes is the share of the light that moves (`probeMoving` of
 * the probes it reads, by their weights), a four-thousandth at least. The light, the rough specular and the back leave it as the
 * 11-11-10 targets they are written to hold them, and the alpha as an eight-bit one (`SP_STORED`). The probe's light is its nine coefficients, interpolated
 * and evaluated once at the pixel's normal (`irradianceShader`), or its octahedral irradiance map, read bilinearly at it; it is the pixel's diffuse light
 * once it is put under the probes' extra ambient occlusion, the near occlusion where it is applied during the integration, and the material's (`spDiffuse`): by the
 * method the setting names (`spDiffuseMethod`), the irradiance of the probes, or, in a mode that samples (not the simple one), the pixel's BRDF sampled over their radiance, or, where every pixel is
 * integrated at once, the numerical integral. The same
 * probes give the pixel's rough specular (`spRoughSpecular`, under the open sky `sky` the pixel has, narrowed to the occlusion of the diffuse light `ao`; the diffuse light over pi in the simple mode: the
 * tiles whose pixels need no rough specular skip its samples) and, where asked, the irradiance at its back, \`-N\`, of a thin sheet
 * that transmits light.
 */
export const spIntegrate = (at: IntegrateBindings) =>
  wgslBlock(
    `spIntegrate(${at.pixels}, ${at.header}, ${at.indices}, ${at.moving}, ${at.irradiance}, ${at.gather}, ${at.lobes}, ${at.base}, ${at.emissiveAo}, ${at.extraAo}, ${at.mips}, ${at.bentNormal}, ${at.numerical})`,
    [
      spPickedIrradianceWgsl(at.extraAo),
      roughSpecularWgsl(at.lobes, at.extraAo, at.mips),
      sampledDiffuseWgsl(at.mips),
      ...(at.numerical ? [numericalDiffuseWgsl(at.mips)] : []),
      DISTANT_ILLUMINATION,
      SP_DIFFUSE_METHOD,
      SP_STORED,
      spExtraAoWgsl(at.extraAo),
      BOUNCED_OCCLUSION,
      SURFACE_EMISSIVE_AO_WGSL,
      equalAreaEncode,
    ],
    [integrateDeclarations(at), integrateDiffuse(at), integrateEntry(at)].join('\n'),
  )
