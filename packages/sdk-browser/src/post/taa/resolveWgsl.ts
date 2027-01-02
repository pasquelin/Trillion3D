import { taaPrelude } from './shaderWgsl.ts'
import { taaAlignmentToldWgsl, taaWindowWgsl } from './filterWeights.ts'
import { layerText, taaStores } from './layers.ts'
import { HALF_MAX, MAX_10_BIT_FLOAT } from '../../../../math/src/constants.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import {
  ditherIntoFloat,
  FULL_PRECISION,
  LARGEST_SCENE_COLOR,
  type Precision,
} from './colorSpaceWgsl.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import type { Wave } from './waveOps.ts'
import { updateLanesOf, updateTileOf } from './updateTile.ts'
import { ANTI_ALIAS_NEUTRAL } from './spatialAntiAliasingWgsl.ts'
import { TILE_CLAMP_WGSL } from './tileWgsl.ts'
import { FIRST_ANALYSIS_VIEW } from './rejectionShared.ts'
import { REJECTION_BITS } from './rejectionBits.ts'
import { REPROJECTION_FIELD_WGSL } from './reprojectionFieldWgsl.ts'
import { REPROJECTED_FLAGS_WGSL } from './reprojectWgsl.ts'
import { ANALYSIS_READ_WGSL } from './analysisGridWgsl.ts'
import { OWN_TEXEL_SLIDE } from './historyWgsl.ts'

/** How far the kernel's samples lie from the texel `k` on each axis, in render texels: its
 *  neighbours toward the pixel and the corner (`side`). */
const KERNEL_STEP = 1

/**
 * @internal How far past a surface's edge, in render pixels on each axis, the resolve can carry its
 * colour: a texel draws its surface up to half a pixel off its centre (`taaJitter`, offsets in
 * (−0.5, 0.5)), the kernel reaches it from the texel `k` (`KERNEL_STEP`), and a display pixel's
 * centre lies up to half a texel off `k` (`ko`). In display pixels on a frame drawn `render` wide and
 * shown `display` wide: `taaReachPixels`. Read by name by `surfaceReach.test.ts`.
 */
export const TAA_SURFACE_REACH = 0.5 + KERNEL_STEP + 0.5

/** @internal `TAA_SURFACE_REACH` in display pixels, whole, of a frame drawn `render` pixels wide and
 *  shown `display` wide: what the ghost proofs allow a mover's edge (`tests/gpu/ghost/ghostPasses.ts`,
 *  `edgeReach`). Read by name by them and by `surfaceReach.test.ts`. */
export const taaReachPixels = (render: number, display: number) =>
  ceilDiv(TAA_SURFACE_REACH * display, render)

/**
 * The kernel of the current image around render texel `k`, the display pixel's centre `ko` off it in
 * render pixels: five samples — `k`, its neighbours toward the pixel on each axis, and, where the level
 * moves the far neighbour (`view.quality.z`), for each axis the corner toward the pixel where the pixel
 * lies a quarter texel or more off `k` on it, else that axis' far neighbour, the corner counted once; else
 * each axis' far neighbour, a plus. Each weighs its spatial weight at its offset `d − ko` at the footprint
 * `factor` (`taaWindow`, a minimal contribution of 0.005) times its tone weight; the five's box is the
 * clamp box. Every sample is held below the largest small float, as the stored history is; the display
 * layers follow the colour's weights, their boxes the five's. The five are placed each where it lies, one
 * after the other: every lane runs the same five, whatever its pixel — a 3 × 3 walk that skips four would
 * run all nine on a wave whose lanes skip different ones.
 *
 * A sample of another surface than the one the pixel follows (`otherSurface`) boxes toward the
 * kernel's centre by the share of the history pixel its surface cannot cover, a straight edge running
 * between the two samples (`boxedTowardCentre`): on a moving edge the box holds the pixel's own
 * surface and as much of the other as such an edge can give the pixel. A history holding the edge's
 * coverage, brought along the exact motion, is kept, and the edge accumulates as at rest — the box of
 * the pixel's surface alone held the history to this image's samples, and the jitter drew the edge
 * as a staircase of render pixels that moved image after image —; the light history of a background
 * a dark mover covers passes on the mover's border no further than such an edge allows — not at all
 * where the pixel lies half a history pixel or more behind the mover's outermost sample (#1598).
 * Each sample's weight in the kernel's colour is kept. Where nothing moves apart, every sample is
 * the pixel's surface and the box is the five's, bit for bit.
 */
