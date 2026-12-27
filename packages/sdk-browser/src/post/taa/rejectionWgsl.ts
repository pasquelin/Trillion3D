import { MEASURE_BYTE_WGSL } from './flickerLumaWgsl.ts'
import {
  LANE_ROWS_GUARANTEED,
  type LaneRows,
  networkOf,
  rejectionWaveOf,
  rejectShadingLanes,
  rowsSuffix,
  REJECT_SHADING_OVERSCAN,
  REJECT_SHADING_STRIDE,
  REJECT_SHADING_TILE,
} from './rejectionNetworkWgsl.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { HALF_MAX } from '../../../../math/src/constants.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { safeRcp } from '../../../../math/src/wgsl/reals.ts'
import { TAA_VIEW_WGSL, packedStorageWgsl } from './bindingsWgsl.ts'
import {
  colorSpacesWgsl,
  FULL_PRECISION,
  HALF_PRECISION,
  type Precision,
  LARGEST_SCENE_COLOR,
  LUMA_TO_CHANNEL,
  quantizationError,
} from './colorSpaceWgsl.ts'
import { flickerMeasureWgsl } from './flickerMeasureWgsl.ts'
import { guideErrorWgsl, guideKeptWgsl } from './guideWgsl.ts'
import { rcpOf, rejectionTypes, type RejectionTypes } from './rejectionTypes.ts'
import { REJECTION_BITS } from './rejectionBits.ts'
import {
  annihilateWgsl,
  DISPLAY_STEP_ERROR_WGSL,
  FILTERING_WEIGHT,
  FIRST_ANALYSIS_VIEW,
  FLICKER_GATES_WGSL,
} from './rejectionShared.ts'
import { FIELD_FORMAT, FIELD_LAYERS } from './reprojectionFieldWgsl.ts'
import { FLICKER_FORMAT, REPROJECT_BITS, REPROJECTED_WORD_WGSL } from './reprojectWgsl.ts'
import { ANALYSIS_HISTORIES_WGSL } from './analysisHistoriesWgsl.ts'
import { STILL_SLIDE } from './historyWgsl.ts'
import { followedVectorWgsl } from './reprojectHelpersWgsl.ts'
import { RESURRECTION_WGSL } from './resurrectionWgsl.ts'
import { THIN_COVERAGE_BITS, THIN_MASK_BITS, THIN_RUNS } from './thinGeometryWgsl.ts'
import { TRANSLUCENCY_WGSL, layersAt, layersRead } from './translucencyWgsl.ts'
import type { Wave } from './waveOps.ts'

/** The shading rejection's bindings. */
export const REJECT_SHADING_BINDINGS = {
  view: 0,
  current: 1,
  translucency: 2,
  word: 3,
  prevGuide: 4,
  marks: 5,
  thin: 6,
  depth: 7,
  guideOut: 8,
  rejection: 9,
  field: 10,
  layerMotion: 11,
  distortion: 12,
  colorHistory: 13,
  thinHistory: 14,
  prevFlicker: 16,
  measuredLuma: 17,
  flickerOut: 18,
  resurrectGuide: 19,
  vectors: 20,
  historySampler: 21,
  nearestSampler: 22,
} as const

/** The shading rejection of each render texel, what the history update and the spatial anti-aliaser
 *  read: the low frequency rejection, the clamp's lift, the validity's drop (stored as its
 *  complement) and `REJECTION_BITS`. */
export const REJECTION_FORMAT: GPUTextureFormat = 'rgba8unorm'

/** The half step an eight-bit store rounds by, which the rejection's words are biased against. */
const HALF_STEP = quantizationError(REJECTION_FORMAT) / 2
/** The sum, over a 3×3 and the channels, of how much closer to the image the resurrected frame is
 *  than the last image's, past which a texel counts for the resurrected frame: 0.05 a channel. */
const CLOSER_SUM = 0.05 * 3 * 9
/** The texels of a 3×3 that must count for the resurrected frame for it to be closer: more than
 *  four. */
const CLOSER_MORE_THAN = 4
/** The rejection under which the last image's history is not good enough: the resurrected frame
 *  is measured where some texel of the workgroup is closer to it and rejected below this. */
const NOT_GOOD_ENOUGH = 0.5
/** How much better the resurrected frame's rejection must be than the last image's for the pixel to
 *  be resurrected. */
const BETTER_BY = 0.1

/** How far a history's filtered offset lies past a box (`boxPast`) and the share of it the box keeps
 *  (`pastFactor`): the rejection's and the clamp's lift's one law. */
const boxPastText = (p: Precision) => {
  const { F, V3 } = p
  return `struct BoxPast{e:${V3},delta:${V3}}
/** How far the offset \`h\` lies past the box from \`lo\` to \`hi\` (\`e\`) — the box grown to the flicker
 *  error \`error\`'s spread where \`flickerOn\` —, and the delta it is measured against: the larger of
 *  \`h\` and the box's size \`size\`, the size widened by the spread's share of each channel's clamp. */
fn boxPast(flickerOn:bool,h:${V3},lo:${V3},hi:${V3},size:${V3},error:${F})->BoxPast{
 var clamped=clamp(h,lo,hi);
 var widened=size;
 if(flickerOn){
  let spread=${V3}(${wgslF32(LUMA_TO_CHANNEL)}*error);
  clamped=clamp(h,min(lo,hi-spread),max(hi,lo+spread));
  let past=abs(clamped-h);
  let share=past*${rcpOf(p)}(past.x+past.y+past.z);
  widened=max(size,share*(${wgslF32(FILTERING_WEIGHT * LUMA_TO_CHANNEL)}*error));
 }
 return BoxPast(abs(clamped-h),max(abs(h),widened));
}
/** The share of a history the box keeps, the least of the channels': none past it by its delta. */
fn pastFactor(p:BoxPast)->${F}{return minOf(saturate(${V3}(1.0)-p.e*(${V3}(1.0)/p.delta)));}`
}

/** The measure's structure, its helpers and the start of the rejection: the history held onto the
 *  input and the history as it stands, each as its offset from the input held to the history,
 *  blurred together; the input's boxes and the clamp errors. */
