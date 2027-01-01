import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../math/src/wgsl/consts.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { INVERSE_PI } from '../../../../math/src/wgsl/constants.ts'
import { SURFACE_WORDS } from '../../materials/surface/surfaceOutputs.ts'
import { SURFACE_F0_WGSL, specularOfFlags } from '../../materials/surface/surfaceSpecular.ts'
import { PIXEL_MODEL, pixelModelOf } from '../../materials/surface/pixelModel.ts'
import { SUBSURFACE_FLAG } from '../../materials/surface/subsurface.ts'
import { LOBE_PACK_WGSL, PHYSICAL_SURFACE_FLAG } from '../../materials/surface/physicalLobes.ts'
import { SHADING_ENERGY_SIZE } from '../../../../sdk-core/src/lighting/shadingEnergy.ts'
import { sheenLtcAlbedoAlongNormal } from '../sheenLtcWgsl.ts'
import { sheenFuzzRoughness } from '../direct/sheenLobeWgsl.ts'
import { slabF90 } from '../../../../math/src/wgsl/lighting.ts'
import { packLight, unpackLight } from '../../gpu/core/smallFloatWgsl.ts'
import {
  lightAtlasScalar,
  lightLoad,
  lightStoreDeps,
  lightTexelPlain,
  WORD_LIGHT_FORMAT,
  type LightAtlasFormat,
} from '../../gpu/core/lightAtlasFormat.ts'
import { workgroupSumLoop } from '../../gpu/core/workgroupSumWgsl.ts'
import { IMPRINT_WORDS } from '../../../../sdk-core/src/lighting/surfaceAtlas/imprintRecords.ts'
import { IMPRINT_LIGHT_WGSL } from './lighting/combineWgsl.ts'
import { DIRECT_LIGHT_WGSL } from '../direct/lightWgsl.ts'
import { SHADOW_FACTOR_ATLAS_WGSL } from './lighting/shadowMaskWgsl.ts'
import {
  IMPRINT_NORMAL_WGSL,
  lightReaderOf,
  surfaceAtlasRecordsWgsl,
  SURFACE_TABLE_WORDS_WGSL,
  surfaceAtlasSampleWgsl,
} from './sampleWgsl.ts'
import { indirectWordsWgsl } from './indirectWords.ts'
import { lightWordsOf } from '../../gpu/core/lightWords.ts'
import { CAPTURE_PARAMS, INVALID_DEPTH_WORD, PAGE_FLAGS, TABLE_AT, TILE } from './layout.ts'

/**
 * THE KERNELS OF A CAPTURE, each over the tiles of 8 × 8 texels of the pages it works on: a
 * workgroup is one tile of one page — the tile list names it, `tile | page << 8` —, a thread one texel
 * of it, the page's entry (`PAGE_ENTRY_WORDS`) saying where it is in the capture atlas and in the atlas.
 *
 * Two run before the image's tables go up, and so read the imprints as they were (`copy.ts`):
 *
 * - `resample` fills a page that takes the texels of another imprint (or of its own finer level) instead of
 *   being drawn: each texel is read from the atlas where the imprint the page copies has it, bilinearly
 *   over the texels that hold a surface — a copy of a mirrored imprint read mirrored —, and written as the
 *   resolve writes it;
 * - `resampleLighting` carries the light a page's imprint held into the page's texels of the capture atlas
 *   (`PAGE_FLAGS.resampleLighting`: the imprint had pages before the image): each texel reads the imprint's
 *   finest page that holds it, bilinearly, the direct light and, with the radiosity, the indirect, and the
 *   tile the mean of the radiosity's accumulation over its texels and the tile's factors of the direct light's shadows —
 *   the bits of the lights the tile saw uniformly, kept only where every texel of the tile keeps them (the words
 *   ANDed over its texels, a texel that holds no sample giving none) — into the capture atlas's factor atlas; nothing
 *   for an imprint that held no page.
 *
 * Then, after the raster and the shading:
 *
 * - `resolve` makes the imprint's encodings of the surfaces the classes shaded (`shade.ts`): the
 *   albedo as the square root of the diffuse colour — the base colour less what is metal, with the
 *   share of the specular a fully rough surface shows added —, the imprint-space normal's first two
 *   components, the emission multiplied by the pre-exposure the light is kept at, the validity of the
 *   texel — a surface was drawn there — in the normal's last channel;
 * - `copy` writes the capture atlas's pages into the atlas, a dispatch for each layer, in the order the depth, the albedo, the normal
 *   and the emission: the depth as the imprint's — one minus the raster's, 1 for a texel with no surface —, the albedo and the normal as
 *   captured, the emission; a page that dilates (`PAGE_FLAGS.dilate`) gives a texel with no surface the mean of the
 *   texels of its page around it that have one, by one texel (`finalTexel`, the texel a page ends
 *   as). In the compressed atlas it writes the depth alone: the other three layers are blocks, which
 *   the encoders of `compressWgsl.ts` make from the same texels;
 * - `lights` writes the light the pages start with into the atlas: where the light is resampled
 *   (`surfaceAtlasResampleLighting`), the direct and indirect light and the accumulation `resampleLighting`
 *   left, and as final light the captured albedo over π times their sum plus the captured emission; none
 *   where it is not; the tile's factors are copied from the capture atlas's factor atlas where the light is resampled, else
 *   they are none.
 *
 * The resample kernels read the atlas through the read library, whose emission layer is a float
 * texture where the atlas is compressed: they have a program for each (`RESAMPLE_WGSL`,
 * `RESAMPLE_COMPRESSED_WGSL`, …), as the copy has (`COPY_WGSL`, `COPY_COMPRESSED_WGSL`).
 */