const kernelText = (filtered: boolean, p: Precision) => {
  const { F, V2, V4, S } = p
  const bound = S ? `${wgslF32(HALF_MAX)}` : 'RANGE_BOUND'
  // The five offsets; the fifth is the corner again where both axes take it, and weighs nothing.
  const offsets = [
    'vec2i(0)',
    'vec2i(side.x,0)',
    'vec2i(0,side.y)',
    'select(vec2i(-side.x,0),side,cornerX)',
    'select(vec2i(0,-side.y),side,cornerY)',
  ]
  // Each sample's offset and texel, which the box's shares read before the samples are placed.
  const placed = offsets.map((d, s) => `let tapD${s}=${d};let tapAt${s}=clampTexel(k+tapD${s});`)
  const labels = [1, 2, 3, 4].map((s) => `otherSurface(tapAt${s},followed,surfacesApart)`)
  // The centre is the pixel's own sample, boxed as it is; the others box toward it as far as their
  // surface cannot cover the pixel (`toCentre`), not at all where they show the pixel's.
  const other = (slot: number) => (slot ? `${F}(toCentre.${'xyzw'[slot - 1]})` : `${F}(0.0)`)
  const boxed = (slot: number) => (slot === 0 ? 'sample' : 'mix(sample,centre,other)')
  const tap = (slot: number) => `  {
  let d=tapD${slot};
  let at=tapAt${slot};
  let sample=${V4}(min(sceneColorAt(at),vec4f(inputMost)));
  let offset=${V2}(d)-ko;
  let weight=${slot === 4 ? `select(${F}(1.0),${F}(0.0),cornerX&&cornerY)*` : ''}taaWindow${S}(dot(offset,offset)*footprint)*toneWeight${S}(sample.rgb);
  let other=${other(slot)};let boxed=${boxed(slot)};${slot === 0 ? 'centre=sample;' : ''}
  sum+=sample*weight;total+=weight;lo=min(lo,boxed);hi=max(hi,boxed);
${layerText(filtered, 'tap', V4)}${slot === 0 ? layerText(filtered, 'centre', V4) : ''} }
`
  return ` var sum=${V4}(0.0);var total=${F}(0.0);var lo=${V4}(${bound});var hi=${V4}(-${bound});var centre=${V4}(0.0);
${layerText(filtered, 'vars', V4)} let side=select(vec2i(${KERNEL_STEP}),vec2i(-${KERNEL_STEP}),ko<${V2}(0.0));let square=abs(ko)>=${V2}(0.25);
 let footprint=factor*factor;let inputMost=${wgslF32(MAX_10_BIT_FLOAT)};let movesFar=view.quality.z!=0.0;
 let cornerX=movesFar&&square.x;let cornerY=movesFar&&square.y;let surfacesApart=view.layers.z!=0.0;
 ${placed.join('')}
 // How far each other sample boxes as the centre, the pixel's centre placed as it lies before the
 // anti-aliaser's shift: worked out only where some sample shows another surface — never on a still
 // image, whose labels are all none (\`otherSurface\`).
 let labels=vec4f(${labels.join(',')});var toCentre=vec4f(0.0);
 if(any(labels>vec4f(0.0))){toCentre=boxedTowardCentre(ratio*(vec2f(ko0)+vec2f(at-k))*vec2f(side),ratio,labels,cornerX,cornerY);}
${offsets.map((_, slot) => tap(slot)).join('')} let filtered=min(sum/total,${V4}(${F}(min(${wgslF32(LARGEST_SCENE_COLOR)},${wgslF32(HALF_MAX)}))));
${layerText(filtered, 'scaled', V4)}`
}

/** A view's store to its own target, at the history's size (`viewText`). */
const VIEW_STORE =
  ' if(all(hp<vec2i(textureDimensions(viewOut)))){textureStore(viewOut,hp,vec4f(shownColor));}\n'

/** A diagnostic view's output (`view.params.w`): the image received at the render texel `at` the
 *  display pixel falls in, held below the largest small float as the kernel holds its samples (1);
 *  the rejections the blend applies, apart (2, `rejectionShown`); the validity written (3); from
 *  `FIRST_ANALYSIS_VIEW`, the analysis view the rejection's words hold, raw (`rejectionWgsl.ts`).
 *  The `viewed` program stores it to the view's own target (`viewOut`), the colour left as the
 *  beauty blends it (`shownColor`, which the half-size image is made of); the others put it in
 *  place of the colour. */
const viewText = ({ V3, V4 }: Precision, viewed: boolean) => {
  const shown = viewed ? 'shownColor' : 'color'
  return ` let shown=u32(view.params.w);
${viewed ? ' var shownColor=color;\n' : ''} if(shown==1u){${shown}=${V4}(min(sceneColorAt(at),vec4f(inputMost)));}
 else if(shown==2u){${shown}=${V4}(rejectionShown(lowFrequency,upscale,offScreen),1.0);}
 else if(shown==3u){${shown}=${V4}(${V3}(validity),1.0);}
 else if(shown>=${FIRST_ANALYSIS_VIEW}u){${shown}=${V4}(${V3}(rejected.rgb),1.0);}
${viewed ? VIEW_STORE : ''}`
}

/**
 * The place of lane `t` in its tile, `x` across and `y` down: the lowest bit of `t` is the lowest of
 * `x`, the next the lowest of `y`, the two after the others of `x`, then those of `y` — the lanes
 * whose places differ by one pixel across or down are the lanes that differ in one of their lowest
 * four bits, so the 2×2 of a half-size texel is four lanes of consecutive places, and its mean two
 * exchanges (`halfText`). A wave of 32 lanes covers 8 across and 4 down, one of 16 lanes 8 and 2.
 */
const LANE_PIXEL = `fn lanePixel(t:u32)->vec2i{
 return vec2i(i32((t&1u)|((t>>1u)&6u)),i32(((t>>1u)&1u)|((t>>3u)&6u)));
}
`

/** What the rejection view (2, `taa-rejection`) shows of the two factors that take a pixel's
 *  history away, raw: red the share the shading rejection keeps (`kept`, the analysis's low
 *  frequency rejection), green the share the reprojection's magnification keeps (`magnified`, the
 *  inverse of the field's stretch: a history stretched over more pixels holds fewer samples each),
 *  blue the share the blend applies, the least of the two; black off screen. A pixel only the
 *  shading rejects is green, one only magnified red. */
const rejectionShownText = ({ F, V3 }: Precision) =>
  `fn rejectionShown(kept:${F},magnified:${F},offScreen:bool)->${V3}{
 let shading=select(kept,${F}(0.0),offScreen);let magnification=select(magnified,${F}(0.0),offScreen);
 return ${V3}(shading,magnification,min(shading,magnification));
}
`