const measureHeadText = (rows: LaneRows, p: Precision) => {
  const { F, V3 } = p
  /** The clamp error of the filtered history `history`: the store's error is that of its value. */
  const errorOf = (history: string) =>
    `max(max(${V3}(Q),leastBlurred[r]),boxSize[r]*${wgslF32(FILTERING_WEIGHT * 0.25)})+Q+` +
    `guideError(${history})`
  return `struct Measured{blend:array<${F},${rows}>,clampBlend:array<${F},${rows}>,liftMedian:array<${F},${rows}>,plain:array<${F},${rows}>,raw:array<${F},${rows}>}
fn minOf(v:${V3})->${F}{return min(min(v.x,v.y),v.z);}
${boxPastText(p)}
/** The rejection of the history \`heldHistory\` against the input \`input\` and the input held to the
 *  history \`heldInput\`, all in the measurement space: the filtered history held in the filtered
 *  input's box — moved toward the filtered history's own box by the thin geometry's relaxation
 *  \`relax\` where \`relaxing\` —, widened by the clamp error and by the flicker error \`cellError\` where
 *  \`flickerOn\`, by the blur of the lesser total variation of the input's change and of the input,
 *  and by how far the stored history may stand from the value it follows (\`guideError\`, of the
 *  filtered history); the energy past it against the larger of the filtered difference and the box's
 *  size, the least of the channels; its 3×3 median, then its maximum, the rejection.
 *  The clamp's lift is measured alike on the history as it stands, \`unheld\`, never held onto the
 *  input: in the same box, moved toward its own filtered box where the thin geometry relaxes it, its
 *  clamp error its own value's; the share of it the box keeps, its 3×3 median (\`liftMedian\`), then
 *  its minimum. A
 *  history held onto the input loses what the input does not hold — a dark band two texels wide or
 *  less over a floor the input shows lit is the input's value in the held history, every texel of the
 *  band within the box of its neighbours' —: measured on it, the lift would be whole wherever such a
 *  band is thin, and the history update would keep the band past its box image after image (#1598).
 *  As it stands, a history keeps its lift where the input spans it: in space, its value in the
 *  input's filtered box — an edge or a line shifted by a texel —, or over the last images, the
 *  flicker error's spread. But where the texel is \`settled\`, measured on the history held onto the
 *  input: a still quad where still thin geometry was seen within the jitter's last cycle
 *  (\`stillWitnessed\`, a ridge of the depth, \`thinRidge\`), or of a view still as many images in a row
 *  as its history takes to forget the view before (\`viewSettled\`). A line under a render texel the
 *  history holds is darker than every input texel around on each image whose jitter misses it, the
 *  band's case in one image; as it stands, the lift was lost on those images, the history update
 *  held the line's history to the wall and dropped its validity, and the next image that met the
 *  line drew it again — the line blinked at rest, one image a cycle, whatever moved elsewhere
 *  (#1598). What tells the two apart is the depth: a band of shading over a floor leaves no ridge,
 *  and is cut the image it leaves; a still line is a ridge at the phases that meet it, and its
 *  witness lasts a cycle. At a settled view nothing the history holds can have left since, every
 *  value of it the image showed at some phase of the jitter: a line of texture alike.
 *  The history is compared as its offset from the input (\`offset\`, \`standing\`, filtered
 *  \`filteredOffset\`, \`filteredStanding\`) and the box as its bounds' offsets from the texel's filtered
 *  input, which it holds: the same values, each offset rounded at its own size, never at the
 *  colour's — in 16 bits a colour's rounding is the display's step itself, an offset's a small share
 *  of it, so 16 and 32 bits reject alike. */
fn measureRejection(input:PxW3,heldInput:PxW3,heldHistory:PxW3,unheld:PxW3,cellError:array<${F},${rows}>,
 relax:array<${F},${rows}>,relaxing:bool,flickerOn:bool,settled:array<bool,${rows}>)->Measured{
 var offset:PxW3;var standing:PxW3;
 for(var r=0;r<${rows};r++){
  offset[r]=heldHistory[r]-heldInput[r];
  standing[r]=select(unheld[r],heldHistory[r],settled[r])-heldInput[r];
 }
 let offsets=blurPairW3(offset,standing);
 let filteredOffset=offsets.first;let filteredStanding=offsets.second;
 var gap:PxW3;
 for(var r=0;r<${rows};r++){gap[r]=abs(input[r]-heldInput[r]);}
 let heldPair=statisticsAndVariationW3(heldInput,gap);
 let heldStats=heldPair.first;let gapVariation=heldPair.second;
 let heldBox=heldStats.box;let filteredInput=heldStats.blurred;
 var least:PxW3;
 for(var r=0;r<${rows};r++){least[r]=min(abs(gapVariation[r]),abs(heldStats.variation[r]));}
 let leastPair=blurAndMinMaxW3(least,filteredInput);
 let leastBlurred=leastPair.first;var box=leastPair.second;var liftBox=box;
 var boxSize:array<${V3},${rows}>;var clampError:array<${V3},${rows}>;var liftError:array<${V3},${rows}>;
 for(var r=0;r<${rows};r++){
  boxSize[r]=heldBox.hi[r]-heldBox.lo[r];
  clampError[r]=${errorOf('filteredInput[r]+filteredOffset[r]')};
  liftError[r]=${errorOf('filteredInput[r]+filteredStanding[r]')};
 }`
}

/** The box moved toward the filtered history's own where the thin geometry relaxes it: the held
 *  history's for the rejection, the history's as it stands for the clamp's lift (`liftBox`). */
const measureRelaxText = (rows: LaneRows, { F }: Precision) => ` if(relaxing){
  var filteredHistory:PxW3;var standingHistory:PxW3;var weight:array<${F},${rows}>;
  for(var r=0;r<${rows};r++){
   filteredHistory[r]=filteredInput[r]+filteredOffset[r];
   standingHistory[r]=filteredInput[r]+filteredStanding[r];
   weight[r]=select(0.0,relax[r],relax[r]>${wgslF32(1 / THIN_MASK_BITS.most)});
  }
  let own=minMaxPairW3(filteredHistory,standingHistory);
  var held:PxW3;var standingHeld:PxW3;
  for(var r=0;r<${rows};r++){
   box.lo[r]=lerp3(box.lo[r],own.first.lo[r],weight[r]);box.hi[r]=lerp3(box.hi[r],own.first.hi[r],weight[r]);
   liftBox.lo[r]=lerp3(liftBox.lo[r],own.second.lo[r],weight[r]);
   liftBox.hi[r]=lerp3(liftBox.hi[r],own.second.hi[r],weight[r]);
   held[r]=clamp(filteredHistory[r],box.lo[r],box.hi[r]);
   standingHeld[r]=clamp(standingHistory[r],liftBox.lo[r],liftBox.hi[r]);
  }
  let relaxed=minMaxPairW3(held,standingHeld);
  for(var r=0;r<${rows};r++){
   if(weight[r]>0.0){
    box.lo[r]=relaxed.first.lo[r];box.hi[r]=relaxed.first.hi[r];
    liftBox.lo[r]=relaxed.second.lo[r];liftBox.hi[r]=relaxed.second.hi[r];
   }
  }
 }`

/** The energy past the clamp against the delta, the clamp's lift, the median of both, and the
 *  rejection's blends. */
const measureEnergyText = (rows: LaneRows, p: Precision) => {
  const { V3, V4 } = p
  return ` var energy:Px;var delta:array<${V3},${rows}>;var m:Measured;
 for(var r=0;r<${rows};r++){
  // The filtered history's offset from the filtered input, and the widened box's bounds' from it.
  let history=filteredOffset[r];let centre=filteredInput[r];
  let lo=(box.lo[r]-centre)-clampError[r];let hi=(box.hi[r]-centre)+clampError[r];
  let size=boxSize[r]*${wgslF32(FILTERING_WEIGHT)}+${wgslF32(2 * FILTERING_WEIGHT)}*Q;
  let held=boxPast(flickerOn,history,lo,hi,size,cellError[r]);
  delta[r]=held.delta;
  // The clamp's lift: the history as it stands in the same box, relaxed toward its own.
  let liftLo=(liftBox.lo[r]-centre)-liftError[r];let liftHi=(liftBox.hi[r]-centre)+liftError[r];
  let lifted=boxPast(flickerOn,filteredStanding[r],liftLo,liftHi,size,cellError[r]);
  energy[r]=${V4}(held.e,pastFactor(lifted));
  // The rejection's stages an analysis view shows (\`analysisView\`): the view is the uniform's, so
  // the whole workgroup skips them together, and nothing else reads them.
  if(analysisShown()){
   m.raw[r]=pastFactor(held);
   let plain=abs(clamp(history,lo,hi)-history);
   m.plain[r]=minOf(saturate(${V3}(1.0)-plain*(${V3}(1.0)/max(abs(history),size))));
  }
 }
 let medians=median3x3(energy);
 let spread=minMax3x3(medians);
 for(var r=0;r<${rows};r++){
  m.blend[r]=minOf(saturate(${V3}(1.0)-spread.hi[r].rgb*(${V3}(1.0)/delta[r])));
  m.clampBlend[r]=spread.lo[r].a;
  m.liftMedian[r]=medians[r].a;
 }
 return m;
}`
}

