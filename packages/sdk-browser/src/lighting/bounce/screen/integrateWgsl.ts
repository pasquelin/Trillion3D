import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { Frame3, frameAround, intoFrame, outOfFrame } from '../../../../../math/src/wgsl/basis.ts'
import { weightedTonemap, weightedUntonemap } from '../../../../../math/src/wgsl/youngHistory.ts'
import { directionVisibility } from '../../../../../math/src/wgsl/lighting.ts'
import { INVERSE_PI, PI, TWO_PI } from '../../../../../math/src/wgsl/constants.ts'
import { luminance } from '../../../../../math/src/wgsl/color.ts'
import { equalAreaDecode, equalAreaEncode } from '../../../../../math/src/wgsl/octahedral.ts'
import {
  bilinear1,
  bilinear3,
  hammersley16,
  rand3dPcg16,
  sampleSphereEven,
  uniformDiskConcentric,
  visibleGgxHalf,
} from '../../../../../math/src/wgsl/sampling.ts'
import { DIFFUSE_INTEGRAL_METHOD } from '../../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import { irradianceShader } from '../../../../../sdk-core/src/scene/core/irradianceBasis.ts'
import {
  IRRADIANCE_PROBE_SIDE,
  SCREEN_PROBE_CONSTANTS,
} from '../../../../../sdk-core/src/bounce/screenProbeLevels.ts'
import { makeFinite3 } from '../../../../../math/src/wgsl/integer.ts'
import { ditherLight, packLight, unpackLight } from '../../../gpu/core/smallFloatWgsl.ts'
import { PHYSICAL_SURFACE_FLAG } from '../../../materials/surface/physicalLobes.ts'
import { SURFACE_EMISSIVE_AO_WGSL } from '../../../materials/surface/surfaceEmission.ts'
import { LOBE_AXIS_WGSL } from '../../lobeAxisWgsl.ts'
import { BOUNCED_OCCLUSION } from './indirectWgsl.ts'
import { spCoefficientTexel } from './commonWgsl.ts'
import { spWay, spWeights } from './probesWgsl.ts'
import { INTEGRATE_TILE_MODE, INTEGRATE_TILE_MODE_COUNT } from './screenProbeLayout.ts'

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
  /** Whether the probes keep an extra ambient occlusion by normal (`screenProbeExtraAmbientOcclusion`): the alpha of their irradiance, whose harmonics then lie in
   *  the block of the octahedral map's size (`spCoefficientTexel`). */
  extraAo: boolean
  /** Whether the occlusion keeps its bent normal: the diffuse light is then read at the normal turned toward it, as far as the occlusion shuts the sky. */
  bentNormal: boolean
  /** The levels of detail the filtered radiance holds (`probeGather` is one texture of that many levels, the finest with the border); one where the gather holds one level. */
  mips: number
  /** Whether the integral method is the numerical one (`screenProbeDiffuseIntegralMethod` 2): the integration then holds its branch, which only the integration of every pixel at once (`SP_TILE_EVERY`) runs. */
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
/** A corner whose weight falls under the minimum takes the best adaptive probe of its tile where one is better. */
fn spAdaptiveCorner(tile:vec2u,pixel:vec2u,s:SpSurface,depth:f32,weight:f32)->SpBest{
 var best=SpBest(tile,vec2f(weight,0.0),false);
 let at=tile.y*sp.grid.x+tile.x;
 var listed=header[at];
 while(listed!=0u){
  let rank=firstTrailingBit(listed);
  listed&=listed-1u;
  let number=indices[at*SP_SAMPLES+rank];
  if(number>=sp.grid.w){continue;}
  let probeIndex=sp.counts.y+number;
  let place=spAtlasOf(probeIndex);
  let word=probePixels[probeIndex];
  let found=spAdaptiveWeight(pixel,s.P,s.N,depth,s.foliage,vec2u(word&0xffffu,word>>16u),spReadProbe(place).P);
  if(found.x>best.weight.x){best=SpBest(place,found,true);}
 }
 return best;
}
fn spPickProbes(pixel:vec2u,offset:vec2f,s:SpSurface,depth:f32)->SpPicked{
 let found=spInterpolation(pixel,offset,s.P,s.N,depth,s.foliage);
 var weights=found.w;
 var fallback=found.fallback;
 var atlas=array<vec2u,4>(found.tile,found.tile+vec2u(1u,0u),found.tile+vec2u(0u,1u),found.tile+vec2u(1u,1u));
 for(var corner=0u;corner<4u;corner++){
  atlas[corner]=min(atlas[corner],sp.grid.xy-vec2u(1u));
  if(weights[corner]>=SP_MIN_WEIGHT){continue;}
  let best=spAdaptiveCorner(atlas[corner],pixel,s,depth,weights[corner]);
  if(best.found){weights[corner]=best.weight.x;fallback[corner]=best.weight.y;atlas[corner]=best.place;}
 }
 var valid=dot(weights,vec4f(1.0))>=SP_MIN_WEIGHT;
 if(!valid){
  weights=fallback;
  valid=dot(weights,vec4f(1.0))>=SP_MIN_WEIGHT;
 }
 // THE ONE PROBE THE WEIGHTS REST ON, NOT ON THE PIXEL'S SURFACE AS THE IMAGE SHOWS IT (\`spOnSurfaceOnScreen\`) — a car's wheel under its
 // bumper, half weighed by the plane test for a pixel of its rear face 47 cm in front of it at 47 m, the three other corners on the road —:
 // normalised, it was the pixel's whole light, a probe in the wheel's dark nook for an open face, black at the images the tile's jitter
 // put it there. It is no reading of the pixel: the pixel is estimated from the probes round it, that one left out; read as before where
 // no other round it stands on a lit surface. Any other pixel reads its probes as before, bit for bit.
 var near=found.near;
 let lone=select(4u,spLoneCorner(weights),valid&&!s.foliage);
 if(lone<4u&&!spProbeOnSurface(pixel,s,atlas[lone])){
  var others=near;
  others[lone]=0.0;
  if(dot(others,vec4f(1.0))>0.0){
   valid=false;
   near=others;
   fallback[lone]=0.0;
  }
 }
 if(valid){return SpPicked(atlas,weights/max(dot(weights,vec4f(1.0)),SP_MIN_WEIGHT),true,false);}
 // THE PIXEL NO PROBE STANDS FOR — a small surface the tile's probes and its adaptive samples all missed, or one the adaptive probes'
 // room ran out for —: its light is estimated from the probes nearest its plane, the gentler plane's weights however little they weigh
 // (the nearest plane outweighs the others by far: they fall exponentially with the square of its distance), else, where every probe
 // lies too far off it for them, those on a lit surface by their place alone. Reading none, a pixel that held no history was written
 // zero: black at every image it was missed — a car's rear face black and speckled some images, grey others. Where no probe round it
 // stands on a lit surface it still reads none.
 weights=select(near,fallback,dot(fallback,vec4f(1.0))>=SP_ESTIMATE_LEAST);
 let sum=dot(weights,vec4f(1.0));
 valid=sum>0.0;
 return SpPicked(atlas,select(vec4f(0.0),weights/sum,valid),valid,valid);
}
/** The stochastic interpolation's one probe of the four \`picked\` (valid), drawn by the pixel's blue noise by their weights, weighed whole. */
fn spPickOne(picked:SpPicked,pixel:vec2u)->SpPicked{
 var atlas=picked.atlas;
 var draw=min(blueNoiseScalar(pixel,sp.frames.y),0.99)*dot(picked.weights,vec4f(1.0));
 var one=0u;
 for(var corner=0u;corner<3u;corner++){
  if(draw>=picked.weights[corner]){draw-=picked.weights[corner];one=corner+1u;}else{break;}
 }
 let only=atlas[one];
 return SpPicked(array<vec2u,4>(only,only,only,only),vec4f(1.0,0.0,0.0,0.0),true,picked.estimated);
}`,
)

/** The irradiance of the probes picked at a normal: their nine coefficients blended and evaluated once, or their octahedral maps read. */
const spPickedIrradianceWgsl = (extraAo: boolean) =>
  wgslBlock(
    `SP_PICKED_IRRADIANCE(${extraAo})`,
    [SP_PICKED, bilinear3, spCoefficientTexel(extraAo)],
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
/** The nine coefficients of probe \`atlas\`, each scaled by \`weight\`, added into \`sum\`. */
fn spAddCoefficients(sum:ptr<function,array<vec3f,9>>,atlas:vec2u,weight:f32){
 for(var k=0u;k<9u;k++){
  (*sum)[k]+=textureLoad(probeIrradiance,spCoefficientTexel(atlas,k),0).rgb*weight;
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

/** The `samples` of a pixel's rough specular: four, the reference's count. */
const ROUGH_SAMPLES = 4
/** The `samples` of a pixel's diffuse light where its BRDF is sampled: eight, the reference's count. */
const DIFFUSE_SAMPLES = 8

/**
 * THE MODES OF THE INTEGRATION AND ITS DIFFUSE METHODS, as the integration and the classification of its tiles name them. A tile of pixels is integrated in one of three modes
 * (`INTEGRATE_TILE_MODE`: `SP_TILE_SIMPLE`, `SP_TILE_SAMPLED`, `SP_TILE_COMPLETE`), or, where the tiles are not classified, `SP_TILE_EVERY` runs every branch for every pixel;
 * the classification marks a pixel with one bit of the mode it needs (`SP_TILE_BIT_*`, ored over a tile), and the tile takes the most complete. The program names the
 * integral method it integrates the diffuse light by (`SP_INTEGRAL_METHOD`, `screenProbeDiffuseIntegralMethod`): the probes' preintegrated irradiance, a sampling of the pixel's BRDF (always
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
 * `picked` give along a direction, each one's radiance there, weighed (`spProbeLight`); `spSampleSeed` is the scramble of the Hammersley points a pixel draws its samples by: a hash of the
 * pixel and the image's rank modulo eight.
 */
const probeLightWgsl = (mips: number) =>
  wgslBlock(
    `SP_PROBE_LIGHT(${mips})`,
    [SP_PICKED, bilinear3, equalAreaEncode, rand3dPcg16],
    `const SP_MIP_LEVELS:u32=${mips}u;