/** What the update is made for beside its layers: the format of the validity it stores to, whether
 *  it writes the half-size image (`halfOut`), whether it stores a diagnostic view to the view's own
 *  target (`viewed`, `viewOut`), whether it takes the water's samples where they were read (`placed`), the wave variant it runs
 *  as (`Wave`), none the plain program. */
export interface UpdateOptions {
  validity?: GPUTextureFormat
  half?: boolean
  viewed?: boolean
  placed?: boolean
  wave?: Wave
  /** The precision of its colours and weights (`Precision`). */
  precision?: Precision
  /** Whether it reads the history's validity by one bilinear tap (`historyReadWgsl`). */
  oneTap?: boolean
}

/** The entry of the update: the tile of the workgroup `wg`, the lane `lane` in it. A wave program
 *  fixes the subgroup it runs as — a workgroup of its lanes, its size pinned where the adapter
 *  runs others (`Wave.pinned`) — and takes its lane from the subgroup (`subgroup_invocation_id`);
 *  the plain one from the workgroup's index. */
const updateEntry = (wave: Wave | undefined, half: boolean) =>
  wave
    ? `enable subgroups;
${wave.pinned ? 'enable subgroup_size_control;\n' : ''}diagnostic(off,subgroup_uniformity);
@compute @workgroup_size(${wave.lanes})${wave.pinned ? ` @subgroup_size(${wave.lanes})` : ''}
fn resolve(@builtin(workgroup_id) wg:vec3u,@builtin(subgroup_invocation_id) lane:u32){`
    : `${half ? `var<workgroup> halfTile:array<vec4f,${updateLanesOf(wave)}>;\n` : ''}@compute @workgroup_size(${updateLanesOf(wave)})
fn resolve(@builtin(workgroup_id) wg:vec3u,@builtin(local_invocation_index) lane:u32){`

/**
 * The half-size image of the colour just stored: each texel the mean of the four pixels it covers,
 * written by the lane of the pixel at its top left. The colour is scaled by a quarter first, as
 * the pixels come to be added, then added to the lane's whose place differs in the lowest bit of
 * its lane (the pixel across) and, the sums added, in the next (the pixel down). A wave program
 * exchanges through the subgroup; the plain one through workgroup memory, a barrier between every
 * write and read of it, a lane reading what the four in its place wrote. The lanes of a tile
 * outside the history hold the colour their clamped reads made, as the lanes of the edge's. The
 * image is the one shown, `source`: the colour, or the view a `viewed` program shows.
 */
const halfText = (wave: Wave | undefined, { V4 }: Precision, source: string) => {
  // A value crosses lanes as 32-bit floats, which hold a half exactly; it is added in the precision.
  const exchange = (mask: number) =>
    wave
      ? `  mean+=${V4}(subgroupShuffleXor(vec4f(mean),${mask}u));\n`
      : `  halfTile[lane]=vec4f(mean);\n  workgroupBarrier();\n  mean+=${V4}(halfTile[lane^${mask}u]);\n  workgroupBarrier();\n`
  return `  var mean=${source}*0.25;
${exchange(1)}${exchange(2)}  let quad=hp>>vec2u(1u);
  if(((hp.x|hp.y)&1)==0&&all(quad<vec2i(textureDimensions(halfOut)))){textureStore(halfOut,quad,vec4f(mean));}
`
}

/** What the stages of the update's text share: the precision and the form of the program. */
interface UpdateText {
  readonly p: Precision
  readonly filtered: boolean
  readonly historyFormat: GPUTextureFormat
  readonly wave: Wave | undefined
  readonly half: boolean
  readonly viewed: boolean
  readonly placed: boolean
}

/**
 * How far render texel `c` shows another surface than the one a pixel follows, `followed` its
 * vector, on an image where surfaces may move apart (`apart`, `TaaView.layers.z`), 0 else, nothing
 * read. A texel that took a neighbour's motion — a far surface beside a nearer one, the dilation
 * giving it the nearer's — says by its reprojection edge how far its own motion lay from it
 * (`reprojectionEdge`, 1 where it took none): its colour is the far surface's. Then it shows the
 * pixel's surface where its vector is not the pixel's — the pixel follows the far surface too —,
 * another where it is: the pixel follows the nearer. Its vector is read only there; a texel that
 * took no other's motion is the pixel's surface, as the five samples' box always took it.
 */
const OTHER_SURFACE = `fn otherSurface(c:vec2i,followed:vec2f,apart:bool)->f32{
 if(!apart){return 0.0;}
 let far=1.0-reprojectionEdge(sceneWordAt(c));
 if(far<=0.0){return 0.0;}
 let delta=abs(pixelVelocity(decodeVector(textureLoad(vectors,c,0).r)-followed));
 let differs=1.0-saturate(1.1-dot(delta,vec2f(1.1)));
 return abs(far-differs);
}
`