/** What the shading rejection measures of a frame's history against the image
 *  (`measureRejection`): the rejection, the clamp's lift, and, only while an analysis view is shown
 *  (`analysisShown`), the rejection without the flicker error's widening and the raw one. */
const measureText = (rows: LaneRows, p: Precision) =>
  `\n${[measureHeadText(rows, p), measureRelaxText(rows, p), measureEnergyText(rows, p)].join('\n')}`
/** The measure's block: the history's own error is that of its store, `guideFormat`
 *  (`guideErrorWgsl`). */
const measureWgsl = (rows: LaneRows, p: Precision, guideFormat: GPUTextureFormat, wave?: Wave) =>
  wgslBlock(
    `REJECT_SHADING_MEASURE${p.S}${rowsSuffix(rows)}_${guideFormat}_WGSL`,
    [
      ...networkOf(p, wave, rows),
      ...annihilateWgsl(p, wave, rows),
      DISPLAY_STEP_ERROR_WGSL,
      FLICKER_GATES_WGSL,
      guideErrorWgsl(guideFormat, p),
      p.S ? colorSpacesWgsl(p) : safeRcp,
    ],
    measureText(rows, p),
  )

/** The shading rejection's bindings. */
const rejectionBindingsText = (guideFormat: GPUTextureFormat) => {
  const B = REJECT_SHADING_BINDINGS
  return `@group(0) @binding(${B.view}) var<uniform> view:TaaView;
@group(0) @binding(${B.current}) var current:texture_2d<f32>;
@group(0) @binding(${B.translucency}) var translucency:texture_2d<f32>;
@group(0) @binding(${B.word}) var reprojected:texture_2d<u32>;
@group(0) @binding(${B.prevGuide}) var prevGuide:texture_2d<f32>;
@group(0) @binding(${B.resurrectGuide}) var resurrectGuide:texture_2d<f32>;
@group(0) @binding(${B.colorHistory}) var colorHistory:texture_2d<f32>;
@group(0) @binding(${B.historySampler}) var historySampler:sampler;
@group(0) @binding(${B.nearestSampler}) var nearestSampler:sampler;
@group(0) @binding(${B.vectors}) var vectors:texture_2d<u32>;
@group(0) @binding(${B.marks}) var marks:texture_2d<u32>;
@group(0) @binding(${B.thin}) var thin:texture_2d<f32>;
@group(0) @binding(${B.thinHistory}) var thinHistory:texture_2d<f32>;
@group(0) @binding(${B.depth}) var depth:texture_depth_2d;
@group(0) @binding(${B.guideOut}) var guideOut:texture_storage_2d<${guideFormat},write>;
@group(0) @binding(${B.rejection}) var rejectionOut:texture_storage_2d<${REJECTION_FORMAT},write>;
@group(0) @binding(${B.field}) var fieldOut:texture_storage_2d_array<${FIELD_FORMAT},write>;
@group(0) @binding(${B.prevFlicker}) var prevFlicker:texture_2d<f32>;
@group(0) @binding(${B.measuredLuma}) var measuredLuma:texture_2d<f32>;
@group(0) @binding(${B.flickerOut}) var flickerOut:texture_storage_2d<${FLICKER_FORMAT},write>;
@group(0) @binding(${B.layerMotion}) var layerMotion:texture_2d<f32>;
@group(0) @binding(${B.distortion}) var distortionOffsets:texture_2d<f32>;`
}

/** The render pixels an image the motion view shows in full red (\`analysisView\`). */
const MOTION_SHOWN_FULL = 16

/** The least motion, render pixels an image, at which a depth edge's nearer surface is taken to
 *  move on screen (`nearerMoves`): a still image's vectors are none. */
const NEARER_MOVES_PX = 1 / 64

/** How far, render pixels an image, a texel's motion and the least and the most of its 3×3 may stand
 *  out of balance before an object is taken to move there apart from what lies beside it
 *  (`movesApart`): a view that turns or walks, whose motion changes evenly, balances them. */
const MOVES_APART_PX = 1 / 16
/** The share of a motion four roundings of 16 bits put out of balance at the most. */
const MOVES_ROUNDED = 1 / 512

/** The thin geometry detection's relaxation weight of a texel (`relaxationOf`), and what holds a
 *  quad's history where it moves or stands: a depth edge whose nearer surface moves
 *  (`nearerMoves`), a quad that shows what the last image showed there (`standsStill`) under
 *  layers that stand (`layersStandOver`). */
const stillQuadsText = () =>
  `/** The thin geometry detection's history relaxation weight of texel \`c\`, in 127ths. */
fn relaxationOf(c:vec2i)->f32{return f32(measureByte(textureLoad(thin,c,0).r)>>${THIN_MASK_BITS.shift}u)/${THIN_MASK_BITS.most}.0;}
/** Whether a texel of reprojection word \`word\`, whose history follows \`vector\`, lies at a depth
 *  edge whose nearer surface moves on screen — beside a nearer surface whose velocity it took
 *  (\`besideNearer\`), that velocity more than \`NEARER_MOVES_PX\` render pixels an image —, however
 *  slowly, the far surface behind moving alike or not: there the history the Catmull-Rom read
 *  carries across the silhouette image after image is held to the box (\`keptEdge\`, #1598). */
fn nearerMoves(word:u32,vector:vec2f)->bool{
 let moved=pixelVelocity(vector);
 return besideNearer(word)&&dot(moved,moved)>${wgslF32(NEARER_MOVES_PX * NEARER_MOVES_PX)};
}
/** Whether a quad shows this image what the last one showed at the same place of the screen, so the
 *  rejection measures it against the colour history where its texels sampled (\`phaseColorAt\`): the
 *  history describes something (\`view.params.x\`), its word \`word\` asks no restart and holds no pixel
 *  animation, the vector its history follows (\`followed\`) slides it under \`STILL_SLIDE\` history pixels
 *  an image (\`slid\`, twice them) with no layer's motion apart from it, and the layers over it
 *  (\`layers\`), where some cover it, stand with it: on a still image (\`view.layers.z\` 0) every motion
 *  is none; on another, only where their own motion was drawn (\`view.layers.x\`) and stands where it
 *  covers the quad \`q\` (\`layersStandOver\`) — a layer whose motion is not known, a particle, may move
 *  over a still scene. */
fn standsStill(word:u32,followed:TaaFollowed,q:vec2i,layers:vec4f)->bool{
 let slid=followed.vector*view.viewport.xy;
 if(view.params.x!=0.0||isRestarted(word)||isAnimated(word)||followed.astray||dot(slid,slid)>=${wgslF32((2 * STILL_SLIDE) ** 2)}){return false;}
 if(layers.a>=1.0&&all(layers.rgb<=vec3f(0.0))){return true;}
 return view.layers.z==0.0||(view.layers.x!=0.0&&layersStandOver(q));
}
/** Whether the layers over the quad \`q\` stand: some texel of it drew its covering layer's motion, known (\`layerMotionAt\`), and none
 *  drew one that slides it \`STILL_SLIDE\` history pixels or more — a pane drew none of its own wherever it covers a texel. A texel
 *  the layers do not cover drew none (\`NO_LAYER_MOTION\`, as a layer of no known motion): a quad on a mullion's edge, the pane over
 *  one of its texels under one image's jitter, over none under the next's, was told moving by its closest texel, the mullion's —
 *  measured against the shading history one image in two under traffic, where a standing view phased it at every image. Where no
 *  texel drew a known motion, the quad moves, as before. */
fn layersStandOver(q:vec2i)->bool{
 let last=vec2i(view.render.xy)-vec2i(1);
 var known=false;
 for(var k=0;k<STEP*STEP;k++){
  let m=layerMotionAt(min(quadCorner(q)+vec2i(k%STEP,k/STEP),last));
  if(m.z==0.0){continue;}
  let slid=m.xy*view.viewport.xy;
  if(dot(slid,slid)>=${wgslF32((2 * STILL_SLIDE) ** 2)}){return false;}
  known=true;
 }
 return known;
}
`