export const CAPTURE_COMMON = wgslBlock(
  'SURFACE_ATLAS_CAPTURE_WGSL',
  [],
  `${CAPTURE_PARAMS.wgsl}
${wgslConsts({
  CAPTURE_TILE: TILE,
  FLAG_COPY: PAGE_FLAGS.copy,
  FLAG_FLIPPED: PAGE_FLAGS.flipped,
  FLAG_DILATE: PAGE_FLAGS.dilate,
  FLAG_RESAMPLE_LIGHTING: PAGE_FLAGS.resampleLighting,
  FLAG_DEFORMS: PAGE_FLAGS.deforms,
  IMPRINT_WORDS,
  AT_IMPRINTS_AT: TABLE_AT.imprintsAt,
  INVALID_DEPTH: INVALID_DEPTH_WORD,
})}
@group(0) @binding(0) var<uniform> params:CaptureParams;
@group(0) @binding(1) var<storage,read> pageList:array<vec4u>;
@group(0) @binding(2) var<storage,read> tileList:array<u32>;
/** The tile \`slot\` of the list a kernel works on: its page, that page's entry and the texel of the
 *  capture atlas and of the page the texel \`lane\` of the tile is. */
struct Work{valid:bool,page:u32,rect:vec4u,info:vec4u,uv:vec4f,copy:u32,flags:u32,capture:vec2u,local:vec2u}
fn workAt(slot:u32,lane:vec2u)->Work{
 var w:Work;
 w.valid=slot<params.tiles;
 if(!w.valid){return w;}
 let packed=tileList[params.tileBase+slot];
 w.page=packed>>8u;
 let tile=vec2u(packed&15u,(packed>>4u)&15u);
 w.rect=pageList[w.page*4u];
 w.info=pageList[w.page*4u+1u];
 w.uv=bitcast<vec4f>(pageList[w.page*4u+2u]);
 w.copy=pageList[w.page*4u+3u].x;
 w.flags=w.info.w;
 w.local=tile*CAPTURE_TILE+lane;
 w.capture=w.rect.xy+w.local;
 return w;
}
/** The tile a workgroup works on, in a dispatch in rows, and the texel a thread is. */
fn work(group:vec3u,n:vec3u,lane:vec3u)->Work{return workAt(group.x+group.y*n.x,lane.xy);}
`,
)

/** The reflectance of the clear coat's own lobe at normal incidence and at grazing angles: a dielectric's. */
const HAZE_F0 = 0.04
const HAZE_F90 = 1

const ENTRY = (name: string, body: string) => `
@compute @workgroup_size(${TILE},${TILE})
fn ${name}(@builtin(workgroup_id) group:vec3u,@builtin(num_workgroups) n:vec3u,@builtin(local_invocation_id) lane:vec3u){
 let w=work(group,n,lane);
 if(!w.valid){return;}
${body}}
`

/** The kernel that makes the imprint's encodings of what the classes shaded. Bindings 3 to 9: the tables,
 *  the identifiers, the surfaces' colours (base and metalness, normal and roughness, emission, the thin
 *  sheets' transmission colour), the albedo, the normal and the emission written, the surfaces' words
 *  (their flags, which hold the specular), their lobes (the clear coat's weight and roughness) and the energy table's
 *  column along the normal. */
