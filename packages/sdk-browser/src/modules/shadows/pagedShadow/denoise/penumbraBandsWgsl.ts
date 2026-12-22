// The bands the suns' penumbras are told apart by, by the size of each in the screen, shared by the projection that notes them of each
// tile (`../projection/projectionEntryWgsl.ts`), the marks that list the tiles (`denoiseTilesWgsl.ts`), the reduction to cells
// (`penumbraCellsWgsl.ts`) and the filter (`penumbraWgsl.ts`).
import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'

/** The most pixels a penumbra reaches from a pixel along either axis of its ellipse, four tiles; the marks' window follows it
 *  (`dn.phase.w`). */
export const PN_REACH = 4 * DENOISE_GROUP
/** The bands: penumbras of a size (`pnSize`) up to 4, 8, 16 and 32 pixels, each gathered over cells of a quarter of that (1, 2, 4 and 8
 *  pixels), as far as its major axis reaches. */
export const PENUMBRA_BANDS = 4
/** The least cosine of the light on the receiver a penumbra is laid by. */
export const PN_LEAST_COSINE = 0.25
/** Where a sun's sixteen bits of a tile's words (`dnSunBits`) say that a pixel of the tile keeps some of its light. */
export const PENUMBRA_LIT_BIT = 15

export const PENUMBRA_BANDS_WGSL = wgslBlock(
  'PENUMBRA_BANDS_WGSL',
  [],
  /* wgsl */ `
const PN_BANDS:u32=${PENUMBRA_BANDS}u;
const PN_REACH:f32=${PN_REACH}.0;
/** How much a penumbra outgrows the edge between two bands before it has left the narrower: it goes from one to the other over a
 *  seventh of its width, so that no share steps as it widens. */
const PN_BAND_BLEND:f32=1.0717735;
/** How many times its minor axis a penumbra's size is at most: past that its cells follow the minor axis, which they must resolve. */
const PN_SIZE_MINOR:f32=1.25;
/** The size a penumbra of axes \`reach\` (the major, the minor) is told by. */
fn pnSize(reach:vec2f)->f32{return min(reach.x,PN_SIZE_MINOR*reach.y);}
fn pnCell(band:u32)->i32{return i32(1u<<band);}
/** The part of a penumbra of size \`size\` past \`edge\`: 0 to 1 over the blend about it. */
fn pnPast(size:f32,edge:f32)->f32{return saturate(0.5+0.5*log2(max(size,1e-3)/edge)/log2(PN_BAND_BLEND));}
/** The part of a penumbra of size \`size\` the band holds; the parts of the bands sum to 1. */
fn pnBandPart(size:f32,band:u32)->f32{
 let edge=f32(2u<<band);
 let above=select(pnPast(size,edge),1.0,band==0u);
 return above*(1.0-select(pnPast(size,2.0*edge),0.0,band+1u==PN_BANDS));
}
/** The shortest major axis of the band, in pixels. */
fn pnBandLeast(band:u32)->f32{return select(f32(2u<<band)/PN_BAND_BLEND,0.5,band==0u);}
/** The bits of a tile's words the longest penumbra of the band is kept in, and where they begin in the sun's. */
fn pnStepBits(band:u32)->u32{return select(3u,4u,band<3u);}
fn pnStepAt(band:u32)->u32{return 4u*band;}
fn pnSteps(band:u32)->u32{return (1u<<pnStepBits(band))-1u;}
/** The step of the words a penumbra of the band of major axis \`major\` is kept as, rounded up (0 for none), and the pixels a step stands
 *  for: as many times more from each step to the next. */
fn pnReachStep(major:f32,band:u32)->u32{
 let least=pnBandLeast(band);
 let steps=f32(pnSteps(band));
 return u32(clamp(ceil(log2(max(major,least)/least)/log2(PN_REACH/least)*steps),1.0,steps));
}
fn pnStepReach(step:u32,band:u32)->f32{
 let least=pnBandLeast(band);
 return least*pow(PN_REACH/least,f32(step)/f32(pnSteps(band)));
}
/** A tile's flag holds of each sun the bands to gather there, four bits, and past all of them, in three, how far the longest penumbra
 *  that comes there reaches (\`PN_FLAG_REACHES\`), 0 where none does. */
const PN_FLAG_REACHES=array<f32,8>(0.0,2.0,4.5,8.0,12.0,17.0,24.0,PN_REACH);
fn pnFlagBands(flag:u32,sun:u32)->u32{return (flag>>(4u*sun))&15u;}
fn pnFlagReach(flag:u32,sun:u32)->f32{
 var reaches=PN_FLAG_REACHES;
 return reaches[(flag>>(16u+3u*sun))&7u];
}
/** The bits of the flag for the sun whose \`bands\` come from up to \`reach\` pixels. */
fn pnFlagOf(bands:u32,reach:f32,sun:u32)->u32{
 if(bands==0u){return 0u;}
 var reaches=PN_FLAG_REACHES;
 var step=1u;
 for(var s=1u;s<7u;s++){if(reaches[s]<reach){step=s+1u;}}
 return (bands<<(4u*sun))|(step<<(16u+3u*sun));
}
`,
)