/** The resurrection switch, and the words of the analysis views of a texel (`analysisView`). */
const analysisViewText = () =>
  `override RESURRECTION:bool=false;
/** The words of analysis view \`mode\` (\`FIRST_ANALYSIS_VIEW\`) of texel \`c\`, its reprojection word
 *  \`word\`, its flicker error and count, and its rejection's three stages; the motion's, in red how far
 *  the vector its history follows moves it (\`followedVector\`, the one the history update reads), in
 *  full from \`MOTION_SHOWN_FULL\` render pixels an image. */
fn analysisView(mode:u32,c:vec2i,word:u32,cellError:f32,cellCount:f32,plain:f32,raw:f32,rejected:f32)->vec3f{
 let bit=vec3u(${REPROJECT_BITS.disoccluded}u,${REPROJECT_BITS.filled}u,${REPROJECT_BITS.offScreen}u);
 if(mode==${FIRST_ANALYSIS_VIEW}u){return vec3f(saturate(cellError*8.0),cellCount,0.0);}
 if(mode==${FIRST_ANALYSIS_VIEW + 1}u){return vec3f(plain,raw,rejected);}
 if(mode==${FIRST_ANALYSIS_VIEW + 2}u){return select(vec3f(0.0),vec3f(1.0),(vec3u(word)&bit)!=vec3u(0u));}
 if(mode==${FIRST_ANALYSIS_VIEW + 5}u){
  return vec3f(f32(select(0u,1u,isAnimated(word))+select(0u,2u,asksRestart(word)))/3.0);
 }
 if(mode==${FIRST_ANALYSIS_VIEW + 4}u){
  let mask=measureByte(textureLoad(thin,c,0).r);let coverage=measureByte(textureLoad(thinHistory,c,0).r);
  let weight=f32(mask>>${THIN_MASK_BITS.shift}u)/${THIN_MASK_BITS.most}.0;
  return vec3f(weight,f32(mask&${THIN_MASK_BITS.clusterHole}u),f32(coverage>>${THIN_COVERAGE_BITS.shift}u)/${THIN_COVERAGE_BITS.most}.0);
 }
 return vec3f(saturate(length(pixelVelocity(followedVector(quadClosest(c)).vector))/${MOTION_SHOWN_FULL}.0),select(0.0,1.0,isAnimated(word)),reprojectionEdge(word));
}`

/** The store of the rejection's words `words` at grid texel `g` of an image whose grid is `size`
 *  texels. The target is made for the largest render (`view.shadingGrid`, the size the analysis
 *  targets are made at), so it can be larger than this image's grid. Then the texel of the grid's
 *  last column also stores its words in the texel just past it, the texel of the last row in the one
 *  just below it, and the corner texel in both and in the one diagonally past: those texels then
 *  hold what the target's own edge would give a read clamped there. The history update's read at the
 *  grid's high edge (`analysisAt`), whose footprint a device may start on the last texel, gathers
 *  these words, never those an earlier, larger image left there (#1636). No texel stores past the
 *  grid where the image fills the target, nor in the program of the step 1, whose update reads no
 *  texel past the grid. */
const STORE_REJECTION_TEXT = `
fn storeRejection(g:vec2i,size:vec2i,words:vec4f){
 textureStore(rejectionOut,g,words);
 // Only the history update's read at the step 2 reaches past the grid (\`analysisAt\`); at the step 1
 // it loads the texel's own. One step, \`analysisStepOf\`: the update reads it in its uniform
 // (\`view.shadingStep.x\`), this program as its constant (\`STEP\`).
 if(STEP==1){return;}
 let past=(g==size-vec2i(1))&(size<vec2i(view.shadingGrid.xy));
 if(past.x){textureStore(rejectionOut,vec2i(size.x,g.y),words);}
 if(past.y){textureStore(rejectionOut,vec2i(g.x,size.y),words);}
 if(all(past)){textureStore(rejectionOut,size,words);}
}`

/** The thin geometry detection's history relaxation weight, which the
 *  shading rejection and the flicker measure (`flickerMeasureWgsl.ts`) read from a texture `thin`,
 *  the resurrection switch and the helpers the stages share. */
const rejectionHelpersText = () => stillQuadsText() + analysisViewText() + STORE_REJECTION_TEXT

/** What the rejection does where the layers over a texel drew a motion apart from the one its
 *  history follows (`followedVector`, `astray`), by the share of its light they add (`share`):
 *  - `layeredInput`: the input as the layers' blur composes it (`held`) moved toward the image
 *    composed under them (`composed`) by that share, held below `most` — their light read sharp by
 *    it, so a history that vector brings wrong under them is rejected;
 *  - `layeredLift`: the clamp's lift no further than the share's complement — the history held to the
 *    image's box by that share, never kept whole there.
 *  Both are called only where the share is some, in branches the uniform's layers' word holds
 *  (`TaaView.layers.x`): an image whose layers' motion is not followed takes none of them, and keeps
 *  of them the share's array alone, zeros. A share of none gives the input and the lift as they are. */
const layeredText = ({
  F,
  V3,
  S,
  cast,
}: RejectionTypes) => `fn layeredInput(held:${V3},composed:vec3f,share:${F},most:f32)->${V3}{
 return ${cast(V3, `min(mix(${cast('vec3f', 'held')},composed,${cast('f32', 'share')}),vec3f(${S ? `min(most,${wgslF32(HALF_MAX)})` : 'most'}))`)};
}
fn layeredLift(lift:${F},share:${F})->${F}{return min(lift,1.0-share);}`

/** The head of an entry `name` over the shading rejection's tiles: the lane's place in the tile and
 *  the image's scale. A wave program fixes the size of its subgroups where the adapter runs others
 *  (`Wave.pinned`) and takes its column from its place in the subgroup (`subgroup_invocation_id`),
 *  the row of lanes the subgroup is, the shuffles' lanes; the rows are the workgroup's index's. */
const tileEntryText = (rows: LaneRows, name: string, wave: Wave | undefined) => {
  const tile = REJECT_SHADING_TILE
  return `@compute @workgroup_size(${rejectShadingLanes(rows)})${wave?.pinned ? ` @subgroup_size(${wave.lanes})` : ''}
fn ${name}(@builtin(workgroup_id) wg:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_index) lane:u32${wave ? ',@builtin(subgroup_invocation_id) inSubgroup:u32' : ''}){
 laneX=i32(${wave ? 'inSubgroup' : `lane%${tile}u`});laneRow=i32(lane/${tile}u)*${rows};
 let origin=vec2i(wg.xy)*${REJECT_SHADING_STRIDE}-vec2i(${REJECT_SHADING_OVERSCAN});
 let size=gridSize();
 let scale=view.preExposure.y;
 let most=${wgslF32(LARGEST_SCENE_COLOR)}/scale;`
}