export const RESOLVE_WGSL = wgslProgram(
  `@group(0) @binding(3) var<storage,read> surfaceTables:array<u32>;
@group(0) @binding(4) var capIds:texture_2d<u32>;
@group(0) @binding(5) var capColours:texture_2d_array<f32>;
@group(0) @binding(6) var outAlbedo:texture_storage_2d<rgba8unorm,write>;
@group(0) @binding(7) var outNormal:texture_storage_2d<rgba8unorm,write>;
@group(0) @binding(8) var outEmissive:texture_storage_2d<r32uint,write>;
@group(0) @binding(9) var capWords:texture_2d_array<u32>;
@group(0) @binding(10) var capLobes:texture_2d<u32>;
@group(0) @binding(11) var<storage,read> energyAlongNormal:array<vec2f>;
const HAZE_F0:f32=${wgslF32(HAZE_F0)};
const HAZE_F90:f32=${wgslF32(HAZE_F90)};
const ENERGY_ROWS:f32=${SHADING_ENERGY_SIZE}.0;
/** The energy table read along the normal (view cosine 1, the last column, which the clamped sampler takes whole): the
 *  directional albedo of a GGX lobe of roughness r under a Fresnel of one in x, the share weighted by the Fresnel's fifth power in y,
 *  blended between the two rows around r. */
fn energyAlongNormalAt(roughness:f32)->vec2f{
 let row=clamp(roughness*ENERGY_ROWS-0.5,0.0,ENERGY_ROWS-1.0);
 let low=u32(floor(row));
 return mix(energyAlongNormal[low],energyAlongNormal[min(low+1u,u32(ENERGY_ROWS)-1u)],row-floor(row));
}
/** What a GGX lobe of reflectances \`f0\` and \`f90\` and roughness \`roughness\` sends back of the light of every direction, seen along its
 *  normal as the imprint is: its directional albedo under the Fresnel's two terms, with the energy its single scattering misses
 *  restored. */
fn lobeEnergy(f0:vec3f,f90:vec3f,roughness:f32)->vec3f{
 let e=energyAlongNormalAt(roughness);
 let restored=vec3f(1.0)+f0*((1.0-e.x)/e.x);
 return restored*(e.x*f0+e.y*(f90-f0));
}
/** What the clear coat of a surface sends back, seen along its normal: the lobe of a dielectric (reflectance HAZE_F0 to HAZE_F90) at
 *  the coat's roughness. */
fn coatEnergy(roughness:f32)->f32{return lobeEnergy(vec3f(HAZE_F0),vec3f(HAZE_F90),roughness).x;}
/** The coat of a lobes texel, as a BSDF holds it packed: its weight to seven bits, its roughness to eight and no less than a thousandth. */
struct Coat{weight:f32,energy:f32}
fn coatOf(texel:vec4u)->Coat{
 let weight=floor(saturate(unpack2x16unorm(texel.z).y)*127.0)/127.0;
 let roughness=clamp(floor(saturate(bitcast<f32>(texel.w))*255.0)/255.0,0.001,1.0);
 return Coat(weight,coatEnergy(roughness));
}
/** What a slab one metre thick lets through, per channel, of a surface that transmits \`colour\`: the colour sets its mean free path
 *  (the extinction that gives it over a metre), and the slab is read over a metre again. Extinction holds a floor of a millionth. */
fn slabTransmittance(colour:vec3f)->vec3f{
 let extinction=-log(clamp(colour,vec3f(1e-12),vec3f(1.0)));
 let freePath=vec3f(1.0)/max(vec3f(1e-12),extinction);
 return exp(-max(vec3f(1e-6),vec3f(1.0)/max(vec3f(1e-12),freePath)));
}
/** The first two axes of imprint \`imprint\` in the world. */
fn imprintAxes(imprint:u32)->mat2x3f{
 let b=surfaceTables[AT_IMPRINTS_AT]+imprint*IMPRINT_WORDS;
 return mat2x3f(vec3f(scF(b+4u),scF(b+5u),scF(b+6u)),vec3f(scF(b+8u),scF(b+9u),scF(b+10u)));
}
${ENTRY(
  'resolvePages',
  ` let p=vec2i(w.capture);
 // A texel with no surface keeps what the capture's clear left (\`imprintClearSurfaces\`): no albedo, the normal facing the imprint, no emission.
 if(textureLoad(capIds,p,0).x!=0u){
  let base=textureLoad(capColours,p,0,0);
  let surface=textureLoad(capColours,p,1,0);
  let emission=textureLoad(capColours,p,2,0);
  let thin=textureLoad(capColours,p,3,0);
  let color=base.xyz;let metal=base.w;
  // The diffuse colour of the surface made fully rough, lit and seen along its normal, as the imprint sums its layers: the base colour less
  // its metal, the specular lobe not taken from it (the shading's energy preservation is off, as in a project whose material buffer is the blendable one), plus the specular lobe —
  // the energy table's lobe of roughness one along the normal (\`lobeEnergy\`), the energy its single scattering misses restored, the
  // reflectance at grazing angles occluded under 2% of reflectance at normal incidence (a dielectric's 0.08 times the surface's specular, the
  // base colour of a metal) —, plus the colour a subsurface surface or a thin double-sided sheet transmits (nothing for
  // any other surface: the skin, the profile and the eye hold other data in that layer), as the slab of its mean free path lets light through.
  let flags=textureLoad(capWords,p,${SURFACE_WORDS.flags},0).x;
  surfaceSpecular=specularOfFlags(flags);
  // A cloth's fuzz takes the place of its specular lobe by its amount: the lobe's reflectance at normal incidence is scaled down by it.
  let physical=(flags&${PHYSICAL_SURFACE_FLAG}u)!=0u;
  let texel=textureLoad(capLobes,p,0);
  let cloth=physical&&lobeIsCloth(texel);
  let f0=surfaceF0(color,metal)*(1.0-select(0.0,packedCloth(texel),cloth));
  let f90=vec3f(slabF90(f0));
  let lobe=lobeEnergy(f0,f90,1.0);
  // A clear coat over the surface, seen along its normal as the imprint is, the transmittance of its medium one there: the coat's own
  // lobe adds its energy, and the specular and the diffuse colour under it keep what it lets through (one minus that energy, by the coat's
  // weight). A cloth's texel holds its fuzz, not a coat: the fuzz is a lobe over the surface, of roughness half way between the
  // surface's and one, floored; the imprint sees it along its normal, so it sends back the albedo of that lobe there (\`sheenLtcAlbedoAlongNormal\`)
  // by its amount, keeping that much less of every lobe under it, and its colour times that is added to the diffuse colour.
  var layers=1.0;var haze=0.0;var fuzzKeep=1.0;var fuzzAdded=vec3f(0.0);
  if(cloth){
   let amount=packedCloth(texel);
   let fuzzAlbedo=sheenLtcAlbedoAlongNormal(sheenFuzzRoughness(surface.w));
   fuzzKeep=mix(1.0,1.0-fuzzAlbedo,amount);
   fuzzAdded=packedFuzz(texel)*fuzzAlbedo*amount;
  }else if(physical){
   let coat=coatOf(texel);
   layers=mix(1.0,saturate(1.0-coat.energy),coat.weight);
   haze=coat.weight*coat.energy;
   // The share the coat's own lobe lets through takes the place of the surface's by the coat's weight.
  }
  // A pane's lit layer covers its share of the texel (\`layerCover\`, 1 for an opaque surface, the emission's fourth channel); its specular lobe is whole, the mirror of a glass being no less for what it lets through.
  var diffuse=(color-color*metal)*emission.w*layers+lobe*layers+haze;
  if((flags&${SUBSURFACE_FLAG}u)!=0u){
   let transmitted=slabTransmittance(thin.xyz);
   diffuse+=select(transmitted*INVERSE_PI,transmitted,pixelModelOf(flags)==${PIXEL_MODEL.subsurface}u);
  }
  diffuse=diffuse*fuzzKeep+fuzzAdded;
  // The normal in the imprint's frame, made unit first: a normal that is not a number faces the imprint.
  var xy=vec2f(0.0);
  if(all(abs(surface.xyz)<vec3f(1e30))){
   let axes=imprintAxes(w.info.z);
   let n=normalize(surface.xyz);
   xy=vec2f(dot(n,axes[0]),dot(n,axes[1]));
  }
  textureStore(outAlbedo,p,vec4f(sqrt(max(diffuse,vec3f(0.0))),1.0));
  textureStore(outNormal,p,vec4f(xy*0.5+vec2f(0.5),0.0,1.0));
  textureStore(outEmissive,p,vec4u(packLight(emission.xyz*params.preExposure),0u,0u,0u));
 }
`,
)}`,
  [
    CAPTURE_COMMON,
    SURFACE_TABLE_WORDS_WGSL,
    packLight,
    specularOfFlags,
    SURFACE_F0_WGSL,
    LOBE_PACK_WGSL,
    pixelModelOf,
    sheenLtcAlbedoAlongNormal,
    sheenFuzzRoughness,
    slabF90,
    INVERSE_PI,
  ],
)