/**
 * How far each of the kernel's four other samples boxes as its centre (`kernelText`): its label
 * (`labels`, how far it shows another surface than the pixel follows, `otherSurface`) times the share
 * of the history pixel that surface cannot cover. The centre sample shows the pixel's surface and
 * such a sample the other, so a straight edge runs between them; the most of the pixel such an edge
 * gives the other surface, the samples showing what they show, is the share the box lets a history
 * keep of it: a history holding the edge's coverage is never clipped, one holding more than any such
 * edge allows is, at once (#1598). The pixel is a square a history pixel wide whose centre lies
 * `toward` history pixels past the centre sample toward the kernel's near sample on each axis, the
 * samples a render pixel, `ratio` history pixels, apart. With a and b its two components, the near
 * samples at +x and +y, the share the edge leaves the other surface:
 * - a near sample alone: 1/2 + a, the edge across that axis through the centre sample — the samples
 *   of the other axis, the pixel's surface, hold it from leaning;
 * - both near samples: all but the triangle the edge cuts off the centre's corner, 2(1/2 − a)(1/2 − b)
 *   at the least, the edge through the centre sample at the slope (1/2 − b)/(1/2 − a);
 * - a near sample, the corner and the other near sample the pixel's surface, the pixel wholly past the
 *   centre sample on one axis: no more than the pixel's part past the diagonal through the centre and
 *   corner samples, 1 − t²/2 on the near sample's side of it and t²/2 on the other, t = 1 − |a − b|;
 * - a far sample: 1/2 − a, the edge across its axis through the centre sample;
 * - the corner alone: the triangle the edge through both near samples cuts off the pixel's corner,
 *   (a + b + 1 − ratio)²/2.
 * Exact at a history twice the render's side, but where a near sample alone shows the other surface
 * beside a corner and a far sample of the pixel's: the edge then runs no closer than through those
 * two, inside the diagonal, which bounds it. About seventy operations, at a pixel some sample of
 * which shows another surface; none read.
 */
const BOXED_TOWARD_CENTRE = `fn boxedTowardCentre(toward:vec2f,ratio:f32,labels:vec4f,cornerX:bool,cornerY:bool)->vec4f{
 let alone=saturate(vec2f(0.5)+toward);
 var near=vec2f(1.0)-(vec2f(1.0)-alone)*(vec2f(1.0)-labels.yx*saturate(2.0*toward.yx));
 if(cornerX||cornerY){
  let cornerLabel=select(labels.w,labels.z,cornerX);
  let held=(1.0-cornerLabel)*(vec2f(1.0)-labels.yx)*select(0.0,1.0,max(toward.x,toward.y)>=0.5);
  let t=saturate(vec2f(1.0)-abs(toward-toward.yx));
  near=min(near,mix(vec2f(1.0),select(0.5*t*t,vec2f(1.0)-0.5*t*t,toward>=toward.yx),held));
 }
 let cut=saturate(toward.x+toward.y+1.0-ratio);
 let corner=0.5*cut*cut;
 let far=saturate(vec2f(0.5)-toward);
 return labels*(vec4f(1.0)-vec4f(near,select(far.x,corner,cornerX),select(far.y,corner,cornerY)));
}
`

/** The entry and the history pixel a lane takes: its place, its uv and the render texel it falls in. */
const updateHeadText = ({ p, wave, half }: UpdateText) => {
  const { F } = p
  return `${LANE_PIXEL}${rejectionShownText(p)}${OTHER_SURFACE}${BOXED_TOWARD_CENTRE}${updateEntry(wave, half)}
 let ratio=view.viewport.x*view.render.z;let ratioP=${F}(ratio);
 let hp=vec2i(wg.xy)*vec2i(${updateTileOf(wave).join(',')})+lanePixel(lane);
 let pixel=vec2f(hp)+vec2f(0.5);
 let uv=pixel*view.viewport.zw;
 let screen=uvToNdc(uv);
 var ppco=uv*view.render.xy+vec2f(view.jitter.x,-view.jitter.y);
 let at=clampTexel(vec2i(ppco));
 // @cut head keep: if(f32(at.x)+f32(uv.x)+f32(screen.x)<-1e30){textureStore(validityOut,hp,vec4f(1.0));}`
}

/** The texel the reprojection field's boundary sends the pixel to, and the pixel's place in it. */
const updateFieldText = ({ p }: UpdateText) => {
  const { V2 } = p
  return ` // The history pixel's place in its render texel, before the anti-aliaser moves the kernel.
 let ko0=${V2}(ppco-(floor(ppco)+0.5));
 let field=view.fraction.w!=0.0;
 var dilatedAt=at;
 var coordinate=ko0;
 if(field){
  let boundaryWord=textureLoad(boundary,at,0).r;
  if(boundaryWord!=NO_BOUNDARY_WORD){
   let offset=decodeReprojectionOffset(boundaryWord);
   let inside=historyWithinBoundary(vec2f(ko0),decodeReprojectionBoundary(boundaryWord),1.0/ratio);
   let applied=select(-offset,offset,inside);
   dilatedAt=clampTexel(at+applied);
   coordinate=ko0-${V2}(applied);
  }
 }
 // @cut field keep: if(f32(dilatedAt.x)+f32(dilatedAt.y)+f32(coordinate.x)+f32(coordinate.y)+f32(ko0.x)<-1e30){textureStore(validityOut,hp,vec4f(1.0));}`
}

/** The analysis the pixel reads: its rejection, the bits of its rejection and of its reprojection
 *  word (those of the texel the field sends it to), its vector, dilated and moved by the field, its
 *  anti-aliaser word. */