/** The entry's head: the lane's place in the tile and the arrays the stages share. */
const entryHeadText = (
  rows: LaneRows,
  { F }: RejectionTypes,
  wave: Wave | undefined,
  seeks: boolean,
) => `${tileEntryText(rows, 'rejectShading', wave)}
 var pixel:array<vec2i,${rows}>;var place:array<vec2i,${rows}>;
 var inner:array<bool,${rows}>;var writes:array<bool,${rows}>;
 var word:array<u32,${rows}>;var composed:array<vec3f,${rows}>;var layers:array<vec4f,${rows}>;var opaque:array<vec3f,${rows}>;
 var closest:array<vec2i,${rows}>;var back:array<vec2f,${rows}>;var astray:array<${F},${rows}>;var nearMoves:array<bool,${rows}>;${seeks ? 'var moves:PxW2;' : ''}
 var relax:array<${F},${rows}>;var phased:array<bool,${rows}>;var settled:array<bool,${rows}>;`

/** Each texel of the tile loaded once, a grid texel's quad pooled (`analysisGridWgsl.ts`): the
 *  translucency at the quad's centre, by one bilinear tap, or through the size it was drawn at
 *  (`layersAt`). */
const loadText = (
  rows: LaneRows,
  reduced: boolean,
  { F, V2, cast }: RejectionTypes,
  seeks: boolean,
) => {
  const tile = REJECT_SHADING_TILE
  const overscan = REJECT_SHADING_OVERSCAN
  return ` for(var r=0;r<${rows};r++){
  let t=vec2i(laneX,laneRow+r);let g=origin+t;
  place[r]=g;pixel[r]=clamp(g,vec2i(0),size-vec2i(1));
  inner[r]=all(t>=vec2i(${overscan}))&&all(t<vec2i(${tile - overscan}));
  writes[r]=inner[r]&&all(g<size);
  let c=pixel[r];
  word[r]=quadWord(c);
  let raw=quadColor(c);
  var lay:vec4f;
  if(STEP==1){lay=${layersRead(reduced, 'c').text};}else{lay=${layersAt(reduced, 'quadCentre(c)').text};}
  layers[r]=lay;opaque[r]=beforeLayers(raw,lay);composed[r]=min(raw,vec3f(most));
  closest[r]=quadClosest(c);
  // The vector its closest texel's history follows (\`followedVector\`), and where the layers over it
  // drew a motion apart from it, the share of the colour they add (\`astray\`): read only on an image
  // whose layers' motion is followed, a branch the uniform holds; none else.
  let followed=followedVector(closest[r]);
  back[r]=historyPlace(c,followed.vector);
  nearMoves[r]=nearerMoves(word[r],followed.vector);${seeks ? `\n  moves[r]=${cast(V2, 'pixelVelocity(followed.vector)')};` : ''}
  if(view.layers.x!=0.0&&followed.astray&&!isAnimated(word[r])){astray[r]=${cast(F, 'translucencyRatio(composed[r],lay)')};}
  phased[r]=standsStill(word[r],followed,c,lay);
  // A still quad that holds still thin geometry seen within the jitter's last cycle
  // (\`stillWitnessed\`), or of a view settled still (\`view.draws.z\`, \`viewSettled\`): its clamp's
  // lift is measured on its history held onto the image (\`measureRejection\`).
  settled[r]=phased[r]&&(view.draws.z!=0u||stillWitnessed(word[r]));
 }
 // @cut load keep: if(f32(composed[0].x)+f32(composed[1].y)+f32(composed[${Math.min(2, rows - 1)}].z)+f32(composed[${Math.min(3, rows - 1)}].x)+f32(layers[0].w)+f32(word[0])+f32(word[1])+f32(word[${Math.min(2, rows - 1)}])+f32(word[${Math.min(3, rows - 1)}])<-1e30){textureStore(rejectionOut,vec2i(0),vec4f(1.0));}`
}

/** Whether an object moves apart from what lies beside it: a texel's motion `own` and the least and the
 *  most of its 3×3, render pixels an image, out of balance by more than `MOVES_APART_PX`
 *  and than their rounding (`MOVES_ROUNDED`). */
const MOVES_APART_TEXT = `fn movesApart(own:vec2f,least:vec2f,most:vec2f)->bool{
 let apart=(most-own)-(own-least);
 return dot(apart,apart)>max(${wgslF32(MOVES_APART_PX * MOVES_APART_PX)},dot(own,own)*${wgslF32(MOVES_ROUNDED * MOVES_ROUNDED)});
}`

/** The edges of the objects that move, told from the motion around each texel. */
const movingEdgesText = (
  rows: LaneRows,
) => ` // Where an object moves apart from what lies beside it (\`movesApart\`), its edge moves: the history
 // there is held to its box as beside a depth edge that moves (\`keptEdge\`). The mark of a depth edge
 // tells only the texel that took a nearer texel's motion, and under water, whose depth is its
 // surface's, none is marked: the bed a stone left kept the stone's colour past its box, a trail
 // (#1774).
 let around=minMax3x3W2(moves);
 for(var r=0;r<${rows};r++){
  nearMoves[r]=nearMoves[r]||movesApart(vec2f(moves[r]),vec2f(around.lo[r]),vec2f(around.hi[r]));
 }`

/** The thin geometry's relaxation, where the detection runs and some texel has one. */
const relaxationText = (
  rows: LaneRows,
  { F, cast }: RejectionTypes,
) => ` // The thin geometry's relaxation, where the detection runs — on the render texels alone
 // (\`analysisStepOf\`) — and some texel of the tile has one.
 var relaxing=false;
 if(STEP==1&&${THIN_RUNS}){
  var some=false;
  for(var r=0;r<${rows};r++){relax[r]=${cast(F, 'relaxationOf(pixel[r])')};some=some||relax[r]>0.0;}
  relaxing=anyThread(some);
 }`

/** The flicker measure (`flickerMeasureWgsl.ts`) over the tile, where the level rejects by it or an
 *  analysis view is shown: its error and count at each texel of the tile, none else. It is given the
 *  thin geometry's relaxation only where `thinAntiFlickers`; the rejection after it takes it whole. */
const flickerReadText = (rows: LaneRows) => ` var flick:Flicker;
 if(flickerMeasured()){flick=measureFlicker(pixel,place,writes,word,opaque,composed,layers,back,relax,relaxing&&thinAntiFlickers(),scale);}
 let cellError=flick.error;
 // @cut flicker keep: if(f32(cellError[0])+f32(cellError[1])+f32(cellError[${Math.min(2, rows - 1)}])+f32(cellError[${Math.min(3, rows - 1)}])<-1e30){textureStore(rejectionOut,vec2i(0),vec4f(2.0));}`

/** The histories and the rejection's input in the measurement space, and the texels the
 *  resurrected frame is closer to. The last image's shading history and the resurrected frame's
 *  are held in 32 bits, the precision the update needs of the one the texel keeps (`keptGuide`); the
 *  measures of them and of the input are made in 32 bits and rounded once to the program's
 *  precision, the one rounding of each the comparison's error counts (`guideErrorWgsl`). */