/** The kernel that fills the pages that take another imprint's texels, for an atlas `compressed` or not and
 *  its light stored in `light`. Bindings 3 to 10 are the read library's (`surfaceAtlasSampleWgsl(0, 3, …)`: the tables and the
 *  atlas's layers), 11 to 14 the capture atlas's albedo, normal, emission and depth, written. */
export const resampleProgramOf = (compressed: boolean, light: LightAtlasFormat) =>
  wgslProgram(
    `@group(0) @binding(11) var outAlbedo:texture_storage_2d<rgba8unorm,write>;
@group(0) @binding(12) var outNormal:texture_storage_2d<rgba8unorm,write>;
@group(0) @binding(13) var outEmissive:texture_storage_2d<r32uint,write>;
@group(0) @binding(14) var outDepth:texture_storage_2d<r32float,write>;
${ENTRY(
  'resamplePages',
  ` let p=vec2i(w.capture);
 let size=vec2f(vec2u(w.rect.z-w.rect.x,w.rect.w-w.rect.y));
 let rectUv=(vec2f(w.local)+vec2f(0.5))/size;
 var imprintUv=mix(w.uv.xy,w.uv.zw,rectUv);
 if((w.flags&FLAG_FLIPPED)!=0u){imprintUv.x=1.0-imprintUv.x;}
 // The imprint's extent is taken as it was: the texel's place on the imprint is the same.
 let imprint=scImprint(w.copy);
 let local=scImprintLocal(imprint.extent,imprintUv,0.0).xy;
 let s=scComputeSample(imprint,w.copy,local,0.0,false);
 var albedo=vec4f(0.0);var normal=vec4f(0.5,0.5,0.0,0.0);var emissive=0u;var depth=0.0;
 if(s.valid){
  let b=scGatherBase(s.uv);
  let depths=scDepths4(b);
  // Only the texels that hold a surface count.
  var weights=s.weights*select(vec4f(0.0),vec4f(1.0),depths<vec4f(1.0));
  let sum=dot(weights,vec4f(1.0));
  if(sum>0.0){
   weights=weights/sum;
   albedo=vec4f(scAlbedo4(b,weights),1.0);
   normal=vec4f(scNormal4(b,weights),0.0,1.0);
   emissive=packLight(scEmissive4(b,weights));
   depth=1.0-dot(depths,weights);
  }
 }
 textureStore(outAlbedo,p,albedo);
 textureStore(outNormal,p,normal);
 textureStore(outEmissive,p,vec4u(emissive,0u,0u,0u));
 textureStore(outDepth,p,vec4f(depth,0.0,0.0,0.0));
`,
)}`,
    [
      CAPTURE_COMMON,
      packLight,
      surfaceAtlasSampleWgsl(0, 3, { feedback: false, compressed, light }),
    ],
  )

/** The statement that stores the light `light` (an expression of a vector of three floats) at the texel `at` of the indirect layer `tex`, written, whose
 *  texels are `words` words (`lightWordsOf`): the word of the light for one, else the words of its floats. */
const indirectStore = (words: number, tex: string, at: string, light: string) =>
  words === 1
    ? `textureStore(${tex},${at},vec4u(packLight(${light}),0u,0u,0u));`
    : `indirectWrite(${tex},${at},${light});`

/** The declarations of the light-carrying resample: the atlas's light, in `light`, the capture atlas's, the two factor
 *  atlases, and what a workgroup keeps for its tile. */
const resampleLightingDeclarations = (
  light: LightAtlasFormat,
) => `@group(0) @binding(8) var directAtlas:texture_2d<${lightAtlasScalar(light)}>;
@group(0) @binding(9) var indirectAtlas:texture_2d<u32>;
@group(0) @binding(11) var framesAtlas:texture_2d<u32>;
@group(0) @binding(12) var outDirect:texture_storage_2d<${light},write>;
@group(0) @binding(13) var outIndirect:texture_storage_2d<r32uint,write>;
@group(0) @binding(14) var outFrames:texture_storage_2d<r32uint,write>;
@group(0) @binding(15) var<storage,read> oldFactors:array<u32>;
@group(0) @binding(16) var<storage,read_write> newFactors:array<u32>;
var<workgroup> framesSum:array<f32,${TILE * TILE}>;
var<workgroup> keptFactors:array<atomic<u32>,FACTOR_TILE_WORDS>;
var<workgroup> carried:u32;`