const updateAnalysisText = ({ p }: UpdateText) => {
  const { F, V2, V4 } = p
  return ` let rejected=${V4}(analysisAt(at));
 var lowFrequency=rejected.r;var clampLift=rejected.g;var validityDrop=rejected.b;
 let ownBits=u32(round(f32(rejected.a)*255.0));var bits=ownBits;
 let word=sceneWordAt(dilatedAt);
 var vector=decodeVector(textureLoad(vectors,dilatedAt,0).r);
 // The vector of the surface the pixel follows, which the kernel's box tells the others' from.
 let followed=vector;
 var upscale=${F}(1.0);
 if(field){
  // The texel the field sends the pixel to: its own, off every depth edge, whose words are read.
  var dilated=rejected;
  if(any(dilatedAt!=at)){dilated=${V4}(analysisAt(dilatedAt));}
  lowFrequency=min(lowFrequency,dilated.r);clampLift=min(clampLift,dilated.g);validityDrop=max(validityDrop,dilated.b);
  bits=u32(round(f32(dilated.a)*255.0));
  // A hole-filled texel's jacobian was written zero by the reprojection.
  let jacobianHere=decodeReprojectionJacobian(textureLoad(jacobian,dilatedAt,0).r);
  let j0=${V2}(jacobianHere.j0);let j1=${V2}(jacobianHere.j1);
  vector+=screenVelocity(vec2f(coordinate.x*j0+coordinate.y*j1));
  upscale=${F}(1.0/reprojectionUpscale(TaaJacobian(vec2f(j0),vec2f(j1))));
 }
 var antiAliased=vec2u(${ANTI_ALIAS_NEUTRAL}u,0u);
 if(view.quality.y!=0.0){antiAliased=textureLoad(antiAliasing,at,0).rg;}
 // @cut analysis keep: if(f32(lowFrequency)+f32(clampLift)+f32(validityDrop)+f32(bits)+f32(vector.x)+f32(vector.y)+f32(upscale)+f32(antiAliased.x)+f32(antiAliased.y)+f32(dilatedAt.x)<-1e30){textureStore(validityOut,hp,vec4f(1.0));}`
}

/** Where the history pixel was, whether it restarts, and the history read there. */
const updatePastText = ({ p }: UpdateText) => {
  const { F, V4, S } = p
  return ` let prevScreen=screen-vector;
 // The speed the weight clamp reads: the vector's span over the history's size, twice the history pixels slid.
 let slid=length(vector*view.viewport.xy);
 let speed=${F}(slid);
 let offScreen=view.params.x!=0.0||max(abs(prevScreen.x),abs(prevScreen.y))>=1.0;
 // The frame to resurrect from, where the analysis found it holds the history better: every texel
 // of a resurrected grid texel, whose words are that frame's — on the grid of 2×2 the analysis
 // resurrects only a quad whose texels restart alike (\`quadRestartsAlike\`).
 let resurrected=(bits&${REJECTION_BITS.resurrected}u)!=0u;
 let disoccluded=!offScreen&&isRestarted(word);
 // A disoccluded pixel restarts its history, unless the frame it is resurrected from holds it.
 let restarts=offScreen||(disoccluded&&!resurrected);
 // On the grid of 2×2 a texel that restarts, not resurrected, takes no lift and the whole validity
 // drop, its own alone: its quad and the grid texels around keep theirs (the step 1 wrote them so).
 // Where the field sends the pixel to another texel, the pixel's own texel restarting does as well:
 // the step 1 takes the least lift and the most drop of the two.
 if(view.shadingStep.x!=1.0){
  var reset=isRestarted(word)&&!resurrected;
  if(any(dilatedAt!=at)){reset=reset||(isRestarted(sceneWordAt(at))&&(ownBits&${REJECTION_BITS.resurrected}u)==0u);}
  if(reset){clampLift=${F}(0.0);validityDrop=${F}(1.0);}
 }
 let noise=${F}(antiAliased.y)/255.0;
 let prevUv=clamp(ndcToUv(prevScreen),0.5*view.viewport.zw,vec2f(1.0)-0.5*view.viewport.zw);
 var past=TaaPast${S}(${V4}(0.0),${V4}(0.0));
 let pastRead=!(lowFrequency<=0.0||offScreen);
 // A pixel that slides none (\`OWN_TEXEL_SLIDE\`) reads its own texel of the last image's frame: the
 // Catmull-Rom's read at its centre, two loads for ten taps (\`historyAt\`).
 let ownTexel=(slid<${wgslF32(2 * OWN_TEXEL_SLIDE)})&&!resurrected;
 if(pastRead&&ownTexel){past=historyAt${S}(hp);}
 if(pastRead&&!ownTexel){past=historyRead${S}(prevUv,resurrected);}
 // @cut past keep: if(f32(past.color.x)+f32(past.color.y)+f32(past.color.z)+f32(past.color.w)+f32(past.tag.x)+f32(speed)+f32(noise)+select(0.0,1.0,restarts)+select(0.0,1.0,disoccluded)+f32(lowFrequency)+f32(antiAliased.x)<-1e30){textureStore(validityOut,hp,vec4f(1.0));}`
}

/** The steepest slope of the kernel, in history pixels a render pixel, where the texel told a place. Where
 *  none is told, every pixel of a phase has its samples at the same places. Bent by the water, each pixel
 *  has places of its own: at a history four times the render's side some seven a cycle fall under the
 *  kernel, too few to weigh alike from one pixel to the next, and the bed's edges alternated (#1774). */
const TOLD_SLOPE = 2.2

/** The kernel's centre — moved, in a `placed` program, by how far off its centre the render texel the pixel falls in sampled its
 *  colour (`samplePlaceWgsl.ts`) —, and the image's and the history's weights. */