const historiesText = (
  rows: LaneRows,
  { V3, V4, cast, bounded }: RejectionTypes,
) => ` // The histories, the rejection's input and both in the measurement space.
 let resurrecting=RESURRECTION&&view.resurrection.x!=0.0;
 var guide:array<vec4f,${rows}>;var other:array<vec4f,${rows}>;var blurIn:Px;
 for(var r=0;r<${rows};r++){
  guide[r]=guideAt(back[r]);
  blurIn[r]=${cast(V4, 'select(layers[r],vec4f(composed[r],0.0),isAnimated(word[r]))')};
 }
 let blurred=blur3x3(blurIn);
 var input:array<${V3},${rows}>;var exposedInput:PxW3;var exposedHistory:PxW3;
 for(var r=0;r<${rows};r++){
  let sharp=${cast(V3, 'select(opaque[r],vec3f(0.0),isAnimated(word[r]))')};
  input[r]=min(sharp*blurred[r].a+blurred[r].rgb,${V3}(${bounded('most')}));
 }
 // Where the layers drew a motion apart from the one the history follows, their light read sharp by
 // the share of the colour they add (\`layeredInput\`): a branch the uniform holds, none taken on an
 // image whose layers' motion is not followed.
 if(view.layers.x!=0.0){
  for(var r=0;r<${rows};r++){if(astray[r]>0.0){input[r]=layeredInput(input[r],composed[r],astray[r],most);}}
 }
 for(var r=0;r<${rows};r++){
  // A still quad (\`standsStill\`): the image as composed against the colour history where its
  // texels sampled (\`phaseColorAt\`), the same places at every phase of the jitter.
  if(phased[r]){
   exposedInput[r]=${cast(V3, 'linearToMeasure(composed[r]*scale)')};
   exposedHistory[r]=${cast(V3, 'linearToMeasure(min(phaseColorAt(pixel[r]),vec3f(most))*scale)')};
  }else{
   exposedInput[r]=${cast(V3, `linearToMeasure(${cast('vec3f', 'input[r]')}*scale)`)};
   exposedHistory[r]=${cast(V3, 'guide[r].rgb*guide[r].rgb')};
  }
 }
 // The resurrected frame's guide and the texels closer to it, filled where a tile resurrects
 // (\`resurrectText\`).
 var closer:array<bool,${rows}>;
 // @cut histories keep: if(f32(exposedInput[0].x)+f32(exposedInput[1].y)+f32(exposedHistory[${Math.min(2, rows - 1)}].z)+f32(exposedHistory[${Math.min(3, rows - 1)}].x)+f32(blurIn[0].w)+select(0.0,1.0,closer[0])+select(0.0,1.0,closer[${Math.min(3, rows - 1)}])<-1e30){textureStore(rejectionOut,vec2i(0),vec4f(3.0));}`

/** The rejection of the last image's history. A settled texel holds the input in its history's box
 *  over the 5 × 5 texels around, the box of the 3 × 3 boxes: the history update carries a render
 *  texel's sample into the history pixels up to a texel and a half from it (its kernel's taps one
 *  texel either side, weighed to the pixel's place), so a line under a render texel darkens the
 *  history where its two neighbours sample at some phases, and on an image whose jitter misses it
 *  the history's 3 × 3 is darker than the input everywhere — a band that left, by the 3 × 3 alone,
 *  its rejection and lift lost though the line is witnessed (#1598). The 5 × 5 reaches the wall's
 *  history past the line's reach; a change of the light, which leaves the wall's history too, is
 *  held as before. Every other texel as it was; the exchange only in a tile that holds a settled
 *  texel. */
const holdText = (
  rows: LaneRows,
) => ` // The input held to the history held in its box, the history held to the input.
 let boxes=minMaxPairW3(exposedInput,exposedHistory);
 let inputBox=boxes.first;
 // @cut box1 keep: if(f32(inputBox.hi[0].x)+f32(inputBox.lo[1].y)+f32(inputBox.hi[${Math.min(2, rows - 1)}].z)+f32(inputBox.lo[${Math.min(3, rows - 1)}].x)<-1e30){textureStore(rejectionOut,vec2i(0),vec4f(4.0));}
 let heldHistory=heldInW3(exposedHistory,inputBox);
 // A settled texel's history box over the 5 × 5 around (\`holdText\`).
 var historyBox=boxes.second;
 var someSettled=false;
 for(var r=0;r<${rows};r++){someSettled=someSettled||settled[r];}
 if(anyThread(someSettled)){
  let wide=minMaxPairW3(historyBox.lo,historyBox.hi);
  for(var r=0;r<${rows};r++){if(settled[r]){historyBox.lo[r]=wide.first.lo[r];historyBox.hi[r]=wide.second.hi[r];}}
 }
 let heldBoxes=minMaxPairW3(heldHistory,heldInW3(exposedInput,historyBox));
 let heldInput=heldInW3(exposedInput,heldBoxes.first);
 let historyHeld=heldInW3(exposedHistory,heldBoxes.second);
 // @cut box2 keep: if(f32(heldInput[0].x)+f32(historyHeld[1].y)+f32(heldInput[${Math.min(2, rows - 1)}].z)+f32(historyHeld[${Math.min(3, rows - 1)}].x)<-1e30){textureStore(rejectionOut,vec2i(0),vec4f(5.0));}
 let flickerOn=flickerRejects();
 // The rejection of the history held to the input; the clamp's lift of the history as it stands.
 let measured=measureRejection(exposedInput,heldInput,historyHeld,exposedHistory,cellError,relax,relaxing,flickerOn,settled);
 var blend=measured.blend;var clampBlend=measured.clampBlend;
 // @cut measure keep: if(f32(blend[0])+f32(blend[1])+f32(blend[${Math.min(2, rows - 1)}])+f32(blend[${Math.min(3, rows - 1)}])+f32(clampBlend[0])+f32(clampBlend[${Math.min(3, rows - 1)}])<-1e30){textureStore(rejectionOut,vec2i(0),vec4f(6.0));}
 var resurrect:array<bool,${rows}>;`

/** The texels closer to the resurrected frame than to the last image's history: over the 3×3, the
 *  channels' differences to the last image's history less those to the frame's sum past
 *  `CLOSER_SUM` at more than `CLOSER_MORE_THAN` texels, the texel not off the frame's screen, its
 *  material asking no restart. */
const closerText = (rows: LaneRows, { F, V3, cast }: RejectionTypes) => `   var gap:PxW1;
   for(var r=0;r<${rows};r++){
    let ei=exposedInput[r];let past=${cast(V3, 'other[r].rgb*other[r].rgb')};
    let d=abs(ei-exposedHistory[r])-abs(ei-past);
    gap[r]=d.x+d.y+d.z;
   }
   let total=sum3x3W1(gap);
   var counts:PxW1;
   for(var r=0;r<${rows};r++){counts[r]=select(${F}(0.0),${F}(1.0),total[r]>${wgslF32(CLOSER_SUM)});}
   let count=sum3x3W1(counts);
   for(var r=0;r<${rows};r++){
    closer[r]=count[r]>${wgslF32(CLOSER_MORE_THAN)}&&(word[r]&${REPROJECT_BITS.resurrectionOffScreen}u)==0u&&!asksRestart(word[r]);
   }`

/** The resurrected frame's rejection, measured where some texel of the workgroup is closer. The
 *  frame's guide is read and the texels closer to it found only in a tile where some written texel
 *  is rejected below `NOT_GOOD_ENOUGH`, the one a texel closer must be to be worth it: elsewhere no
 *  texel is resurrected whatever the frame holds, and the tile reads none of it. */