/**
 * THE LIGHT A SURFACE THAT MOVES IN ITS IMPRINT CARRIES (`FLAG_DEFORMS`): a texel a deformed surface comes to had none when it was last lit, and would
 * be black in every reflection until its page is lit again. It takes the light of the nearest texel its tile finds that had one: each thread
 * of the tile looks at one place (`carryOffset`), the nearest found serves them all.
 */
const carriedLight = (
  light: LightAtlasFormat,
  words: number,
) => `struct Carried{direct:vec3f,indirect:vec3f,covered:bool,}
var<workgroup> nearDirect:array<vec3f,CARRY_LANES>;
var<workgroup> nearIndirect:array<vec3f,CARRY_LANES>;
var<workgroup> nearest:atomic<u32>;
/** Where the thread \`lane\` of a tile looks, in texels from its centre: eight ways round, twice as far every eight threads. */
fn carryOffset(lane:u32)->vec2f{
 let way=f32(lane&7u)*0.78539816;
 return vec2f(cos(way),sin(way))*f32(2u<<(lane>>3u));
}
/** The light the imprint held at \`uv\`, of the texels that had a surface alone. */
fn carriedAt(imprint:ScImprint,index:u32,uv:vec2f)->Carried{
 var c=Carried(vec3f(0.0),vec3f(0.0),false);
 if(any(uv<vec2f(0.0))||any(uv>vec2f(1.0))){return c;}
 let s=scComputeSample(imprint,index,scImprintLocal(imprint.extent,uv,0.0).xy,0.0,true);
 if(!s.valid){return c;}
 let b=scGatherBase(s.uv);
 let weights=s.weights*select(vec4f(0.0),vec4f(1.0),scDepths4(b)<vec4f(1.0));
 let sum=dot(weights,vec4f(1.0));
 if(!(sum>0.0)){return c;}
 c.covered=true;
 c.direct=${lightReaderOf(light)}(directAtlas,b,weights/sum);
 if(params.radiosity!=0u){c.indirect=${words === 1 ? 'scLight4' : 'scIndirect4'}(indirectAtlas,b,weights/sum);}
 return c;
}`

/** The light-carrying resample up to the carry: the texel's work item, and the light and factors the
 *  atlas held for its imprint, read before the image changed the tables. A page whose imprint held no light
 *  (the flag is the tile's, shared by the workgroup) carries none: its texels, accumulation and factors are
 *  written zero at once, without the sums below. */
const resampleLightingCarry = (
  light: LightAtlasFormat,
  words: number,
) => `@compute @workgroup_size(${TILE},${TILE})
fn resampleLightingPages(@builtin(workgroup_id) group:vec3u,@builtin(num_workgroups) n:vec3u,@builtin(local_invocation_id) texel:vec3u,@builtin(local_invocation_index) lane:u32){
 let slot=group.x+group.y*n.x;
 if(slot>=params.tiles){return;}
 let w=workAt(slot,texel.xy);
 let at=vec2i(w.capture);
 if(lane==0u){carried=w.flags;}
 let flags=workgroupUniformLoad(&carried);
 if((flags&FLAG_RESAMPLE_LIGHTING)==0u){
  textureStore(outDirect,at,${lightTexelPlain(light, 'vec3f(0.0)')});
  ${indirectStore(words, 'outIndirect', 'at', 'vec3f(0.0)')}
  if(lane==0u){
   textureStore(outFrames,at/i32(CAPTURE_TILE),vec4u(0u));
   let first=factorTileWord(w.capture/CAPTURE_TILE,params.captureSide/CAPTURE_TILE);
   for(var i=0u;i<FACTOR_TILE_WORDS;i++){newFactors[first+i]=0u;}
  }
  return;
 }
 let size=vec2f(vec2u(w.rect.z-w.rect.x,w.rect.w-w.rect.y));
 let rectUv=(vec2f(w.local)+vec2f(0.5))/size;
 var direct=vec3f(0.0);var indirect=vec3f(0.0);var frames=0.0;
 var factors=array<u32,FACTOR_TILE_WORDS>();
 if(lane<FACTOR_TILE_WORDS){atomicStore(&keptFactors[lane],0xffffffffu);}
 workgroupBarrier();
 let imprintUv=mix(w.uv.xy,w.uv.zw,rectUv);
 // The tables still hold the imprint as it was before the image; its extent is taken as unchanged.
 let imprint=scImprint(w.info.z);
 let local=scImprintLocal(imprint.extent,imprintUv,0.0).xy;
 let s=scComputeSample(imprint,w.info.z,local,0.0,true);
 if(s.valid){
  let b=scGatherBase(s.uv);
  direct=${lightReaderOf(light)}(directAtlas,b,s.weights);
  if(params.radiosity!=0u){
   indirect=${words === 1 ? 'scLight4' : 'scIndirect4'}(indirectAtlas,b,s.weights);
   frames=f32(textureLoad(framesAtlas,vec2i(s.uv*scAtlasSide())/i32(CAPTURE_TILE),0).x);
  }
  let first=factorTileWord(vec2u(s.uv*scAtlasSide())/CAPTURE_TILE,u32(scAtlasSide())/CAPTURE_TILE);
  for(var i=0u;i<FACTOR_TILE_WORDS;i++){factors[i]=oldFactors[first+i];}
 }
 if((flags&FLAG_DEFORMS)!=0u){
  let centre=mix(w.uv.xy,w.uv.zw,(vec2f(w.local-texel.xy)+vec2f(0.5*f32(CAPTURE_TILE)))/size);
  let near=carriedAt(imprint,w.info.z,centre+carryOffset(lane)*(w.uv.zw-w.uv.xy)/size);
  nearDirect[lane]=near.direct;nearIndirect[lane]=near.indirect;
  if(near.covered){atomicMax(&nearest,CARRY_LANES-lane);}
  workgroupBarrier();
  let found=atomicLoad(&nearest);
  let own=carriedAt(imprint,w.info.z,imprintUv);
  if(own.covered){direct=own.direct;indirect=own.indirect;}
  else if(found>0u){direct=nearDirect[CARRY_LANES-found];indirect=nearIndirect[CARRY_LANES-found];}
 }`