const updateWeightsText = ({ p, placed }: UpdateText) => {
  const { F, V2, S } = p
  const slope = placed ? 'slope' : 'ratioP'
  const align = (d2: string) =>
    placed ? `taaAlignmentTold${S}(${d2},told.z!=0.0)` : `taaAlignment${S}(${d2})`
  return ` let shiftShare=select(saturate(1.0-lowFrequency*4.0),1.0,restarts);
 ppco+=vec2f(${V2}(decodeAntiAliasOffset(antiAliased.x))*shiftShare);${placed ? `\n let told=toldPlace(sceneWordAt(at));ppco-=told.xy;let bent=any(told.xy!=vec2f(0.0));\n let slope=select(ratioP,min(ratioP,${F}(${TOLD_SLOPE})),bent);` : ''}
 let k=clampTexel(vec2i(ppco));
 let ko=${V2}(ppco-(floor(ppco)+0.5));
 let d2=dot(ko,ko);
 let hysteresis=${F}(historyHysteresis());
 let minRejection=select(1.0-min(lowFrequency,upscale),1.0,offScreen);
 let coarseCurrent=${align('d2')}*hysteresis;
 let idealCurrent=${align('d2*ratioP*ratioP')}*hysteresis;
 let held=min(past.tag.r,1.0-${F}(rejectedValidityDrop())*validityDrop);
 let refiningShare=select(1.0,idealCurrent/(held+idealCurrent),held+idealCurrent>0.0);
 let rejectedPrev=min(coarseCurrent*prevMultiplier${S}(minRejection),1.0);
 let refiningPrev=min(coarseCurrent*prevMultiplier${S}(refiningShare),1.0);
 let refining=min(select(${F}(1.0),${F}(0.0),rejectedPrev<refiningPrev),saturate(held*${F}(historySamples())));
 let kernelLerp=select(saturate(lowFrequency*16.0-13.0)*refining,0.0,restarts);
 let factor=mix(1.0-0.5*noise,${slope},kernelLerp);
 let align=mix(${F}(1.0),${slope},kernelLerp);
 let currentWeight=${align('d2*align*align')}*hysteresis;
 // The most whole histories the history weighs: one, more where the pixel and its view stand (\`stillReach\`).
 let reach=${F}(stillReach(f32(speed),f32(held),isAnimated(word)));
 var prevWeight=min(select(coarseCurrent,currentWeight,currentWeight>0.0)*prevMultiplier${S}(minRejection),held*reach);
 prevWeight=min(prevWeight,reach-currentWeight);
 // @cut weights keep: if(f32(prevWeight)+f32(currentWeight)+f32(factor)+f32(minRejection)+f32(refining)+f32(held)+f32(reach)+f32(ko.x)+f32(ko.y)+f32(k.x)+f32(k.y)+f32(past.color.x)+f32(past.tag.x)<-1e30){textureStore(validityOut,hp,vec4f(1.0));}`
}

/** @internal The WGSL of the history's colour `c`, a `vec3f`, rounded by the draw `e` into `historyFormat`
 *  and held within the largest small float, in the precision `p`'s type: rounded and cut in 32 bits
 *  (`ditherIntoFloat`), so the store — and a 16-bit program's conversion before it — takes a value
 *  it holds as it is, and no rounding is left to the device. */
export const historyColorText = (
  c: string,
  e: string,
  historyFormat: GPUTextureFormat,
  { V3 }: Precision,
) =>
  `${V3}(clamp(${ditherIntoFloat(c, e, historyFormat)},vec3f(0.0),vec3f(${wgslF32(Math.min(MAX_10_BIT_FLOAT, HALF_MAX))})))`

/** The kernel, the history held to its box, the validity, and the blend rounded stochastically
 *  into the history's format as every device stores it (`historyColorText`): in 16 bits, the blend's
 *  colour is made again in 32 bits from its two weights, which are 32-bit already. The rounding draws
 *  by the pixel and the image's draw index (`view.draws.x`, `guideDrawOf`), as the shading history's
 *  does (`keptGuide`, `guideWgsl.ts`): a pixel that met its draws again every eight images (the
 *  image's rank among eight, `view.jitter.w`) was left gaps no image's share of a step crosses: at
 *  the image's whole weight, 1/16, a history `g` steps of its format off a still image moves a step
 *  toward it only where a draw passes `1 − g/16`, so a pixel whose eight draws all fall under 15/16
 *  — six in ten — stopped a step or more short of it, three where they fall under 3/4, an error no
 *  later image took back. */