const SP_MIP_BORDER:u32=${2 ** (mips - 1)}u;
fn spSampleSeed(pixel:vec2u)->vec2u{return rand3dPcg16(vec3i(vec2i(pixel),i32(sp.size.w%8u))).xy;}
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
const ROUGH_LEVEL_WGSL = `/** The level of detail the cone of one of the samples reads, the nearest (the reference's sampler takes a point filter between the levels): the cone is the
 *  solid angle of a quarter of the sphere's half, its width in texels of the gather the square root of its share of the sphere. */
fn spRoughLevel()->u32{
 let solidAngle=1.0/f32(SP_ROUGH_SAMPLES);
 let cosHalf=1.0-solidAngle/TWO_PI;
 let texels=sqrt(1.0-cosHalf)*f32(sp.counts.w);
 return u32(floor(clamp(log2(texels),0.0,f32(SP_MIP_LEVELS-1u))+0.5));
}
fn spTonemap(c:vec3f)->vec3f{return weightedTonemap(c,1.0);}
fn spUntonemap(c:vec3f)->vec3f{return weightedUntonemap(c,1.0);}`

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
 let seed=spSampleSeed(pixel);
 let level=spRoughLevel();
 var sum=vec3f(0.0);
 for(var i=0u;i<SP_ROUGH_SAMPLES;i++){
  var e=hammersley16(i,SP_ROUGH_SAMPLES,seed);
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
 * an anisotropic lobe (the lobes target, `lobes`), the widths along and across its axis, in the frame of its axis), each by a Hammersley point scrambled by a hash of the pixel and the
 * image's rank modulo eight (the second dimension pulled a tenth toward the middle, away from the grazing normals), turned to the
 * direction a ray leaves the view by (`2 (V·H) H − V`; the point itself, over the whole sphere, for a hair pixel of a complete tile, whose shading is
 * weighed over the sphere when the lighting composes it), and read from the probes the pixel interpolates (`spProbeLight`: each probe's filtered radiance at
 * that direction, bilinear in its octahedron, the border wrapped as an octahedron's, weighed as the diffuse's are; the
 * nearest level the cone of a sample asks, `spRoughLevel`). Where the occlusion is
 * applied during the integration (`screenProbeShortRangeAOApplyDuringIntegration`, off by default), or the probes keep an extra ambient occlusion (`extraAo`),
 * the samples are multiplied by the share of its direction the pixel's open sky leaves (`directionVisibility`: the occlusion's bent normal and amount
 * against the hemisphere); else the lighting applies the occlusion to the rough specular once, after the blend (`screenSpecularOcclusion`). The samples are averaged tonemapped (`light / (1 + luminance)`), so that one bright texel does not flicker the pixel, and the mean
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
      INVERSE_PI,
      visibleGgxHalf,
      directionVisibility,
      LOBE_AXIS_WGSL,
      TWO_PI,
    ],
    [roughSpecularDeclarations(lobes), ROUGH_LEVEL_WGSL, roughSpecularBody(extraAo)].join('\n'),
  )