/** The light-carrying resample from the light read on: the light stored to the capture atlas, then the
 *  tile's factors merged and its accumulation. */
const resampleLightingStore = (
  light: LightAtlasFormat,
  words: number,
) => ` textureStore(outDirect,at,${lightTexelPlain(light, 'direct')});
 ${indirectStore(words, 'outIndirect', 'at', 'indirect')}
 for(var i=0u;i<FACTOR_TILE_WORDS;i++){atomicAnd(&keptFactors[i],factors[i]);}
 workgroupBarrier();
 // The tile's accumulation: the mean over its texels.
 framesSum[lane]=frames;
 ${workgroupSumLoop(TILE * TILE, 'framesSum[lane]+=framesSum[lane+stride];')}
 if(lane==0u){
  textureStore(outFrames,at/i32(CAPTURE_TILE),vec4u(u32(round(framesSum[0]/f32(CAPTURE_TILE*CAPTURE_TILE))),0u,0u,0u));
  let first=factorTileWord(w.capture/CAPTURE_TILE,params.captureSide/CAPTURE_TILE);
  for(var i=0u;i<FACTOR_TILE_WORDS;i++){newFactors[first+i]=atomicLoad(&keptFactors[i]);}
 }
}`

/** The indirect light, weighted over the four texels of a gather, of a layer of `words` words a texel (more than one): the reader of the layer the way
 *  `scLight4` is of a layer of words of light. */
const INDIRECT_GATHER = `
fn scIndirect4(tex:texture_2d<u32>,b:vec2i,w:vec4f)->vec3f{
 return indirectRead(tex,scClampTexel(b+vec2i(0,1)))*w.x+indirectRead(tex,scClampTexel(b+vec2i(1,1)))*w.y
  +indirectRead(tex,scClampTexel(b+vec2i(1,0)))*w.z+indirectRead(tex,scClampTexel(b))*w.w;
}`

/** The kernel that carries the light of the pages' imprints into their texels of the capture atlas, for an atlas
 *  `compressed` or not and its light stored in `light`. Bindings 3 to 10 are the read library's (the tables and the atlas's layers; it
 *  declares neither the direct nor the indirect light, bound at 8 and 9, which are declared here), 11 the
 *  atlas's radiosity accumulation, 12 to 14 the capture atlas's direct and indirect light and accumulation,
 *  written, 15 the atlas's factor atlas, read, and 16 the capture atlas's, written. */
export const resampleLightingProgramOf = (compressed: boolean, light: LightAtlasFormat) => {
  const words = lightWordsOf(light)
  return wgslProgram(
    [
      resampleLightingDeclarations(light),
      words === 1 ? '' : INDIRECT_GATHER,
      wgslConsts({ CARRY_LANES: TILE * TILE }),
      carriedLight(light, words),
      resampleLightingCarry(light, words),
      resampleLightingStore(light, words),
    ]
      .filter(Boolean)
      .join('\n'),
    [
      CAPTURE_COMMON,
      SHADOW_FACTOR_ATLAS_WGSL,
      packLight,
      surfaceAtlasSampleWgsl(0, 3, { feedback: false, compressed, light }),
      ...lightStoreDeps(light),
      ...(words === 1 ? [] : [indirectWordsWgsl(words)]),
    ],
  )
}

/**
 * The texel a page ends as in the atlas, from the capture atlas's: bindings 3 to 6, the capture atlas's
 * albedo, normal, emission and depth, read. `finalTexel` gives, for the texel of `w`: the albedo and the
 * normal's two components as captured, the emission word, and the depth as the imprint's — one minus the
 * raster's, 65535 for a texel with no surface —; nothing for a page no capture was made of; the mean of the
 * texels of its page around it that hold a surface, for a texel with none on a page that dilates.
 */
