import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { safeRcp } from '../../../../math/src/wgsl/reals.ts'
import { colorSpacesWgsl, LUMA_TO_CHANNEL } from './colorSpaceWgsl.ts'
import { FLICKER_GHOSTING } from './flickerRates.ts'
import {
  type LaneRows,
  LANE_ROWS_GUARANTEED,
  networkOf,
  rowsSuffix,
} from './rejectionNetworkWgsl.ts'
import { TAA_VIEW_WGSL } from './bindingsWgsl.ts'
import {
  annihilateWgsl,
  DISPLAY_STEP_ERROR_WGSL,
  FILTERING_WEIGHT,
  FLICKER_GATES_WGSL,
} from './rejectionShared.ts'
import { REPROJECTED_FLAGS_WGSL } from './reprojectWgsl.ts'
import type { RejectionTypes } from './rejectionTypes.ts'
import { THIN_MASK_BITS } from './thinGeometryWgsl.ts'
import type { Wave } from './waveOps.ts'

/** A gradient is kept in eight bits: what lies within this is its rounding. */
const GRADIENT_EPSILON = 1 / 127
/** The most flickers the history counts, within its eight bits. */
const FLICKER_COUNT_MAX = 20
/** The flicker luma's eight-bit rounding, which its modification measure discounts. */
const LUMA_STEP_ERROR = 0.5 / 255
/** A gradient past which a thin geometry region's flicker is one, however small. */
const THIN_GEOMETRY_GRADIENT = 0.00007
/** The flickers a still quad counts (`Flicker.count`, its history's count, fading by the
 *  ghosting's share an image) from which its history holds detail under a texel that the jitter
 *  meets at some phases (`swingsRecur`): two, a swing and its return. A shadow, a highlight crossing
 *  it once counts less: a band moving under two texels an image lies within the 3×3 box of the
 *  image before and swings none; a faster one swings once where it leaves, and the count's 3×3
 *  maxima spread the leaving of the quads behind it at the images before, under two once faded. */
const RECURRENT_SWINGS = 2

/** The inputs of the measure: the luma and its history, held onto each other and blurred. */
const inputsText = (rows: LaneRows, t: RejectionTypes) => {
  const { F, V2, V3, V4, cast } = t
  return ` var lumas:PxW2;var prev:array<${V4},${rows}>;var modification:array<${F},${rows}>;var still:array<${F},${rows}>;
 for(var r=0;r<${rows};r++){
  let c=pixel[r];
  prev[r]=${cast(V4, 'flickerAt(back[r],c)')};
  still[r]=${cast(F, '1.0-f32(quadMoving(c))/255.0')};
  // A still quad (standsStill): the image as composed against the last image's, which its flicker
  // history keeps there — the layers over it stand, in both, so no luma was modified since.
  if(phased[r]){
   lumas[r]=${V2}(${cast(F, 'measureLuma(composed[r]*scale)')},prev[r].x*prev[r].x);
   continue;
  }
  let scene=opaque[r]*scale;
  // The flicker luma measured before the translucency, in the gamma space: squared to the measurement's.
  let measured=quadMeasuredLuma(c);
  let inputLuma=measured*measured;
  let change=dot(abs(linearToMeasure(scene)-linearToMeasure(composed[r]*scale)),vec3f(${wgslF32(1 / LUMA_TO_CHANNEL)}));
  modification[r]=${cast(F, `max(max(max(0.0,abs(inputLuma-measureLuma(scene))-${wgslF32(LUMA_STEP_ERROR)}),change),1.0-layers[r].a)`)};
  lumas[r]=${V2}(${cast(F, 'inputLuma')},prev[r].x*prev[r].x);
 }
 // The input and the history each held onto the other, then blurred with the luma's modification.
 var swapped:PxW2;
 for(var r=0;r<${rows};r++){swapped[r]=lumas[r].yx;}
 let around=boxAndPlus3x3W2(lumas);
 let plus=around.plus;
 let crossed=annihilateToGuideW2(lumas,swapped,around.box);
 var held:PxW3;
 for(var r=0;r<${rows};r++){held[r]=${V3}(crossed[r].x,modification[r],crossed[r].y);}
 let filtered=blur3x3W3(held);
 var withHeld:PxW3;
 for(var r=0;r<${rows};r++){withHeld[r]=${V3}(filtered[r].x,held[r].x,filtered[r].z);}
 let box=minMax3x3W3(withHeld);
 var lo:array<${F},${rows}>;var hi:array<${F},${rows}>;var weight:array<${F},${rows}>;
 for(var r=0;r<${rows};r++){lo[r]=box.lo[r].x;hi[r]=box.hi[r].x;weight[r]=select(0.0,relax[r],relaxing&&relax[r]>${wgslF32(1 / THIN_MASK_BITS.most)});}`
}