/** The factor (`distantIlluminationRescale`) that puts the diffuse light of a pixel of albedo `albedo`, integrated over its whole hemisphere, under an occlusion `ao`: the light
 *  left of the first bounce by the occlusion, and that of the bounces after it, which the albedo of the occluders (taken to be the pixel's) lights again, summed over all of them. */
const DISTANT_ILLUMINATION = wgslBlock(
  'DISTANT_ILLUMINATION',
  [],
  `fn irradianceBounce0Rescale(ao:f32)->f32{return ao*(1.0+(1.0-ao)/(2.0*sqrt(sqrt(1.0-ao))));}
fn irradianceBounce1Rescale(ao:f32)->f32{
 return 27.576937094210385*ao*pow(1.0-ao,1.5)*exp(-3.3364392003423804*sqrt(sqrt(ao)));
}
fn distantIlluminationRescale(albedo:vec3f,ao:f32)->vec3f{
 let f0=irradianceBounce0Rescale(min(ao,0.999));
 let f1=irradianceBounce1Rescale(min(ao,0.999));
 let tau=1.0-f1/max(1.0-f0,0.00001);
 return vec3f(f0)+albedo/max(vec3f(1.0)-albedo*tau,vec3f(0.00001))*f1;
}`,
)

/**
 * THE DIFFUSE LIGHT OF A PIXEL WHERE ITS BRDF IS SAMPLED (`spSampledDiffuse`): `DIFFUSE_SAMPLES` directions drawn by the diffuse BRDF (`uniformDiskConcentric` lifted to the cosine-weighted
 * hemisphere round the pixel's normal; the whole sphere, `sampleSphereEven`, for a hair pixel of a complete tile), each by a Hammersley point scrambled as the rough specular's, the
 * radiance of the probes `picked` along each read in the coarsest level of their filtered radiance, the sum scaled by pi over the count: the cosine weight and the BRDF's cancel the
 * density. The caller puts it under the occlusion (`distantIlluminationRescale`).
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
fn spSampledDiffuse(picked:SpPicked,pixel:vec2u,N:vec3f,sphere:bool)->vec3f{
 let seed=spSampleSeed(pixel);
 let frame=frameAround(N);
 var sum=vec3f(0.0);
 for(var i=0u;i<SP_DIFFUSE_SAMPLES;i++){
  let e=hammersley16(i,SP_DIFFUSE_SAMPLES,seed);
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
 * diffuse light —, the sum normalised to two pi over the texels counted. The caller puts it under the occlusion (`distantIlluminationRescale`).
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
@group(0) @binding(${at.emissiveAo}) var emissiveAo:texture_2d<f32>;
const SP_JITTER_PLANE_SCALE:f32=${SCREEN_PROBE_CONSTANTS.jitterPlaneWeightScale};
const SP_PROBES_DISAGREE:f32=0.125;`

/** The offset the pixel reads its probes from. */
const INTEGRATE_JITTER_WGSL = `/** The offset the pixel reads its probes from: the noise's jitter, kept where the jittered pixel is on the pixel's own plane. */
fn spJitterOffset(pixel:vec2u,s:SpSurface,depth:f32)->vec2f{
 if(sp.spatial.z<=0.0){return vec2f(0.0);}
 let width=sp.spatial.z*mix(1.0,0.5,saturate((depth-5.0)/5.0));
 let jitter=(blueNoiseVec2(pixel,sp.frames.y)*2.0-vec2f(1.0))*f32(sp.size.z)*width;
 let jittered=clamp(vec2f(pixel)+jitter,vec2f(0.0),vec2f(sp.size.xy)-vec2f(1.0));
 // The point is at the jittered position itself, at the depth of the texel it falls in, not at the centre of that texel.
 let point=worldAt(jittered+vec2f(0.5),hizOpaqueDepth(vec2i(floor(jittered))));
 let away=abs(dot(point,s.N)-dot(s.P,s.N))/depth;
 return select(vec2f(0.0),jitter,exp2(SP_JITTER_PLANE_SCALE*away*away)>SP_MIN_WEIGHT);
}`