export const CAPTURE_TEXELS = wgslBlock(
  'SURFACE_ATLAS_CAPTURE_TEXELS_WGSL',
  [CAPTURE_COMMON, IMPRINT_NORMAL_WGSL],
  `@group(0) @binding(3) var capAlbedo:texture_2d<f32>;
@group(0) @binding(4) var capNormal:texture_2d<f32>;
@group(0) @binding(5) var capEmissive:texture_2d<u32>;
@group(0) @binding(6) var capDepth:texture_2d<f32>;
struct Texel{albedo:vec4f,normal:vec4f,depth:f32}
fn texelAt(p:vec2u)->Texel{
 let q=vec2i(p);
 return Texel(textureLoad(capAlbedo,q,0),textureLoad(capNormal,q,0),textureLoad(capDepth,q,0).x);
}
/** The largest depth a texel with a surface holds: the one under the sixteen-bit one that says none. */
const MAX_VALID_DEPTH:f32=65533.5/65535.0;
struct EndTexel{albedo:vec3f,normal:vec2f,depth:u32,emissive:u32}
fn finalTexel(w:Work)->EndTexel{
 var f=EndTexel(vec3f(0.0),vec2f(0.0),INVALID_DEPTH,0u);
 var t=texelAt(w.capture);
 if((w.flags&FLAG_DILATE)!=0u&&t.normal.w<=0.5){
  // A texel with no surface takes the mean of the texels around it, in its page, that have one.
  var albedoSum=vec4f(0.0);var normalSum=vec3f(0.0);var depthSum=0.0;var count=0.0;
  let size=vec2i(vec2u(w.rect.z-w.rect.x,w.rect.w-w.rect.y));
  for(var dy=-1;dy<=1;dy++){
   for(var dx=-1;dx<=1;dx++){
    let q=vec2i(w.local)+vec2i(dx,dy);
    if((dx==0&&dy==0)||any(q<vec2i(0))||any(q>=size)){continue;}
    let around=texelAt(vec2u(vec2i(w.rect.xy)+q));
    if(around.normal.w>0.5){
     albedoSum+=vec4f(around.albedo.xyz*around.albedo.xyz,around.albedo.w);
     normalSum+=scDecodeImprintNormal(around.normal.xy);
     depthSum+=around.depth;
     count+=1.0;
    }
   }
  }
  if(count>0.0){
   let length2=dot(normalSum,normalSum);
   let facing=select(vec3f(0.0,0.0,1.0),normalSum*inverseSqrt(length2),length2>1e-8);
   t.albedo=vec4f(sqrt(albedoSum.xyz/count),albedoSum.w/count);
   t.normal=vec4f(saturate(facing.xy*0.5+vec2f(0.5)),0.0,1.0);
   t.depth=depthSum/count;
  }
 }
 let valid=t.normal.w>0.5;
 let depth=select(1.0,min(1.0-t.depth,MAX_VALID_DEPTH),valid);
 f.depth=u32(round(depth*65535.0));
 f.albedo=t.albedo.xyz;
 f.normal=t.normal.xy;
 f.emissive=textureLoad(capEmissive,vec2i(w.capture),0).x;
 return f;
}
`,
)

/** The layers the copy writes into the atlas, in the order of their dispatches: each one's entry point, the binding and format of its
 *  texture and the value stored of the texel `f` (`finalTexel`). */
const COPY_LAYERS = [
  {
    entry: 'copyDepth',
    binding: 7,
    out: 'outDepth',
    format: 'r32uint',
    value: 'vec4u(f.depth,0u,0u,0u)',
  },
  {
    entry: 'copyAlbedo',
    binding: 8,
    out: 'outAlbedo',
    format: 'rgba8unorm',
    value: 'vec4f(f.albedo,0.0)',
  },
  {
    entry: 'copyNormal',
    binding: 9,
    out: 'outNormal',
    format: 'rgba8unorm',
    value: 'vec4f(f.normal,0.0,0.0)',
  },
  {
    entry: 'copyEmissive',
    binding: 10,
    out: 'outEmissive',
    format: 'r32uint',
    value: 'vec4u(f.emissive,0u,0u,0u)',
  },
] as const

/** The layers an atlas `compressed` or not has the copy write: its depth alone where compressed. */
const copyLayersOf = (compressed: boolean) =>
  COPY_LAYERS.filter(({ entry }) => !compressed || entry === 'copyDepth')

/** The entry points of the copy of an atlas `compressed` or not, in the order they are dispatched. */
export const copyEntryPoints = (compressed: boolean) =>
  copyLayersOf(compressed).map(({ entry }) => entry)

/** The kernel that copies the capture atlas's pages into the atlas (`finalTexel`), an entry point for each layer (`COPY_LAYERS`).
 *  Bindings 3 to 6 are the capture atlas's layers, read; 7 the atlas's depth, written, and, unless the atlas is compressed,
 *  8 to 10 its albedo, normal and emission. */
const copyWgsl = (compressed: boolean) => {
  const layers = copyLayersOf(compressed)
  return wgslProgram(
    `${layers
      .map(
        ({ binding, out, format }) =>
          `@group(0) @binding(${binding}) var ${out}:texture_storage_2d<${format},write>;\n`,
      )
      .join('')}${layers
      .map(({ entry, out, value }) =>
        ENTRY(
          entry,
          ` let at=vec2i(w.info.xy+w.local);
 let f=finalTexel(w);
 textureStore(${out},at,${value});
`,
        ),
      )
      .join('')}`,
    [CAPTURE_TEXELS],
  )
}

export const COPY_WGSL = copyWgsl(false)
export const COPY_COMPRESSED_WGSL = copyWgsl(true)

/** The carry of a texel's light in the lights' kernel, the light stored in `light`: the word format carries the words of the capture atlas into the atlas
 *  as they are, the others decode the light of the capture atlas, make the final light of it and store all three. The final light is the
 *  combine's law (`imprintLight`, `lighting/combineWgsl.ts`), the environment's light at the captured normal of the page's imprint included: a page
 *  starts with the light the combine would give it, whatever image the lighting first lists it in. */
