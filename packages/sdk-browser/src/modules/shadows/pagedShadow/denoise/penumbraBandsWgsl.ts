// The bands the suns' penumbras are told apart by, by how far each reaches in the screen, shared by the projection that notes them
// of each tile (`../projection/projectionEntryWgsl.ts`), the marks that list the tiles (`denoiseTilesWgsl.ts`), the reduction to
// cells (`penumbraCellsWgsl.ts`) and the filter (`penumbraWgsl.ts`).
import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'

/** The most pixels a penumbra reaches from a pixel along either axis of its ellipse, four tiles; the marks' window follows it
 *  (`dn.phase.w`). */
export const PN_REACH = 4 * DENOISE_GROUP
/** The bands: penumbras of up to 4, 8, 16 and 32 pixels, each gathered over cells of a quarter of that (1, 2, 4 and 8 pixels). */
export const PENUMBRA_BANDS = 4
/** The least cosine of the light on the receiver a penumbra is laid by. */
export const PN_LEAST_COSINE = 0.25

export const PENUMBRA_BANDS_WGSL = wgslBlock(
  'PENUMBRA_BANDS_WGSL',
  [],
  /* wgsl */ `
const PN_BANDS:u32=${PENUMBRA_BANDS}u;
const PN_REACH:f32=${PN_REACH}.0;
/** How much a penumbra outgrows the edge between two bands before it has left the narrower: it goes from one to the other over a
 *  seventh of its width, so that no share steps as it widens. */
const PN_BAND_BLEND:f32=1.0717735;
/** The steps a tile's words keep the reach of a band's widest penumbra in, 0 for none. */
const PN_REACH_STEPS:f32=7.0;
fn pnCell(band:u32)->i32{return i32(1u<<band);}
/** The narrowest and the widest penumbra of the band, in pixels. */
fn pnBandRange(band:u32)->vec2f{
 let edge=f32(2u<<band);
 return vec2f(select(edge/PN_BAND_BLEND,0.5,band==0u),min(2.0*edge*PN_BAND_BLEND,PN_REACH));
}
/** The part of a penumbra of \`reach\` pixels wider than \`edge\`: 0 to 1 over the blend about it. */
fn pnPast(reach:f32,edge:f32)->f32{return saturate(0.5+0.5*log2(max(reach,1e-3)/edge)/log2(PN_BAND_BLEND));}
/** The part of a penumbra of \`reach\` pixels the band holds; the parts of the bands sum to 1. */
fn pnBandPart(reach:f32,band:u32)->f32{
 let edge=f32(2u<<band);
 let above=select(pnPast(reach,edge),1.0,band==0u);
 return above*(1.0-select(pnPast(reach,2.0*edge),0.0,band+1u==PN_BANDS));
}
/** The step of the words a penumbra of the band is kept as, rounded up, and the pixels a step stands for. */
fn pnReachStep(reach:f32,band:u32)->u32{
 let range=pnBandRange(band);
 return u32(clamp(ceil((reach-range.x)/(range.y-range.x)*PN_REACH_STEPS),1.0,PN_REACH_STEPS));
}
fn pnStepReach(step:u32,band:u32)->f32{
 let range=pnBandRange(band);
 return mix(range.x,range.y,f32(step)/PN_REACH_STEPS);
}
`,
)