const resurrectText = (rows: LaneRows, t: RejectionTypes) => {
  const { F, V3, cast } = t
  return ` if(resurrecting){
  var rejectedSome=false;
  for(var r=0;r<${rows};r++){rejectedSome=rejectedSome||(blend[r]<${wgslF32(NOT_GOOD_ENOUGH)}&&inner[r]);}
  if(anyThread(rejectedSome)){
   for(var r=0;r<${rows};r++){other[r]=resurrectedGuideAt(pixel[r],closest[r]);}
${closerText(rows, t)}
  }
  var worth=false;
  for(var r=0;r<${rows};r++){worth=worth||(closer[r]&&blend[r]<${wgslF32(NOT_GOOD_ENOUGH)}&&inner[r]);}
  if(anyThread(worth)){
   var exposedOther:PxW3;
   for(var r=0;r<${rows};r++){exposedOther[r]=${cast(V3, 'other[r].rgb*other[r].rgb')};}
   // The resurrected frame measured as it is against the image's own 3×3, neither held onto the
   // other: its 3×3 is of another time, and held onto the image within it — the image's value inside
   // the range of the old frame's neighbours, a kerb's lines, an old shadow's edge — it measured the
   // image wherever its neighbours spanned it, whatever the texel held (#1598).
   var none:array<${F},${rows}>;
   let fromOther=measureRejection(exposedInput,exposedInput,exposedOther,exposedOther,none,none,false,flickerOn,settled);
   // A quad whose texels restart apart is not resurrected: the update sends each texel of a
   // resurrected quad to that frame, and a texel that keeps the last image's history must keep the
   // last image's rejection.
   for(var r=0;r<${rows};r++){
    resurrect[r]=closer[r]&&fromOther.blend[r]-blend[r]>${wgslF32(BETTER_BY)}&&inner[r]&&quadRestartsAlike(pixel[r]);
    if(resurrect[r]){blend[r]=fromOther.blend[r];clampBlend[r]=fromOther.clampBlend[r];}
   }
  }
 }
 // @cut resurrect keep: if(f32(blend[0])+f32(blend[1])+f32(blend[${Math.min(2, rows - 1)}])+f32(blend[${Math.min(3, rows - 1)}])+f32(clampBlend[0])+f32(clampBlend[${Math.min(3, rows - 1)}])+select(0.0,1.0,resurrect[0])<-1e30){textureStore(rejectionOut,vec2i(0),vec4f(7.0));}`
}

/** The history each pixel keeps, its edges' 3×3 minimum, and the lift and the raise its words
 *  store. */
const liftsText = (
  rows: LaneRows,
  { F, V2, cast }: RejectionTypes,
) => ` // The history each pixel keeps, its edges' 3×3 minimum. At a depth edge whose nearer surface
 // moves on screen (\`nearerMoves\`), however slowly, the history's edge is none: the lift its 3×3
 // takes is none, and the history, which the Catmull-Rom read carries across the silhouette image
 // after image, is held to its box — the pixels that straddle it keep both surfaces in theirs
 // (#1598). Beside it, in the same exchange, the lift's medians but a restarting texel's, for the
 // validity's raise.
 var kept:PxW2;
 for(var r=0;r<${rows};r++){
  if(resurrect[r]){guide[r]=other[r];}
  let keptEdge=select(${cast(F, 'guide[r].a')},${F}(0.0),nearMoves[r]);
  kept[r]=${V2}(keptEdge,select(measured.liftMedian[r],${F}(1.0),isRestarted(word[r])));
 }
 let leastKept=min3x3W2(kept);
 var historyEdge:PxW1;var lifts:PxW1;var raises:PxW1;
 for(var r=0;r<${rows};r++){
  historyEdge[r]=leastKept[r].x;
  // A restart takes the lift and the drop of its own texel: on the render texels here, on the grid
  // of 2×2 in the history update, which reads it from the texel's word (\`resolveWgsl.ts\`).
  let restarted=isRestarted(word[r]);
  let reset=STEP==1&&restarted&&!resurrect[r];
  let edge=reprojectionEdge(word[r]);
  var lift=select(min(clampBlend[r],min(${cast(F, 'edge')},historyEdge[r])),0.0,reset);
  if(view.layers.x!=0.0&&astray[r]>0.0){lift=layeredLift(lift,astray[r]);}
  // The validity's raise, how far the clamp holds: the 3×3 least of the lift's medians. Where the
  // update holds the history whole to its box — its lift none —, a texel around that restarts gives
  // it none of its measure: that texel's history is a surface no texel takes, and a history held
  // whole to its box carries none of it. Taken, it dropped the far texel of a trailing edge — beside
  // the texels the mover uncovered, its lift none at the moving edge — to an eighth of a history at
  // most: its history, the edge brought along the mover's motion, gave way to this image's samples,
  // a render pixel's stairs. Where the update keeps some of the history past its box, the restart's
  // measure is taken as before: what the box lets past is held no longer for it (#1598).
  let whole=lift<=0.0&&!resurrect[r];
  lifts[r]=lift;raises[r]=select(select(clampBlend[r],leastKept[r].y,whole),0.0,reset);
 }
 // @cut edge keep: if(f32(historyEdge[0])+f32(historyEdge[1])+f32(historyEdge[${Math.min(2, rows - 1)}])+f32(historyEdge[${Math.min(3, rows - 1)}])+f32(guide[0].x)+f32(guide[${Math.min(3, rows - 1)}].y)<-1e30){textureStore(rejectionOut,vec2i(0),vec4f(8.0));}`

/** The outputs: shading history (`keptGuide`), field, rejection words. */
const outputsText = (
  rows: LaneRows,
  { F, V3, cast }: RejectionTypes,
) => ` for(var r=0;r<${rows};r++){
  if(!writes[r]){continue;}
  let g=place[r];
  // Each render texel of a resurrected quad takes that frame's reprojection, at its own depth
  // (\`resolveWgsl.ts\`). At the step 1 the quad is the texel.
  if(resurrect[r]){
   for(var k=0;k<STEP*STEP;k++){
    let t=quadCorner(g)+vec2i(k%STEP,k/STEP);
    if(any(t>=vec2i(view.render.xy))){continue;}
    let field=resurrectionField(screenOfTexel(t),closestDepthOf(t));
    textureStore(fieldOut,t,${FIELD_LAYERS.vector},vec4u(encodeVector(field.vector),0u,0u,0u));
    if(view.fraction.w!=0.0){textureStore(fieldOut,t,${FIELD_LAYERS.jacobian},vec4u(encodeReprojectionJacobian(field.jacobian.j0,field.jacobian.j1),0u,0u,0u));}
   }
  }
  let w=word[r];
  let edge=reprojectionEdge(w);
  let total=select(saturate(1.0-blend[r]*4.0),1.0,isRestarted(w));
  let rejectedShare=max(${cast(F, 'view.rates.y')},1.0-blend[r]);
  let taken=max(rejectedShare,total);
  textureStore(guideOut,g,vec4f(keptGuide(${cast('vec3f', 'input[r]')}*scale,guide[r].rgb,${cast('f32', 'taken')},g),edge));
  let bits=select(0u,${REJECTION_BITS.resurrected}u,resurrect[r])|select(0u,${REJECTION_BITS.rejected}u,blend[r]<0.25);
  var words=vec3f(${cast(V3, `blend[r]-${wgslF32(HALF_STEP)},lifts[r]-${wgslF32(HALF_STEP)},${wgslF32(1 - HALF_STEP)}-raises[r]`)});
  if(analysisShown()){
   words=analysisView(u32(view.params.w),g,w,${cast('f32', 'cellError[r]')},${cast('f32', 'flick.count[r]')},${['measured.plain[r]', 'measured.raw[r]', 'blend[r]'].map((e) => cast('f32', e)).join(',')});
  }
  storeRejection(g,size,vec4f(words,f32(bits)/255.0));
 }
}`

const entryText = (
  rows: LaneRows,
  t: RejectionTypes,
  wave: Wave | undefined,
  reduced: boolean,
  seeks: boolean,
) =>
  [
    entryHeadText(rows, t, wave, seeks),
    loadText(rows, reduced, t, seeks),
    ...(seeks ? [movingEdgesText(rows)] : []),
    relaxationText(rows, t),
    flickerReadText(rows),
    historiesText(rows, t),
    holdText(rows),
    resurrectText(rows, t),
    liftsText(rows, t),
    outputsText(rows, t),
  ].join('\n')