const updateBlendText = ({ p, filtered, historyFormat }: UpdateText) => {
  const { F, V4, S } = p
  const colour = S
    ? 'vec3f(blended.rgb)*(wh*blendScale)+vec3f(filtered.rgb)*(wc*blendScale)'
    : 'color.rgb'
  return `${kernelText(filtered, p)}
 // @cut kernel keep: if(f32(filtered.x)+f32(filtered.y)+f32(filtered.z)+f32(lo.x)+f32(hi.y)+f32(total)+f32(past.color.x)+f32(past.tag.x)+f32(prevWeight)+f32(currentWeight)<-1e30){textureStore(validityOut,hp,vec4f(1.0));}
 let clamped=clamp(past.color,lo,hi);
 let boxed=(1.0-clampLift)*toneWeight${S}(clamped.rgb);let lifted=clampLift*toneWeight${S}(past.color.rgb);
 let liftScale=safeRcp${S}(boxed+lifted);
 let blended=clamped*(boxed*liftScale)+past.color*(lifted*liftScale);
 let prevLuma=luma4${S}(blended.rgb);let nowLuma=luma4${S}(filtered.rgb);
 // Held from zero: WGSL leaves 0/0 indeterminate, where a black pixel's two lumas are both zero.
 let stable=abs(nowLuma-prevLuma)/max(max(nowLuma,prevLuma),${wgslF32(p.tiny)});
 prevWeight=min(prevWeight,max(1.0-${F}(movingValidityDrop())*saturate(speed*${F}(movingSpeedInverse())),stable)*reach);
 // The validity counts one whole history at most: a history that reaches further is whole.
 let validity=min(ceil(255.0*(currentWeight+prevWeight))/255.0,1.0);
 // @cut clamp keep: if(f32(blended.x)+f32(blended.y)+f32(blended.z)+f32(validity)+f32(prevWeight)+f32(currentWeight)+f32(stable)+f32(filtered.x)+f32(nowLuma)<-1e30){textureStore(validityOut,hp,vec4f(1.0));}
 // The blend's weights in 32 bits, against extreme differences.
 let wh=f32(prevWeight*toneWeightOfLuma4${S}(prevLuma));let wc=f32(currentWeight*toneWeightOfLuma4${S}(nowLuma));
 let blendScale=safeRcp(wh+wc);
 let whScaled=${F}(wh*blendScale);let wcScaled=${F}(wc*blendScale);
 var color=blended*whScaled+filtered*wcScaled;
 // @cut blend keep: if(f32(color.x)+f32(color.y)+f32(color.z)+f32(color.w)+f32(validity)<-1e30){textureStore(validityOut,hp,vec4f(1.0));}
 // One draw a pixel and an image, by the image's draw index as the shading history draws (\`keptGuide\`).
 let random=frameRandom(hp,view.draws.x).x;
 color=${V4}(${historyColorText(colour, 'random', historyFormat, p)},color.a);
 // @cut dither keep: if(f32(color.x)+f32(color.y)+f32(color.z)+f32(color.w)+f32(validity)<-1e30){textureStore(validityOut,hp,vec4f(1.0));}`
}

/** The diagnostic view's output, the layers, the stores of the frame and the half-size image. */
const updateStoreText = ({ p, filtered, wave, half, viewed }: UpdateText) => {
  const { V4 } = p
  return `${viewText(p, viewed)}${layerText(filtered, 'kept', V4)} if(all(hp<vec2i(textureDimensions(historyOut)))){
${taaStores(filtered)} }
 // @cut stored keep: if(f32(color.x)+f32(validity)<-1e30){textureStore(validityOut,hp,vec4f(1.0));}
${half ? halfText(wave, p, viewed ? 'shownColor' : 'color') : ''}}`
}