const lightsBody = (light: LightAtlasFormat, words: number) => {
  if (light === WORD_LIGHT_FORMAT)
    return ` let p=vec2i(w.capture);
 let at=vec2i(w.info.xy+w.local);
 var direct=0u;var indirect=0u;var lit=0u;var frames=0u;
 if(params.resample!=0u){
  direct=textureLoad(capDirect,p,0).x;
  if(params.radiosity!=0u){
   indirect=textureLoad(capIndirect,p,0).x;
   frames=textureLoad(capFrames,p/i32(CAPTURE_TILE),0).x;
  }
  let albedo=scDecodeAlbedo(textureLoad(capAlbedo,p,0).xyz);
  let emission=unpackLight(textureLoad(capEmissive,p,0).x);
  let N=scDecodeNormal(scImprint(w.info.z),textureLoad(capNormal,p,0).xy);
  lit=packLight(imprintLight(albedo,unpackLight(direct)+unpackLight(indirect),emission,N,params.preExposure));
 }
 textureStore(outDirect,at,vec4u(direct,0u,0u,0u));
 textureStore(outIndirect,at,vec4u(indirect,0u,0u,0u));
 textureStore(outFinal,at,vec4u(lit,0u,0u,0u));
`
  return ` let p=vec2i(w.capture);
 let at=vec2i(w.info.xy+w.local);
 var direct=vec3f(0.0);var indirect=vec3f(0.0);var lit=vec3f(0.0);var frames=0u;
 if(params.resample!=0u){
  direct=${lightLoad(light, 'capDirect', 'p')};
  if(params.radiosity!=0u){
   indirect=${words === 1 ? 'unpackLight(textureLoad(capIndirect,p,0).x)' : 'indirectRead(capIndirect,p)'};
   frames=textureLoad(capFrames,p/i32(CAPTURE_TILE),0).x;
  }
  let albedo=scDecodeAlbedo(textureLoad(capAlbedo,p,0).xyz);
  let emission=unpackLight(textureLoad(capEmissive,p,0).x);
  let N=scDecodeNormal(scImprint(w.info.z),textureLoad(capNormal,p,0).xy);
  lit=imprintLight(albedo,direct+indirect,emission,N,params.preExposure);
 }
 textureStore(outDirect,at,${lightTexelPlain(light, 'direct')});
 ${indirectStore(words, 'outIndirect', 'at', 'indirect')}
 textureStore(outFinal,at,${lightTexelPlain(light, 'lit')});
`
}

/** The bindings of the lights' kernel past its first fifteen (`lightsProgramOf`): the capture atlas's normal and the lights. */
export const LIGHTS_BINDINGS = { normal: 15, lights: 16 } as const

/** The kernel that writes the light the pages start with into the atlas, its direct and final light stored in `light`. Bindings 3 to 7: the capture atlas's
 *  albedo, emission, direct and indirect light and accumulation, read; 8 to 11 the atlas's direct, indirect
 *  and final light and the radiosity's accumulation, written; 12 the tables, for the albedo's and the normal's decode; 13 the capture
 *  atlas's factor atlas, read, and 14 the atlas's, written; 15 the capture atlas's normal and 16 the lights, for the environment's light
 *  (`LIGHTS_BINDINGS`, `imprintLight`). */
export const lightsProgramOf = (light: LightAtlasFormat) => {
  const words = lightWordsOf(light)
  return wgslProgram(
    `@group(0) @binding(3) var capAlbedo:texture_2d<f32>;
@group(0) @binding(4) var capEmissive:texture_2d<u32>;
@group(0) @binding(5) var capDirect:texture_2d<${lightAtlasScalar(light)}>;
@group(0) @binding(6) var capIndirect:texture_2d<u32>;
@group(0) @binding(7) var capFrames:texture_2d<u32>;
@group(0) @binding(8) var outDirect:texture_storage_2d<${light},write>;
@group(0) @binding(9) var outIndirect:texture_storage_2d<r32uint,write>;
@group(0) @binding(10) var outFinal:texture_storage_2d<${light},write>;
@group(0) @binding(11) var outFrames:texture_storage_2d<r32uint,write>;
@group(0) @binding(13) var<storage,read> capFactors:array<u32>;
@group(0) @binding(14) var<storage,read_write> outFactors:array<u32>;
@group(0) @binding(${LIGHTS_BINDINGS.normal}) var capNormal:texture_2d<f32>;
@group(0) @binding(${LIGHTS_BINDINGS.lights}) var<storage,read> directLights:DirectLights;
${ENTRY(
  'lightsPages',
  `${lightsBody(light, words)} if(all(lane.xy==vec2u(0u))){
  textureStore(outFrames,at/i32(CAPTURE_TILE),vec4u(frames,0u,0u,0u));
  // The tile keeps the factors of its lights as the capture atlas's tile held them, none where the light is not carried.
  let captured=factorTileWord(w.capture/CAPTURE_TILE,params.captureSide/CAPTURE_TILE);
  let placed=factorTileWord(vec2u(at)/CAPTURE_TILE,params.atlasSide/CAPTURE_TILE);
  for(var i=0u;i<FACTOR_TILE_WORDS;i++){
   var kept=0u;
   if(params.resample!=0u){kept=capFactors[captured+i];}
   outFactors[placed+i]=kept;
  }
 }
`,
)}`,
    [
      CAPTURE_COMMON,
      SHADOW_FACTOR_ATLAS_WGSL,
      packLight,
      unpackLight,
      DIRECT_LIGHT_WGSL,
      IMPRINT_LIGHT_WGSL,
      surfaceAtlasRecordsWgsl(0, 12, 'read'),
      ...lightStoreDeps(light),
      ...(words === 1 ? [] : [indirectWordsWgsl(words)]),
    ],
  )
}
