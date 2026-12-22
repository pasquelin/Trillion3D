/**
 * THE PAGE SAMPLING OF THE PROJECTION SIDE (`projectionDataWgsl.ts`): a local map's read through its
 * coarser mips, a clipmap level's through its coarser levels, the texel a sample reads and the depth
 * it takes to the sampled level. Through the page lookup (`PAGED_SHADOW_PAGE_LOOKUP_WGSL`) and `pool`, the
 * host's `pagedShadowPoolLoad(texel, slice)`: a pass's (`pagedShadowPoolLoadOf`, `../resources.ts`) or a consumer's.
 */
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../constants.ts'
import {
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_PAGE_LOOKUP_WGSL,
  PAGED_SHADOW_TABLE_ORIGIN_WGSL,
} from '../pageTableWgsl.ts'
import {
  PAGED_SHADOW_COARSER_LEVEL_CELL_WGSL,
  PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
  PAGED_SHADOW_PROJECTION_DATA_WGSL,
} from './projectionDataWgsl.ts'
import { type WgslDecl, wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { pow2FromExponent } from '../../../../../../math/src/wgsl/integer.ts'

const sampleLevelText = /* wgsl */ `/** The biased level of a distance at a view depth, with the depth of field's bias (none for a negative
 *  depth) and the bias of the clipmap map that level falls in (\`pagedShadowClipmapLevelBias\`). Without the compute
 *  throttle every map of a clipmap carries the one resolution bias (\`pagedShadowClipmapProjectionData\`). */
fn pagedShadowSampledLevel(base:PagedShadowProjectionData,distSqToOrigin:f32,sceneDepth:f32)->f32{
 var extraBias=0.0;
 if(sceneDepth>=0.0){extraBias=pagedShadowDofResolutionBias(sceneDepth);}
 let level=pagedShadowStartLevel(distSqToOrigin,extraBias);
 return level+pagedShadowClipmapLevelBias(base,level);
}
struct PagedShadowMapRead{
 depth:f32,
 mipLevel:u32,
 handle:PagedShadowHandle,
 valid:bool,
 mapTexelXY:vec2u,
 mapTexelPos:vec2f,
 poolTexel:vec2u,
}
fn pagedShadowEmptyRead()->PagedShadowMapRead{return PagedShadowMapRead(0.0,0u,pagedShadowHandleInvalid(),false,vec2u(0u),vec2f(0.0),vec2u(0u));}
/** Slice 0 holds dynamic merged with static after the merge of the static pages. */
fn pagedShadowPoolDepth(poolTexel:vec2u)->f32{return bitcast<f32>(pagedShadowPoolLoad(poolTexel,0u));}
/** Local lights: follows the coarser-level count from finestMip. */
fn pagedShadowReadMap(h:PagedShadowHandle,mapUvAt:vec2f,finestMip:u32)->PagedShadowMapRead{
 return pagedShadowReadAt(h,pagedShadowLocalPageAt(h,mapUvAt,finestMip));
}
/** \`pagedShadowReadMap\` of the page \`page\` translated. */
fn pagedShadowReadAt(h:PagedShadowHandle,page:PagedShadowLocalPage)->PagedShadowMapRead{
 var r=pagedShadowEmptyRead();
 if(page.valid){
  r.valid=true;
  r.mipLevel=page.coarserLevels;
  r.handle=h;
  r.mapTexelXY=page.mapTexelXY;
  r.mapTexelPos=page.mapTexelPos;
  r.poolTexel=page.poolTexel;
  r.depth=pagedShadowPoolDepth(r.poolTexel);
 }
 return r;
}
struct PagedShadowLevelToLevel{scale:f32,bias:vec3f,depthInverse:f32,}`

const sampleTransformText = /* wgsl */ `
/** The UV/depth transform from level h to level h + levelOffset. */
fn pagedShadowLevelToLevelOf(h:PagedShadowHandle,levelOffset:i32)->PagedShadowLevelToLevel{
 // The two levels' fields it reads, not their whole records: a fallback sample of a ray reads them.
 let a=h.id;
 let b=pagedShadowHandleOffset(h,levelOffset).id;
 let offsetA=vec2f(pagedShadowProjectionData[a].cornerSteps);
 let offsetB=vec2f(pagedShadowProjectionData[b].cornerSteps);
 var r:PagedShadowLevelToLevel;
 r.scale=select(pow2FromExponent(-levelOffset),1.0/pow2FromExponent(levelOffset),levelOffset>=0);
 // The scale's inverse, as exact as it: a depth taken to this level multiplies by it, to the bit
 // what dividing by the scale gives (\`clipmapDepth.test.ts\`).
 r.depthInverse=select(1.0/pow2FromExponent(-levelOffset),pow2FromExponent(levelOffset),levelOffset>=0);
 r.bias=vec3f(0.25*(offsetB-r.scale*offsetA),0.0);
 let offsetZA=pagedShadowProjectionData[a].lightViewToClip[3][2];
 let offsetZB=pagedShadowProjectionData[b].lightViewToClip[3][2];
 r.bias.z=offsetZB-r.scale*offsetZA;
 return r;
}
/** The integer page transform to a coarser level (levelOffset > 0). */
fn pagedShadowCoarserLevelPage(levelZeroPage:vec2u,h:PagedShadowHandle,levelOffset:u32)->vec2u{
 let levelSteps=pagedShadowProjectionData[pagedShadowHandleOffset(h,i32(levelOffset)).id].cornerSteps;
 return vec2u(pagedShadowCoarserLevelCell(vec2i(levelZeroPage),pagedShadowProjectionData[h.id].cornerSteps,levelSteps,levelOffset,levelOffset));
}
/** The level-0 page of a UV of the level. */
fn pagedShadowClipmapBasePage(mapUvAt:vec2f)->vec2u{return vec2u(mapUvAt*f32(PAGED_SHADOW_LEVEL0_PAGES));}
/** The page-table reads for the level-0 page \`levelZeroPage\` of level h: its entry's word, and
 *  that of the page its coarser-level count falls back to (the same word without one); and, read
 *  once for every texel of the page, where that count falls back: the coarser level, the first
 *  texel of its page and the UV/depth transform to it (\`pagedShadowLevelToLevelOf\`). */
struct PagedShadowClipmapPage{entry:u32,levelEntry:u32,levelHandle:PagedShadowHandle,levelTexelMin:vec2u,toLevel:PagedShadowLevelToLevel,}
fn pagedShadowClipmapPage(h:PagedShadowHandle,levelZeroPage:vec2u)->PagedShadowClipmapPage{
 var p:PagedShadowClipmapPage;
 p.entry=pagedShadowTableWord(pagedShadowTableEntryOf(h,0u,levelZeroPage));
 p.levelEntry=p.entry;
 p.levelHandle=h;
 let e=pagedShadowUnpackTableEntry(p.entry);
 if(e.anyLevelMapped&&e.coarserLevels>0u){
  let levelGap=e.coarserLevels;
  p.levelHandle=pagedShadowHandleOffset(h,i32(levelGap));
  let vPage=pagedShadowCoarserLevelPage(levelZeroPage,h,levelGap);
  p.levelTexelMin=vPage*PAGED_SHADOW_PAGE_TEXELS;
  p.toLevel=pagedShadowLevelToLevelOf(h,i32(levelGap));
  p.levelEntry=pagedShadowTableWord(pagedShadowTableEntryOf(p.levelHandle,0u,vPage));
 }
 return p;
}`

const sampleClipmapTexelText = /* wgsl */ `
/** The texel \`pagedShadowReadClipmapPage\` reads at a UV of the page \`page\` of level h (\`pagedShadowClipmapPage\`):
 *  where its coarser-level count falls back to a coarser level, that level's texel, clamped to its page, and
 *  the bias and inverse scale its raw depth takes to h's (\`pagedShadowClipmapTexelDepth\`). \`valid\`: the
 *  texel is mapped. Where no level maps the page, the addresses are 0, as \`pagedShadowEmptyRead\`'s. A ray's
 *  texel of a local map (\`pagedShadowRayTexel\`) is read as a texel of one level, the bias 0 and the
 *  inverse scale 1 (a coarser mip is the same projection). */
struct PagedShadowClipmapTexel{
 valid:bool,
 levelHandle:PagedShadowHandle,
 mapTexelXY:vec2u,
 mapTexelPos:vec2f,
 poolTexel:vec2u,
 depthLevelBias:f32,
 depthLevelInverse:f32,
 // The texels of the sampled level the texel read spans on a side: 1 on its own level, 2^k on one k levels coarser.
 span:f32,
}
fn pagedShadowClipmapTexel(h:PagedShadowHandle,page:PagedShadowClipmapPage,mapUvAt:vec2f)->PagedShadowClipmapTexel{
 var r:PagedShadowClipmapTexel;
 // On the sample's own level (raw − 0)·1 is the raw depth (\`clipmapDepth.test.ts\`).
 r.depthLevelInverse=1.0;
 r.span=1.0;
 var e=pagedShadowUnpackTableEntry(page.entry);
 if(e.anyLevelMapped){
  let levelGap=e.coarserLevels;
  r.levelHandle=page.levelHandle;
  r.mapTexelPos=mapUvAt*f32(pagedShadowTexelsAtLevel(0u));
  r.mapTexelXY=vec2u(r.mapTexelPos);
  if(levelGap>0u){
   let t=page.toLevel;
   let levelUv=mapUvAt*t.scale+t.bias.xy;
   r.depthLevelInverse=t.depthInverse;
   r.span=t.depthInverse;
   r.depthLevelBias=t.bias.z;
   r.mapTexelPos=levelUv*f32(pagedShadowTexelsAtLevel(0u));
   r.mapTexelXY=clamp(vec2u(r.mapTexelPos),page.levelTexelMin,page.levelTexelMin+vec2u(PAGED_SHADOW_PAGE_TEXELS-1u));
   e=pagedShadowUnpackTableEntry(page.levelEntry);
  }
  if(e.thisLevelMapped){
   r.poolTexel=e.physicalAddress*PAGED_SHADOW_PAGE_TEXELS+(r.mapTexelXY&vec2u(PAGED_SHADOW_PAGE_TEXEL_MASK));
   r.valid=true;
  }
 }
 return r;
}`

const sampleClipmapText = /* wgsl */ `
/** A raw pool depth of \`t\`'s level as the sampled level reads it: (raw − bias)·inverse, which no
 *  greater raw depth makes smaller (rounding is monotonic, the inverse positive). */
fn pagedShadowClipmapTexelDepth(t:PagedShadowClipmapTexel,raw:f32)->f32{return (raw-t.depthLevelBias)*t.depthLevelInverse;}
/** The clipmap's sample at a UV of level h's page \`page\` read (\`pagedShadowClipmapPage\`): its level-0
 *  entry, then its coarser-level count to a coarser level, the depth taken back to h's. */
fn pagedShadowReadClipmapPage(h:PagedShadowHandle,page:PagedShadowClipmapPage,mapUvAt:vec2f)->PagedShadowMapRead{
 let t=pagedShadowClipmapTexel(h,page,mapUvAt);
 var r=pagedShadowEmptyRead();
 r.mapTexelPos=t.mapTexelPos;
 r.mapTexelXY=t.mapTexelXY;
 r.poolTexel=t.poolTexel;
 if(t.valid){
  r.depth=pagedShadowClipmapTexelDepth(t,pagedShadowPoolDepth(t.poolTexel));
  r.mipLevel=0u;
  r.handle=t.levelHandle;
  r.valid=true;
 }
 return r;
}`

/**
 * Clipmap levels are computed in centimetres (`PAGED_SHADOW_CM_PER_UNIT`): the
 * level of a distance d is 0.5·log2(d²) with d in cm.
 */
export const pagedShadowProjectionSampleWgsl = (pool: WgslDecl) =>
  wgslBlock(
    'PAGED_SHADOW_PROJECTION_SAMPLE_WGSL',
    [
      pool,
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_PAGE_LOOKUP_WGSL,
      PAGED_SHADOW_TABLE_ORIGIN_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
      PAGED_SHADOW_COARSER_LEVEL_CELL_WGSL,
      pow2FromExponent,
    ],
    `
${sampleLevelText}${sampleTransformText}${sampleClipmapTexelText}${sampleClipmapText}
`,
  )