/**
 * The history update, per HISTORY pixel, the one program of every render scale and every history
 * size — a frame drawn at the display's size and a history at the display's are the ratio one of
 * them: the history at its own size (`view.viewport`, the display's or twice it), the current image
 * and the render-resolution analysis at render size (`view.render`). A compute dispatch over the
 * history in tiles of 8 across (`lanePixel`): 64 lanes and 8 down for the plain program, a subgroup's
 * lanes and that over 8 down for a wave one. It stores the colour, the validity and the layers
 * to the frame it writes (`taaStores`), the pixels the history holds alone, and, with `half`, the
 * half-size image beside them (`halfText`).
 *
 * The history pixel's centre falls at `ppco = uv · render + jitter` in the jittered render grid, in
 * pixel coordinates; the render texel it lies in gives the analysis it reads: the reprojection
 * vector (hole-filled, `reprojectWgsl.ts`) and word — whether the texel restarts —, the shading
 * rejection at the texel's centre (`analysisAt`: its grid's, bilinear where the grid's step is two,
 * never across the edge of a resurrected quad)
 * — the low frequency rejection, how far the clamp is lifted, how far the validity drops, whether
 * the pixel is resurrected (`rejectionBits.ts`) — and the
 * spatial anti-aliaser's offset and noise filtering (`spatialAntiAliasingWgsl.ts`; none, the neutral
 * word, where the level runs no anti-aliaser, `view.quality.y`). Where the level
 * reprojects by the field (`view.fraction.w`, `reprojectionFieldWgsl.ts`), the vector is that of
 * the texel the boundary sends the history pixel to — the texel's own, or its neighbour's at the
 * dilating offset, by which side of the boundary the pixel lies —, moved by the pixel's coordinate
 * times the jacobian; the rejections are the least of the two texels' (the validity's drop the
 * most), the bits and the word those of the neighbour's, and the history is read the less stretched the more the
 * jacobian stretches it. The history is read at `screen − vector`, off screen on a cut or past the
 * screen's edge, disoccluded where the reprojection's word restarts the texel; it is not
 * read where it is wholly rejected or off screen. Where the texel's bits say the pixel is
 * resurrected (`REJECTION_BITS.resurrected`), the vector is the reprojection to the frame it is
 * resurrected from and the history that frame's, its light brought to this image's: the words it
 * applies are measured of the history it takes (with the field, the least trust of its two
 * texels'), never more trust than that history's own.
 *
 * The kernel centre moves by the anti-aliaser's offset as far as the history is rejected
 * (`saturate(1 − 4·rejection)`, in full off screen or disoccluded and not resurrected). The weights,
 * in whole histories (`historyHysteresis` an image of full alignment, `historySampleLaws`): the
 * image's is its nearest texel's alignment at the kernel's alignment scale; the history's, the
 * image's weight (the coarse alignment's where it has none) times `(1 − b) / b` of the rejection's
 * blend factor, at most the history's validity — clamped by the validity drop
 * (`rejectedValidityDrop`) — times its reach and the reach less the image's. The reach is one whole
 * history, and, on an image where something moves under a view that stood (`view.layers.w`,
 * `stillReachOf`), up to `STILL_HISTORIES` where the pixel stands still — its slide under
 * `STILL_SLIDE`, no pixel animation — and its history is whole (`stillReach`): a still pixel's colour
 * then keeps accumulating toward the mean of the jitter's cycle, where a history of one moved it by
 * up to a sixteenth of the contrast it met at every well aligned image, the shimmer of thin edges at
 * a view drawn for ever. The rejection bounds it as it did, the history weighing at most `(1 − b) / b`
 * of the image's weight. A still image takes one — its view is held once a history of one forgot the
 * view before (`taaForgettingImages`) —, and so does every moving pixel. The kernel refines — its footprint a
 * history pixel, its alignment at the history's scale — as far as the rejection passes 13/16
 * (`saturate(16·r − 13)`) where the history refines: its weight when refining is no less than when
 * rejecting, and it holds a sample; elsewhere a render pixel, softened by the noise filtering.
 *
 * The history is clamped to the kernel's box and lifted back toward itself as far as the rejection
 * lifts the clamp, each by its tone weight; its weight is then held below
 * `1 − movingValidityDrop · speed` of its motion, unless the image and the history's lumas differ
 * by more — a contrasted edge keeps its weight, so it stays stable —, times the reach. The image and
 * the history are blended by their weights times their tone weights; the validity, the weights' sum,
 * one whole history at most, is kept in eight bits, rounded up; the colour is rounded stochastically
 * to the format the history keeps it
 * in (`historyFormat`), by a draw of the pixel and the image's draw index (`view.draws.x`), and held
 * within the largest small float. What a material asks of its
 * history is not read here: a pixel that restarts it reaches this pass disoccluded
 * (`REPROJECT_BITS.restarts`, `rejectionWgsl.ts`).
 *
 * A diagnostic view of the pass (`view.params.w`, `taa` of `LIT_VIEWS`,
 * `../../visibility/shader/shadeMode.ts`) outputs the image it receives at the render texel the
 * history pixel falls in (1), the rejections the blend applies apart — the shading's in red, the
 * magnification's in green, the share applied, `1 − minRejection`, their least, in blue (2,
 * `rejectionShown`) —, the validity written (3), or an analysis view, the factors that can take a
 * texel's history away, and the responsiveness each pixel carries (4 to 9, `FIRST_ANALYSIS_VIEW`);
 * the analysis is the beauty image's. The `viewed` program stores it to the view's own target
 * (`viewOut`, at the history's size) and the frame as the beauty writes it, its weights the
 * beauty's: the view shows the page's own histories image after image. The others put it in place
 * of the colour, which the colour history then holds and the next images blend against, whatever
 * the view: the weights are then the view's own — where the speed clamp binds, the contrast that
 * lifts it (`stable`) compares the view's output with the image, and the validity's view shows more
 * than the beauty holds —: what the pass runs while the `viewed` one compiles, or where the device
 * binds no storage texture more (`resolve.ts`). Off, a uniform branch never taken.
 *
 * Per pixel: one vector, one rejection and one anti-aliaser load, the field's boundary and jacobian
 * more where it reprojects by it — and the rejection of the texel it sends the pixel to where that is
 * another, at a depth edge alone: elsewhere the pixel's own texel's, read once —, the history's five
 * Catmull-Rom taps of colour and validity — the validity's one bilinear tap where the session asks
 * it (`oneTap`, `historyWgsl.ts`) —, or, where the pixel slides under `OWN_TEXEL_SLIDE` and is
 * not resurrected, one load of each at its own texel (`historyAt`, the Catmull-Rom's read at its
 * centre); the kernel's five colours and the reprojection's words —
 * the texel's, and on an image where surfaces may move apart its kernel's four other texels' — are
 * words of the scene colour's buffer, beside one another (`sceneColorAt`, `sceneWordAt`), no fetch;
 * the vector of each far texel of the kernel's (`otherSurface`), and, where one shows another
 * surface, the share its edge leaves it (the pixel's place and `boxedTowardCentre`, about eighty
 * operations, no read). On the grid of 2 × 2 the rejection
 * is three reads of one footprint of four grid texels (`analysisAt`) — the texel's own, the bilinear
 * tap, a gather of the four's bits —, 16 bytes the tap fetches, on every image.
 */
export const taaResolveShader = (
  filtered = false,
  historyFormat: GPUTextureFormat = HDR_FORMAT,
  {
    validity = 'rgba8unorm',
    half = false,
    viewed = false,
    placed = false,
    wave,
    precision = FULL_PRECISION,
    oneTap = false,
  }: UpdateOptions = {},
) => {
  const p = precision
  const text: UpdateText = {
    p,
    filtered,
    historyFormat,
    wave,
    half,
    viewed,
    placed,
  }
  return wgslProgram(
    [
      updateHeadText,
      updateFieldText,
      updateAnalysisText,
      updatePastText,
      updateWeightsText,
      updateBlendText,
      updateStoreText,
    ]
      .map((stage) => stage(text))
      .join('\n'),
    [
      ...p.enable,
      taaPrelude({ filtered, half, viewed, placed, color: historyFormat, validity }, p, oneTap),
      (placed ? taaAlignmentToldWgsl : taaWindowWgsl)(p),
      TILE_CLAMP_WGSL,
      REPROJECTION_FIELD_WGSL,
      REPROJECTED_FLAGS_WGSL,
      ANALYSIS_READ_WGSL,
    ],
  )
}