/** The measure's box, relaxed by the thin geometry, and the energy past it. */
const boxText = (rows: LaneRows, { F, V2 }: RejectionTypes) => ` if(relaxing){
  var kept:PxW1;
  for(var r=0;r<${rows};r++){
   lo[r]=lerpOf(lo[r],box.lo[r].z,weight[r]);hi[r]=lerpOf(hi[r],box.hi[r].z,weight[r]);
   kept[r]=clamp(filtered[r].z,lo[r],hi[r]);
  }
  let keptBox=minMax3x3W1(kept);
  for(var r=0;r<${rows};r++){if(weight[r]>0.0){lo[r]=keptBox.lo[r];hi[r]=keptBox.hi[r];}}
 }
 // In the responsive mode the clamp error follows the blur of the lesser total variation of the input's change and of the input. The mode is the
 // uniform's, so the branch is taken by the whole workgroup together, the network's barriers inside it.
 var variation:array<${F},${rows}>;
 if(shadingResponsive()){
  var pair:PxW2;
  for(var r=0;r<${rows};r++){pair[r]=${V2}(abs(lumas[r].x-crossed[r].x),crossed[r].x);}
  let total=totalVariation3x3W2(pair);
  var least:PxW1;
  for(var r=0;r<${rows};r++){least[r]=min(abs(total[r].x),abs(total[r].y));}
  let blurred=blur3x3W1(least);
  for(var r=0;r<${rows};r++){variation[r]=blurred[r];}
 }
 var energy:PxW2;var delta:array<${F},${rows}>;
 for(var r=0;r<${rows};r++){
  let boxSize=box.hi[r].y-box.lo[r].y;
  let clampError=max(max(Q,variation[r]),boxSize*${wgslF32(FILTERING_WEIGHT * 0.25)})+Q;
  let past=filtered[r].z;
  let clamped=clamp(past,lo[r]-clampError,hi[r]+clampError);
  delta[r]=max(abs(filtered[r].x-past),boxSize*${wgslF32(FILTERING_WEIGHT)}+Q*${wgslF32(2 * FILTERING_WEIGHT)});
  let e=abs(clamped-past);
  energy[r]=${V2}(e,saturate(1.0-max(e,0.0)*(1.0/delta[r])));
 }
 let spread=minMax3x3W2(median3x3W2(energy));`

/** The history update replayed on the luma, what of its gradient is a flicker, and the outputs: the
 *  flicker history of the texels the workgroup writes, and the error and count of every texel of
 *  its tile. */