/** The diffuse light of a pixel by the method the setting names. */
const integrateDiffuse = (
  at: IntegrateBindings,
) => `/** The diffuse light of the pixel \`pixel\` (surface \`s\`) that reads the probes \`picked\`, integrated in the mode \`mode\` by its method (\`spDiffuseMethod\`): the irradiance of the probes at the direction \`lit\` (its normal) under the occlusion \`ao\` (the extra ambient occlusion
 *  and, where the short-range occlusion is applied during the integration, the least of it and that), put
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
  light=spSampledDiffuse(picked,pixel,s.N,s.hair&&mode>=SP_TILE_COMPLETE)*distantIlluminationRescale(albedo,ao);
 }${
   at.numerical
     ? `else if(method==SP_METHOD_NUMERICAL&&mode==SP_TILE_EVERY){
  light=spNumericalDiffuse(picked,s)*distantIlluminationRescale(albedo,ao);
 }`
     : ''
 }
 if(spFlag(SP_FLAG_MATERIAL_AO)){light*=bouncedOcclusion(albedo,surfaceEmissiveAo(at,textureLoad(sceneFlags,at,0).r).a);}
 return light;
}`

/** What the probes give a lit pixel: its diffuse light, its rough specular and, where asked, its back. */
const integrateEntry = (
  at: IntegrateBindings,
) => `/** What the probes give a lit pixel: its diffuse light in \`light.rgb\` and the share of it that moves in \`light.a\` (zero where no probe weighs), its rough specular and its back,
 *  the relative deviation of the four probes it reads (\`noise\`, \`spProbesSpread\`; -1 where they only estimate its light, \`SpPicked.estimated\`), and whether one of them
 *  may lie behind a step of its surface (\`behind\`, \`spBehindCorners\`): the integration lists the pixel for the walk's pass, which integrates it again where the way leaves one out. */
struct SpIntegrated{light:vec4f,rough:u32,back:u32,noise:f32,behind:bool,}
/** The probes a pixel reads (\`spPickProbes\`) and the four's spread along its normal (\`spProbesSpread\`; none where none weighs). */
struct SpPick{picked:SpPicked,spread:vec2f,}
/** The probes a pixel reads after the way's walk (\`spWalkBehind\`), and whether the walk left one out: else the integration's light stands. */
struct SpWalked{read:SpPick,left:bool,}
/** The luminance of the light probe \`atlas\` gives along the normal \`N\`: its octahedral irradiance's texel there, or its constant harmonic. */
fn spProbeLuminance(atlas:vec2u,N:vec3f)->f32{
 if(spFlag(SP_FLAG_OCTAHEDRAL)){
  let border=SP_OCT_SIDE+2u;
  return luminance(textureLoad(probeIrradiance,vec2i(floor(vec2f(atlas*border)+equalAreaEncode(N)*f32(SP_OCT_SIDE)+vec2f(1.0))),0).rgb);
 }
 return luminance(textureLoad(probeIrradiance,spCoefficientTexel(atlas,0u),0).rgb);
}
/** The luminance of the four probes \`picked\` along the normal \`N\` (\`spProbeLuminance\`), by their weights: its mean and its variance —
 *  what one probe drawn of them makes of an image, or their weights moved by the jitter. */
fn spProbesSpread(picked:SpPicked,N:vec3f)->vec2f{
 var places=picked.atlas;
 var y=vec4f(0.0);
 for(var corner=0u;corner<4u;corner++){
  if(picked.weights[corner]>0.0){y[corner]=spProbeLuminance(places[corner],N);}
 }
 let mean=dot(picked.weights,y);
 return vec2f(mean,max(dot(picked.weights,y*y)-mean*mean,0.0));
}
/** Whether a pixel reads the four probes \`picked\` where the stochastic interpolation would draw one: where the fast update cuts
 *  its history (the share of the four's rays that move, by their weights, past the fifth the fast update takes for nothing) and the four
 *  disagree (their luminance along the normal spread past \`SP_PROBES_DISAGREE\` of its mean, by their weights: \`spread\`, \`spProbesSpread\`). */
fn spReadsFour(picked:SpPicked,spread:vec2f)->bool{
 var places=picked.atlas;
 var moving=0.0;
 for(var corner=0u;corner<4u;corner++){
  if(picked.weights[corner]>0.0){moving+=probeMoving[spIndexOf(places[corner])]*picked.weights[corner];}
 }
 if(sp.motion.z<=0.0||saturate(moving*sp.motion.y)<=0.2){return false;}
 return spDisagree(spread);
}
/** Whether the probes a pixel reads disagree: their luminance along its normal spread past \`SP_PROBES_DISAGREE\` of its mean (\`spread\`, \`spProbesSpread\`). */
fn spDisagree(spread:vec2f)->bool{return spread.y>spread.x*spread.x*SP_PROBES_DISAGREE*SP_PROBES_DISAGREE;}
/** The probes the pixel \`pixel\` (\`s\`) reads, from the point the jitter moves it to (\`spPickProbes\`), and the four's spread along its normal. */
fn spPickRead(pixel:vec2u,s:SpSurface)->SpPick{
 let depth=spDepthOf(s.P);
 let picked=spPickProbes(pixel,spJitterOffset(pixel,s,depth),s,depth);
 if(!picked.valid){return SpPick(picked,vec2f(0.0));}
 return SpPick(picked,spProbesSpread(picked,s.N));
}
/**
 * THE PROBES THAT MAY LIE BEHIND A STEP AMONG PROBES THAT DISAGREE (#1598): a bit for each corner of the probes \`read\` the pixel \`pixel\`
 * (\`s\`) reads that the way's walk is to test (\`spLeaveBehind\`) — a car's wheel under its bumper beside the probe of its rear face —, none
 * where they agree (\`spDisagree\`: probes that agree give the pixel the same light behind a step or not), only estimate it, or the pixel is a
 * sheet's. A probe is tested where it holds more than \`SP_LONE_REST\` of the weights and the others more than that without it: one holding
 * less makes no light, and a pixel resting on one probe is the lone one's case (\`spPickProbes\`). It may lie behind a step only off both
 * the pixel's shading plane and the image's own (\`spWayCanFail\`, \`spDepthNormal\`, made once for the pixel, the first time a probe lies
 * off its shading plane): a probe on the surface the depth shows, which a relief map's normal alone put off the plane, is on it. No way is
 * walked here: the integration reads these gates alone and lists the pixel where one is set, the walk's pass walks.
 */
fn spBehindCorners(read:SpPick,pixel:vec2u,s:SpSurface)->u32{
 let picked=read.picked;
 if(!picked.valid||picked.estimated||s.foliage||!spDisagree(read.spread)){return 0u;}
 var places=picked.atlas;
 let weights=picked.weights;
 var seen=vec3f(0.0);
 var corners=0u;
 for(var corner=0u;corner<4u;corner++){
  let w=weights[corner];
  if(!(w>SP_LONE_REST)||!(dot(weights,vec4f(1.0))-w>SP_LONE_REST)){continue;}
  let word=probePixels[spIndexOf(places[corner])];
  let Q=spReadProbe(places[corner]).P;
  let way=spWayTo(pixel,s.P,s.z,vec2u(word&0xffffu,word>>16u));
  if(!spWayCanFail(way,s.P,s.N,Q)){continue;}
  if(!(dot(seen,seen)>0.0)){seen=spDepthNormal(pixel,s.P,s.z,s.N);}
  if(spWayCanFail(way,s.P,seen,Q)){corners|=1u<<corner;}
 }
 return corners;
}
/**
 * THE PROBES BEHIND A STEP LEFT OUT (#1598): of the probes \`picked\` the pixel \`pixel\` (\`s\`) reads, those of the corners \`corners\`
 * (\`spBehindCorners\`) behind a step of the image's surface from it (\`spOnSurfaceOnScreen\`), and the others normalised again; \`picked\`
 * itself where none is. A corner is walked while the others hold more than \`SP_LONE_REST\` without it, those left out before it counted
 * out: the leave-behind of a pixel as one pass made it, the gates read before the walks.
 */
fn spLeaveBehind(picked:SpPicked,pixel:vec2u,s:SpSurface,corners:u32)->SpPicked{
 var places=picked.atlas;
 var weights=picked.weights;
 var left=false;
 for(var corner=0u;corner<4u;corner++){
  let w=weights[corner];
  if((corners&(1u<<corner))==0u||!(dot(weights,vec4f(1.0))-w>SP_LONE_REST)){continue;}
  let word=probePixels[spIndexOf(places[corner])];
  if(!spOnSurfaceOnScreen(pixel,s.P,s.N,s.z,vec2u(word&0xffffu,word>>16u),spReadProbe(places[corner]).P)){
   weights[corner]=0.0;
   left=true;
  }
 }
 if(!left){return picked;}
 return SpPicked(places,weights/dot(weights,vec4f(1.0)),picked.valid,picked.estimated);
}
/** The probes the pixel \`pixel\` (\`s\`) reads with those behind a step left out (\`spBehindCorners\`, \`spLeaveBehind\`) and their spread measured
 *  again, for the walk's pass (\`integrateBehind\`): \`left\` where it left one out, else the probes as the integration read them. */
fn spWalkBehind(pixel:vec2u,s:SpSurface)->SpWalked{
 let read=spPickRead(pixel,s);
 let corners=spBehindCorners(read,pixel,s);
 if(corners==0u){return SpWalked(read,false);}
 let kept=spLeaveBehind(read.picked,pixel,s,corners);
 if(!any(kept.weights!=read.picked.weights)){return SpWalked(read,false);}
 return SpWalked(SpPick(kept,spProbesSpread(kept,s.N)),true);
}
/** What the probes \`read\` give the pixel \`pixel\` (\`s\`) of the cell \`cell\` in the mode \`mode\` (\`spIntegrate\`), whichever pass picked them. */
fn spIntegratePicked(read:SpPick,pixel:vec2u,cell:vec2u,s:SpSurface,mode:u32,withBack:bool,sky:vec4f)->SpIntegrated{
 var picked=read.picked;
 // The stochastic interpolation draws one probe of the four, which the history averages over its images; where the fast update cuts the
 // history and the four disagree the draw's noise would show at a half — a speckle of dark and light probes along every border under a
 // moving car —: there the four are read.
 // The four's spread is the noise of what the pixel reads, which the temporal pass weighs a change of its light against.
 let spread=read.spread;
 if(spFlag(SP_FLAG_STOCHASTIC)&&!spReadsFour(picked,spread)){picked=spPickOne(picked,pixel);}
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
 // An estimate's noise is none measured: below zero, which the temporal pass reads as an estimate (\`estimated\`).
 var out=SpIntegrated(vec4f(spStored(diffuse,e),spStoredMoving(max(moving,0.004))),0u,0u,select(sqrt(spread.y)/max(spread.x,1e-6),-1.0,picked.estimated),false);
 if(mode==SP_TILE_SIMPLE){out.rough=spPacked(diffuse*INVERSE_PI,e);}
 else{out.rough=spPacked(spRoughSpecular(pixel,s,picked,diffuse,vec4f(sky.xyz,ao),s.hair&&mode>=SP_TILE_COMPLETE),e);}
 if(withBack){out.back=spPacked(spPickedIrradiance(picked,-s.N,1.0),e);}
 return out;
}
fn spIntegrate(pixel:vec2u,cell:vec2u,s:SpSurface,mode:u32,withBack:bool,sky:vec4f)->SpIntegrated{
 let read=spPickRead(pixel,s);
 if(!read.picked.valid){return SpIntegrated(vec4f(0.0),0u,0u,0.0,false);}
 // Where a probe it reads may lie behind a step of its surface the pixel is listed (\`behind\`): the walk's pass walks the way to it and
 // integrates the pixel again where it leaves one out (\`spWalkBehind\`) — beside the probe of a van's rear face, its wheel's under the
 // bumper made the face dark by its share. The walk is kept out of this kernel: in it, it cost the integration of every tile about half a
 // millisecond an image where it ran for few pixels.
 let listed=spBehindCorners(read,pixel,s)!=0u;
 var out=spIntegratePicked(read,pixel,cell,s,mode,withBack,sky);
 out.behind=listed;
 return out;
}`