/**
 * THE SHADING REJECTION, one workgroup per `REJECT_SHADING_STRIDE` square of the texels of its grid
 * (`analysisGridWgsl.ts`: the render texels, or their 2×2 pooled, by the pipeline constant `STEP`
 * the level sets, `analysisStepOf`), after the history reprojection and the thin geometry
 * detection: how far each frame's history disagrees with the image in shading, which history each
 * pixel keeps, and what the later passes read of it — every step in the workgroup's network
 * (`networkOf`), no value of it stored between them. A grid texel loads its quad pooled: the
 * image's colour, the translucency and the flicker luma as the mean of its texels, the reprojection
 * words' flags by OR and their edges' least, how far they move the most; its histories along its
 * closest texel's vector (`analysisHistoriesWgsl.ts`). Its outputs are the grid's, the field of a
 * resurrected quad each of its render texels'.
 * - The flicker measure (`flickerMeasureWgsl.ts`), first, where the level rejects by it
 *   (`view.quality.x`) or an analysis view is shown: its error at each texel of the tile, none
 *   otherwise, and the flicker history it writes. The rejection widens by the error.
 * - The input for the rejection: the scene under the translucency composed with the translucency's
 *   3×3 blur — a pixel animation taking its whole colour into that blur —; the history: the shading
 *   history brought to this image (`guideAt`, `analysisHistoriesWgsl.ts`), held in 32 bits, squared
 *   back to the measurement space. Where the quad stands still (`standsStill`), the image as composed
 *   against the colour history at the points its texels sampled (`phaseColorAt`), both measured in
 *   32 bits and rounded once: the shading history is the image's mean over the jitter's cycle, and
 *   under it detail finer than a render texel — a mullion, a wire — comes and goes with the phase
 *   and reads as a change, wholly where it shifts its whole 3×3 alike (a pattern's moiré), so the
 *   history the update gathered at the display's resolution was clamped to one phase's samples and
 *   grown back image after image; against the history where the samples fell, a phase meets the
 *   values the earlier samples of those places left, and only the detail under a history pixel
 *   differs, as at the native resolution. The colour history's own rounding (`HistoryFormats.color`,
 *   stochastic, unbiased) is averaged by the pooling, the blur and the median, under the display's
 *   step the clamp is widened by.
 * - The input held to the history and the history to the input (each within the other's 3×3 box
 *   held within its own; a settled texel's input within its history's 5×5 box, `holdText`, one
 *   exchange more in a tile that holds one); the rejection of the last image's history (`measureRejection`), widened by the
 *   flicker error where the level rejects by it and by how far the stored history may stand from what
 *   it follows (`guideError`), relaxed by the thin geometry where it runs; the clamp's lift measured
 *   alike on the history as it stands, never held to the input, which keeps it only where the input
 *   spans it, in its filtered 3×3 box or by the flicker error's spread (#1598) — but on a still quad
 *   that still thin geometry was seen in within the jitter's last cycle (`stillWitnessed`), or of a
 *   view settled still (`view.draws.z`, `viewSettled`), held to it as the rejection's.
 * - Resurrection, where the history resurrects (`RESURRECTION`) and may this image
 *   (`view.resurrection.x`): the resurrected frame is closer to the image where, over the 3×3, the
 *   channels' differences to the last image's history less those to the resurrected one's sum past
 *   `CLOSER_SUM`, more than `CLOSER_MORE_THAN` texels of the 3×3 hold so, the texel is not off its screen
 *   and its material asks no restart; where some written texel of the workgroup is closer and
 *   rejected below `NOT_GOOD_ENOUGH`, the resurrected frame's rejection is measured too — of its
 *   history as it stands against the image's own 3×3, neither held onto the other, the frame's 3×3
 *   being of another time (#1598) —, and a texel
 *   closer to it whose rejection it betters by `BETTER_BY` is resurrected — on the grid of 2×2
 *   only a quad whose four texels restart alike, all or none (`quadRestartsAlike`) —: its
 *   rejection, clamp's lift, history and the reprojection of each of its render texels — the
 *   vector and, where the level reprojects by the field (`view.fraction.w`), the jacobian of the
 *   reprojection to that frame — are that frame's. The history update sends every render texel of
 *   a resurrected quad to that frame, so the words it applies are always those of the history it
 *   takes: a quad whose texels restart apart keeps the last image's rejection, its restarting
 *   texels restarting.
 * - The shading history for the next image (`keptGuide`, `guideWgsl.ts`): in a perception space, in
 *   32 bits, the image blended with the history the pixel keeps at the rejection's blend factor — at
 *   least the factor a whole history takes the image at, in full where the history is rejected or
 *   disoccluded —, rounded stochastically onto the grid of `guideFormat` (`HistoryFormats.guide`) by
 *   a draw of the grid texel and the image's draw index (`view.draws.x`), beside the reprojection
 *   edge. The clamp's
 *   lift: none where disoccluded and not resurrected, else the least of the clamp's lift, the
 *   reprojection edge and the kept history's edges over the 3×3; the validity's drop as far as the
 *   clamp holds — where the lift is none, of the texels around that do not restart (#1598) —; the
 *   bits the passes after it read (`REJECTION_BITS`): whether the frame to
 *   resurrect from holds the history better, whether the history is rejected below a quarter. An
 *   analysis view's words in place of the rejection's own.
 * The image's colour, the translucency, the reprojection word and the shading histories are loaded
 * once per texel of the tile; the flicker measure's error, the marks and the thin geometry mask where
 * the steps that read them run — the thin geometry on the render texels alone, where it runs.
 *
 * Run as a subgroup of the tile's width (`runAs`, `rejectionWaveOf`; else the plain program), the
 * network's horizontal exchange is a shuffle and its workgroup memory only the subgroups' first and
 * last rows (`rejectionNetworkWgsl.ts`): the same values.
 *
 * `reduced`: the translucency was drawn smaller than the image, read bilinear through the size it was drawn at
 * (`layersRead`) by every read of it, the vector the history follows's included (`layersShareAt`); else
 * the program compiles no bilinear read of it.
 *
 * `seeks`: the edges of what moves by itself are sought in the motion (`movingEdgesText`), for an image whose water says where it read
 * its bed (`TaaInputs.seeks`); else the program holds nothing of it.
 */
export const rejectShadingShader = (
  guideFormat: GPUTextureFormat,
  half = false,
  runAs?: Wave,
  reduced = false,
  rows: LaneRows = LANE_ROWS_GUARANTEED,
  seeks = false,
) => {
  const p = half ? HALF_PRECISION : FULL_PRECISION
  const wave = rejectionWaveOf(runAs)
  return wgslProgram(
    [
      rejectionBindingsText(guideFormat),
      rejectionHelpersText(),
      layeredText(rejectionTypes(p)),
      ...(seeks ? [MOVES_APART_TEXT] : []),
      entryText(rows, rejectionTypes(p), wave, reduced, seeks),
    ].join('\n'),
    [
      ...p.enable,
      ...packedStorageWgsl(guideFormat),
      TAA_VIEW_WGSL,
      colorSpacesWgsl(p),
      guideKeptWgsl(guideFormat),
      MEASURE_BYTE_WGSL,
      FLICKER_GATES_WGSL,
      REPROJECTED_WORD_WGSL,
      RESURRECTION_WGSL,
      ANALYSIS_HISTORIES_WGSL,
      followedVectorWgsl(reduced),
      TRANSLUCENCY_WGSL,
      layersRead(reduced, '').uses,
      ...layersAt(reduced, '').uses,
      measureWgsl(rows, p, guideFormat, wave),
      flickerMeasureWgsl(rejectionTypes(p), wave, rows),
      safeRcp,
    ],
  )
}