const replayText = (rows: LaneRows, { F, V2, V4, rcp, cast }: RejectionTypes) => {
  const G = wgslF32(FLICKER_GHOSTING)
  return ` // The history update replayed on the luma, and what of its gradient is a flicker.
 var swing:PxW2;var history:array<${F},${rows}>;var gradient:array<${F},${rows}>;var prevGradient:array<${F},${rows}>;
 var flickered:array<${F},${rows}>;var thinRegion:array<bool,${rows}>;
 for(var r=0;r<${rows};r++){
  let clampBlend=spread.lo[r].y;
  let blendFinal=saturate(1.0-max(spread.hi[r].x,0.0)*(1.0/delta[r]));
  let input=lumas[r].x;let past=lumas[r].y;
  let pastKept=lerpOf(clamp(past,plus.lo[r].x,plus.hi[r].x),past,clampBlend);
  let taken=max(1.0-blendFinal,${G});
  let blended=input*taken-pastKept*(taken-1.0);
  let ghost=input*${G}-past*${wgslF32(FLICKER_GHOSTING - 1)};
  var g=blended-ghost;
  history[r]=sqrt(blended);
  g=sign(g)*max(abs(g)-filtered[r].y,0.0);
  // A still quad's gradient: how far the image lies past the last image's 3×3 box, and the last
  // image past this one's, toward the image; its history keeps the image's luma. Detail under a
  // texel that the jitter meets at some phases is, at the images that meet it, past every value the
  // neighbourhood showed at the images that missed it, and back: a swing either way, whatever the
  // history holds. The replay's gradient, a cut of the history, keeps one sign there — the images
  // that meet the detail fall inside the image's box — and never counts.
  if(phased[r]){
   g=(input-clamp(input,around.box.lo[r].y,around.box.hi[r].y))+(clamp(past,around.box.lo[r].x,around.box.hi[r].x)-past);
   history[r]=sqrt(input);
  }
  // The gradient the history kept, in its eight bits: 127 + 127·g in 255ths.
  let pg=prev[r].y*${wgslF32(255 / 127)}-1.0;
  var within=abs(g)<${wgslF32(GRADIENT_EPSILON)}||abs(pg)<${wgslF32(GRADIENT_EPSILON)};
  thinRegion[r]=false;
  if(relaxing){
   thinRegion[r]=weight[r]>0.0&&(abs(g)>${wgslF32(THIN_GEOMETRY_GRADIENT)}||abs(pg)>${wgslF32(THIN_GEOMETRY_GRADIENT)})&&within;
   within=within&&!thinRegion[r];
  }
  flickered[r]=select(${F}(1.0),${F}(0.0),g*pg>0.0||within||view.params.x!=0.0);
  gradient[r]=g;prevGradient[r]=pg;
  swing[r]=${V2}(min(abs(pg),abs(g))*flickered[r],flickered[r]);
 }
 let spreadSwing=max3x3W2(max3x3W2(swing));
 var out:Flicker;
 for(var r=0;r<${rows};r++){
  // The gradient kept fades by the ghosting's share over an image without a flicker and is dropped at
  // one, so a swing meets the last one however many images back. A moving texel keeps it too: motion
  // drops only the totals it held.
  var newGradient=prevGradient[r]*${wgslF32(FLICKER_GHOSTING - 1)}*(flickered[r]-1.0)+gradient[r];
  var total=prev[r].z*${wgslF32(1 - FLICKER_GHOSTING)}*still[r]+spreadSwing[r].x;
  var count=prev[r].w*${wgslF32(FLICKER_COUNT_MAX * (1 - FLICKER_GHOSTING))}*still[r]+spreadSwing[r].y;
  if(isRestarted(word[r])){newGradient=0.0;total=0.0;count=0.0;}
  let kept=floor(count*${wgslF32(255 / FLICKER_COUNT_MAX)})*${wgslF32(FLICKER_COUNT_MAX / 255)};
  total=total*kept*${rcp}(count);
  let fade=saturate(count*${cast(F, 'select(view.preExposure.z,view.preExposure.w,thinRegion[r])')}-0.5);
  let error=(abs(total*${rcp}(count))+count*${wgslF32(GRADIENT_EPSILON)})*fade;
  out.error[r]=saturate(error*still[r]-modification[r]);
  out.count[r]=kept/${FLICKER_COUNT_MAX}.0;
  if(writes[r]){textureStore(flickerOut,place[r],vec4f(${V4}(history[r],newGradient*${wgslF32(127 / 255)}+${wgslF32(127 / 255)},total,out.count[r])));}
 }
 return out;
}`
}