/**
 * THE INTEGRATION: each pixel reads its irradiance from the probes round it (`spIntegrate`, which the integration's kernel calls for
 * the pixel of every cell of a tile, `cell` the texel it is written to, whose noise rounds the targets' light, `mode` the mode its tile is integrated in, `SP_DIFFUSE_METHOD`). The probes it reads are the four uniform ones of the tile round it (`spInterpolation`, bilinear in the tile,
 * each by how near its plane the pixel lies), the point it reads them from moved by a jitter of a tile's side (the blue noise of the
 * pixel and the frame, `jitterWidth`, halved from five to ten units of depth; kept only where the jittered pixel lies on the
 * pixel's own plane): the probes' footprints blur into each other where the surface is continuous, never across an edge. A corner
 * whose weight falls under the minimum takes the best adaptive probe of its tile (`spAdaptiveWeight`) where one is better; the
 * weights are then normalised, those of a gentler plane where the first leave none. A pixel both leave bare — no probe stands on its
 * plane — has its light estimated (`SpPicked.estimated`, its noise -1): the gentler plane's weights however little they weigh, else
 * the probes on a lit surface by their place alone; the temporal pass shows the estimate where the pixel holds no history and leans
 * on a history where it holds one. Where it read nothing it held nothing and was black at every image a small surface was missed.
 * Only a pixel no probe round it on a lit surface stands for reads nothing (its alpha is zero: the temporal pass leans on its
 * history). With the stochastic interpolation one probe of the four is drawn by
 * the pixel's blue noise, weighed whole (`spPickOne`), the history averaging the draws over its images; where the fast update cuts that
 * history and the four disagree (`spReadsFour`: their luminance along the normal, `spProbeLuminance`, spread past an eighth of its mean)
 * the four are read: drawn there, a pixel between the dark probes under a moving car and the lit ones round it showed either, at a half. The
 * four's luminance along the normal is read at every pixel (`spProbesSpread`): their relative deviation is the noise of what the pixel reads,
 * left beside its light for the temporal pass (`noise`). The alpha of a pixel that reads probes is the share of the light that moves (`probeMoving` of
 * the probes it reads, by their weights), a four-thousandth at least. The light, the rough specular and the back leave it as the
 * 11-11-10 targets they are written to hold them, and the alpha as an eight-bit one (`SP_STORED`). The probe's light is its nine coefficients, interpolated
 * and evaluated once at the pixel's normal (`irradianceShader`), or its octahedral irradiance map, read bilinearly at it; it is the pixel's diffuse light
 * once it is put under the probes' extra ambient occlusion, the short-range occlusion where it is applied during the integration, and the material's (`spDiffuse`): by the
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
      luminance,
      equalAreaEncode,
    ],
    [
      integrateDeclarations(at),
      INTEGRATE_JITTER_WGSL,
      integrateDiffuse(at),
      integrateEntry(at),
    ].join('\n'),
  )