/**
 * THE FLICKER MEASURE, the first stage of the shading rejection's entry (`rejectionWgsl.ts`), over its
 * tile and its network (`rejectionNetworkWgsl.ts`), as the reference runs it: run only where the level
 * rejects by it (`view.quality.x`) or an analysis view is shown (`flickerMeasured`), else the
 * rejection's flicker error is none. The flicker luma measured on the scene before the translucency, in
 * eight bits (`measureFlickerLumaShader`, `flickerLumaWgsl.ts`), how far the translucency and the
 * rounding modified it — against the scene the composed image held before its layers
 * (`beforeLayers`) —, and the flicker history at the place the texel's surface had in the last
 * image (`flickerAt`, `back`, `analysisHistoriesWgsl.ts`); the rejection's heuristic on that one
 * channel — the input and the history each held onto the other, blurred, the box — relaxed toward
 * the history by the thin geometry's weight —, the clamp error (in the responsive mode widened by the blur of the lesser total
 * variation of the input's change and of the input), the energy past it against the delta,
 * its median then its maximum and minimum —; the history update replayed on it and its gradient,
 * less the luma's modification, against a ghosting update (`FLICKER_GHOSTING`); a flicker where the
 * gradient and the accumulated one have opposite signs past their rounding — or in a thin geometry
 * region, any gradient —, never across a cut; the accumulated one faded by the ghosting's share over
 * every image without a flicker and dropped at one, so a swing back meets the last swing however many
 * images lie between, at any frame rate, until it fades; its swing and its count spread by their 3×3
 * maxima twice, added to the history's faded totals (none where the texel moves or is disoccluded: a
 * moving texel keeps its gradient); the error, the mean swing plus the count's rounding, faded in
 * over the flicker period — a lone step, a shadow crossing a still road, counts one flicker, under
 * the fade —, kept to still texels less the luma's modification.
 * A still quad (`phased`, `standsStill`) is measured on the images alone, whatever its history
 * holds: the image as composed against the last image's luma, which its flicker history keeps there
 * in place of the replayed one, no modification — the layers over it stand in both —, its gradient
 * how far each lies past the other's 3×3 box. Detail under a texel that the jitter meets at some
 * phases swings either way between the images that meet it and those that miss it, whose count
 * `swingsRecur` reads; a band moving under two texels an image swings none.
 * It takes the lanes' texels as the rejection loaded them (`pixel` the texel read, `place` the one
 * written, `writes` whether this workgroup writes it, the reprojection `word`, the scene colour
 * `opaque` before the translucency's layers and `composed` after, the `layers`, whether each quad
 * stands still), the thin geometry's relaxation, and returns the error and the count of each texel
 * of the tile — the ones it only reads too —, writing the flicker history of the texels the
 * workgroup writes.
 */
export const flickerMeasureWgsl = (
  t: RejectionTypes,
  wave?: Wave,
  rows: LaneRows = LANE_ROWS_GUARANTEED,
) => {
  const { F, S } = t
  return wgslBlock(
    `FLICKER_MEASURE${S}${rowsSuffix(rows)}_WGSL`,
    [
      ...networkOf(t, wave, rows),
      ...annihilateWgsl(t, wave, rows),
      colorSpacesWgsl(t),
      safeRcp,
      TAA_VIEW_WGSL,
      FLICKER_GATES_WGSL,
      REPROJECTED_FLAGS_WGSL,
      DISPLAY_STEP_ERROR_WGSL,
    ],
    `struct Flicker{error:array<${F},${rows}>,count:array<${F},${rows}>}
/** Whether a still quad's count of flickers (Flicker.count, a share of its most) holds ${RECURRENT_SWINGS} of them. */
fn swingsRecur(count:${F})->bool{return count>=${wgslF32(RECURRENT_SWINGS / FLICKER_COUNT_MAX)};}
fn measureFlicker(pixel:array<vec2i,${rows}>,place:array<vec2i,${rows}>,writes:array<bool,${rows}>,word:array<u32,${rows}>,opaque:array<vec3f,${rows}>,composed:array<vec3f,${rows}>,layers:array<vec4f,${rows}>,back:array<vec2f,${rows}>,relax:array<${F},${rows}>,relaxing:bool,scale:f32,phased:array<bool,${rows}>)->Flicker{
${[inputsText(rows, t), boxText(rows, t), replayText(rows, t)].join('\n')}`,
  )
}
