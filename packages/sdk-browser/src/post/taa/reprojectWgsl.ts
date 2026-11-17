import { MEASURE_BYTE_WGSL } from './flickerLumaWgsl.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { PI, TWO_PI } from '../../../../math/src/wgsl/constants.ts'
import { ndcToPixel } from '../../../../math/src/wgsl/projection.ts'
import { clampToExtent } from '../../../../math/src/wgsl/sampling.ts'
import { TAA_VIEW_WGSL, packedStorageWgsl } from './bindingsWgsl.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { MAX_10_BIT_FLOAT } from '../../../../math/src/constants.ts'
import {
  DITHER_WGSL,
  LARGEST_SCENE_COLOR,
  quantizationErrorsOf,
  sceneColorWgsl,
  SCENE_COLOR_WORDS,
  SCENE_TEXEL_WORDS,
} from './colorSpaceWgsl.ts'
import { LDR_LUMA, storageDeclaration, type StorageForm } from './storageForms.ts'
import { LUMA_601_WGSL } from './luma601Wgsl.ts'
import { DEPTH_WGSL } from './depthWgsl.ts'
import {
  HOLE_FILL_WGSL,
  OCCLUDER_WORD_WGSL,
  RESTART_MARK,
  RIDGE_MARK,
  TEXEL_TILE,
} from './velocityWgsl.ts'
import { STILL_SLIDE } from './historyWgsl.ts'
import { TILE_CLAMP_WGSL } from './tileWgsl.ts'
import { FIELD_FORMAT, FIELD_LAYERS, REPROJECTION_FIELD_WGSL } from './reprojectionFieldWgsl.ts'
import { RESURRECTION_WGSL } from './resurrectionWgsl.ts'
import { followedVectorWgsl, REPROJECT_HELPERS_TEXT } from './reprojectHelpersWgsl.ts'

/** The reprojection pass's bindings. */
export const REPROJECT_BINDINGS = {
  view: 0,
  marks: 1,
  closest: 2,
  vectors: 3,
  occluders: 4,
  word: 5,
  field: 6,
  prevThin: 7,
  depth: 8,
  current: 9,
  sceneColor: 10,
  luma: 11,
  translucency: 12,
  layerMotion: 13,
  distortion: 14,
} as const

/** The flicker history; the shading history (the colour in the perceptual space and the
 *  reprojection edge it was made at) is kept in the device's `HistoryFormats.guide`. */
export const FLICKER_FORMAT: GPUTextureFormat = 'rgba8unorm'
/** The reprojection's word per render texel: the reprojection bits (`REPROJECT_BITS`), the
 *  reprojection edge in the eight bits above them, the last image's thin geometry coverage
 *  history in the eight above that (`thinGeometryWgsl.ts`) and the texel's still witness in the
 *  top eight (`stillWitness`), which the reprojection reads back from its own last word. */
export const REPROJECTED_FORMAT: GPUTextureFormat = 'r32uint'

/** The reprojection bits: off the last screen, disoccluded by parallax, pixel animation,
 *  disoccluded with the velocity of the occluder it took (hole-filled), for which this pass writes a zero
 *  jacobian and which only a diagnostic view reads (`rejectionWgsl.ts`), restarts: the pixel's material takes its motion vector
 *  for wrong (the level `full` of `RESPONSIVE_LEVELS`), so its history restarts as a disoccluded
 *  one's does and is never resurrected — where this image can resurrect a pixel at all
 *  (`view.resurrection.x`), the bit not set otherwise —, off the screen of the frame a pixel
 *  may be resurrected from, where this image can resurrect one, and beside a nearer surface: the
 *  texel's 3×3 holds a nearer one, whose velocity it took (the velocity pass's offset mark), its
 *  colour the far surface's at that depth edge, whatever the two surfaces' motions. */
export const REPROJECT_BITS = {
  offScreen: 1,
  disoccluded: 2,
  animated: 4,
  filled: 8,
  restarts: 16,
  resurrectionOffScreen: 32,
  nearer: 64,
} as const
/** The bit the still witness (`stillWitness`) starts at in the word: its top byte. */
export const WITNESS_SHIFT = 24

/**
 * What the reprojection's word of a render texel says, for the passes that are handed the word:
 * whether the texel is a pixel animation (`isAnimated`), whether its history restarts (off the
 * last screen, disoccluded or asked to by its material: `isRestarted`), whether its material asks
 * it to (`asksRestart`: it is then never resurrected), whether it lies beside a nearer surface
 * (`besideNearer`), its reprojection edge (`reprojectionEdge`), and whether still thin geometry
 * was seen at its place within the jitter's last cycle (`stillWitnessed`, `stillWitness`).
 */
export const REPROJECTED_FLAGS_WGSL = wgslBlock(
  'REPROJECTED_FLAGS_WGSL',
  [],
  `
fn isAnimated(word:u32)->bool{return (word&${REPROJECT_BITS.animated}u)!=0u;}
fn besideNearer(word:u32)->bool{return (word&${REPROJECT_BITS.nearer}u)!=0u;}
fn asksRestart(word:u32)->bool{return (word&${REPROJECT_BITS.restarts}u)!=0u;}
fn isRestarted(word:u32)->bool{return (word&${REPROJECT_BITS.offScreen | REPROJECT_BITS.disoccluded | REPROJECT_BITS.restarts}u)!=0u;}
fn reprojectionEdge(word:u32)->f32{return f32((word>>8u)&0xffu)/255.0;}
fn stillWitnessed(word:u32)->bool{return (word>>${WITNESS_SHIFT}u)!=0u;}`,
)

/**
 * THE STILL WITNESS of a render texel, the top byte of its word (`WITNESS_SHIFT`): how many images
 * more its place is taken to hold still geometry under a render texel (`stillWitness`). A sighting
 * (`witnessSighted`) — the texel a ridge (`RIDGE_MARK`, `thinRidge`), or beside one whose surface it
 * took (the marks' offset), where the line's history spreads past its own texel — sets it to the
 * jitter's phases (`TaaView.draws.w`, 255 at most); every other image takes one off its last value
 * (`last`, read from the texel's own word of the last image); where the place is not `carried` — the
 * texel's history restarts (`isRestarted`), or the vector it follows slides it by `STILL_SLIDE`
 * history pixels an image or more (`witnessHolds`), what the shading rejection takes for no still
 * quad — it is none. So a still line seen at some phase of each cycle is witnessed on every image,
 * the images whose jitter misses it in every texel around included; a line that moved away is
 * witnessed no longer where its place restarts (the parallax test sees what left), and else for the
 * images left of its last sighting at most. The witness is read at the texel's own place, by the
 * texel's own lane: no other lane writes it between the read and the write. A sighting beside a
 * ridge loads the marks of the texel whose surface it took, which the edge's neighbourhood read
 * (`neighbourEdge`): one load more where a texel took a neighbour's surface and is no ridge itself.
 */
const STILL_WITNESS_WGSL = wgslBlock(
  'STILL_WITNESS_WGSL',
  [TILE_CLAMP_WGSL],
  `
fn witnessHolds(v:vec2f)->bool{let slid=v*view.viewport.xy;return dot(slid,slid)<${wgslF32((2 * STILL_SLIDE) ** 2)};}
fn witnessSighted(mark:vec4u,seen:vec2i)->bool{
 if((mark.a&${RIDGE_MARK}u)!=0u){return true;}
 if((mark.r&0x80u)==0u){return false;}
 let o=vec2i(i32(mark.a&3u),i32((mark.a>>2u)&3u))-vec2i(1);
 return (textureLoad(marks,clampTexel(seen+o),0).a&${RIDGE_MARK}u)!=0u;
}
fn stillWitness(last:u32,ridge:bool,carried:bool)->u32{
 if(!carried){return 0u;}
 if(ridge){return min(view.draws.w,255u);}
 return max(last,1u)-1u;
}`,
)

/**
 * The reprojection's word of render texel `c` as the later passes read it, through their binding
 * `reprojected`, read once (`reprojectedWord`), and what it says (`REPROJECTED_FLAGS_WGSL`).
 */
export const REPROJECTED_WORD_WGSL = wgslBlock(
  'REPROJECTED_WORD_WGSL',
  [REPROJECTED_FLAGS_WGSL],
  `
fn reprojectedWord(c:vec2i)->u32{return textureLoad(reprojected,c,0).r;}`,
)

/** The reprojection's bindings, the LDR luma's in `lumaForm`, and its specialisation switch. */
const reprojectDeclarations = (lumaForm: StorageForm) =>
  `@group(0) @binding(${REPROJECT_BINDINGS.view}) var<uniform> view:TaaView;
@group(0) @binding(${REPROJECT_BINDINGS.marks}) var marks:texture_2d<u32>;
@group(0) @binding(${REPROJECT_BINDINGS.closest}) var closest:texture_2d<u32>;
@group(0) @binding(${REPROJECT_BINDINGS.vectors}) var vectors:texture_2d<u32>;
@group(0) @binding(${REPROJECT_BINDINGS.occluders}) var<storage,read> occluders:array<u32>;
@group(0) @binding(${REPROJECT_BINDINGS.word}) var reprojectedOut:texture_storage_2d<${REPROJECTED_FORMAT},read_write>;
@group(0) @binding(${REPROJECT_BINDINGS.field}) var fieldOut:texture_storage_2d_array<${FIELD_FORMAT},write>;
@group(0) @binding(${REPROJECT_BINDINGS.prevThin}) var prevThin:texture_2d<f32>;
@group(0) @binding(${REPROJECT_BINDINGS.depth}) var depth:texture_depth_2d;
@group(0) @binding(${REPROJECT_BINDINGS.current}) var current:texture_2d<f32>;
@group(0) @binding(${REPROJECT_BINDINGS.sceneColor}) var<storage,read_write> sceneColorOut:array<u32>;
${storageDeclaration(LDR_LUMA, lumaForm, 'write', REPROJECT_BINDINGS.luma)}
@group(0) @binding(${REPROJECT_BINDINGS.translucency}) var translucency:texture_2d<f32>;
@group(0) @binding(${REPROJECT_BINDINGS.layerMotion}) var layerMotion:texture_2d<f32>;
@group(0) @binding(${REPROJECT_BINDINGS.distortion}) var distortionOffsets:texture_2d<f32>;
override RESURRECTION:bool=false;`

/** The store of the LDR luma `luma` of texel `p` (place `at`), in the luma's form. */
const lumaStoreText = (form: StorageForm) =>
  form === 'texture'
    ? '  textureStore(lumaOut,p,vec4f(luma/(0.5+luma),0.0,0.0,0.0));'
    : `  let shift=(at&3u)*8u;
  atomicAnd(&lumaOut[at>>2u],~(0xffu<<shift));
  atomicOr(&lumaOut[at>>2u],(pack4x8unorm(vec4f(luma/(0.5+luma),0.0,0.0,0.0))&0xffu)<<shift);`

/** The scene colour the history update reads, held below the largest scene colour and the largest
 *  small float, rounded stochastically to the history's colour format `colorFormat`, and the
 *  texel's reprojection word `word` beside it (`SCENE_TEXEL_WORDS`); and, where the level runs the
 *  spatial anti-aliaser (view.quality.y), its LDR luma, which the anti-aliaser browses: a texel of
 *  an 8-bit texture, or a byte of a word others share — an atomic clears it, another sets it. */
const scenePackText = (
  colorFormat: GPUTextureFormat,
  lumaForm: StorageForm,
) => ` let image=textureLoad(current,p,0);
 let scene=min(min(image.rgb,vec3f(${wgslF32(LARGEST_SCENE_COLOR)})),vec3f(${wgslF32(MAX_10_BIT_FLOAT)}));
 let at=u32(p.y)*u32(view.analysisGrid.x)+u32(p.x);
 let dithered=ditherFloat(scene,frameRandom(p,u32(view.jitter.w)).x,${quantizationErrorsOf(colorFormat)});
 let packed=packSceneColor(vec4f(dithered,image.a));
 for(var k=0u;k<${SCENE_COLOR_WORDS}u;k++){sceneColorOut[at*${SCENE_TEXEL_WORDS}u+k]=packed[k];}
 sceneColorOut[at*${SCENE_TEXEL_WORDS}u+${SCENE_COLOR_WORDS}u]=word;
 if(view.quality.y>0.0){
  let luma=luma601(scene);
${lumaStoreText(lumaForm)}
 }`

/** The kernel up to the parallax test: the vector, the edge and the last position. */
const reprojectKernelHead = () =>
  `@compute @workgroup_size(${TEXEL_TILE},${TEXEL_TILE})
fn reprojectHistories(@builtin(global_invocation_id) gid:vec3u){
 let p=vec2i(gid.xy);
 if(any(p>=vec2i(view.render.xy))){return;}
 // The texel whose scene the pixel shows and the vector its history follows (\`followedVector\`): in
 // an image where nothing moves, the texel itself and its dilated vector.
 let followed=followedVector(p);
 let seen=followed.seen;
 let mark=textureLoad(marks,seen,0);
 let hasOffset=(mark.r&0x80u)!=0u;
 let preliminary=f32(mark.r&0x7fu)/127.0;
 let closestWord=textureLoad(closest,seen,0).r;
 let prevZ=abs(bitcast<f32>(closestWord));
 let animated=(closestWord&0x80000000u)!=0u;
 let zError=decodeDepthError(prevZ,mark.g);
 // The neighbourhood's edge is read only where the velocity pass's own does not exceed 0.9: a
 // \`select\` evaluates both its arms, so it read the nine neighbours' vectors and marks wherever the
 // texel took a neighbour's surface, every such texel of a still image (its edge one) included.
 var edge=1.0;
 if(hasOffset){
  edge=preliminary;
  if(preliminary<=0.9){edge=neighbourEdge(seen);}
 }
 let v=followed.vector;
 let screen=screenOfTexel(p);
 let prevScreen=screen-v;
 let offScreen=view.params.x!=0.0||any(prevScreen<vec2f(-1.0))||any(prevScreen>vec2f(1.0));
 // The occluders are this image's surfaces, each scattered to its own last place: the surface the
 // pixel shows left its word at \`seen\` less its vector, where the test reads it.
 let parallax=parallaxTest(screenOfTexel(seen),v,prevZ,zError,offScreen);
 // A pixel that follows the layer over it shows that layer: the parallax of the scene behind says
 // nothing of its history.
 let disoccluded=parallax.disoccluded&&!followed.layered;
 let filled=parallax.canFill&&disoccluded;`

/** The kernel past the parallax test: the resurrection's bit, the words and the field written,
 *  then the scene colour and the LDR luma (`scenePackText`). */
const reprojectKernelTail = (colorFormat: GPUTextureFormat, lumaForm: StorageForm) =>
  ` // Whether the point the texel's closest surface falls at in the frame a pixel may be resurrected
 // from lies off that frame's screen: at the texel's own depth, the one the shading rejection writes
 // a resurrected texel's field at (\`resurrectionField\`), so the bit and the field it lets through
 // read one point.
 var resurrectionOff=false;
 if(RESURRECTION&&view.resurrection.x!=0.0){
  let there=resurrectionPoint(screen,closestDepthOf(p));
  resurrectionOff=any(abs(there.xy)>vec2f(1.0));
 }
 let bits=select(0u,${REPROJECT_BITS.offScreen}u,offScreen)|select(0u,${REPROJECT_BITS.disoccluded}u,disoccluded)|select(0u,${REPROJECT_BITS.animated}u,animated)|select(0u,${REPROJECT_BITS.filled}u,filled)|select(0u,${REPROJECT_BITS.restarts}u,(mark.a&${RESTART_MARK}u)!=0u&&view.resurrection.x!=0.0)|select(0u,${REPROJECT_BITS.resurrectionOffScreen}u,resurrectionOff)|select(0u,${REPROJECT_BITS.nearer}u,hasOffset);
 // The coverage history is read only where the detection runs this image (\`view.quality.w\`), the one pass that reads the word's byte; else the byte is 0.
 var coverage=0u;
 if(view.quality.w!=0.0){
  let uv=ndcToPixel(prevScreen,view.prevRender.xy)*view.analysisGrid.zw;
  coverage=measureByte(textureLoad(prevThin,clampToExtent(vec2i(floor(uv*view.analysisGrid.xy)),vec2i(view.analysisGrid.xy)),0).r);
 }
 // The still witness (\`stillWitness\`), from the texel's own word of the last image.
 let carried=!isRestarted(bits)&&witnessHolds(v);
 let witness=stillWitness(textureLoad(reprojectedOut,p).r>>${WITNESS_SHIFT}u,witnessSighted(mark,seen),carried);
 let word=bits|(u32(round(edge*255.0))<<8u)|((coverage&0xffu)<<16u)|(witness<<${WITNESS_SHIFT}u);
 textureStore(reprojectedOut,p,vec4u(word,0u,0u,0u));
 let vector=select(v,screenVelocity(parallax.velocity),filled);
 textureStore(fieldOut,p,${FIELD_LAYERS.vector},vec4u(encodeVector(vector),0u,0u,0u));
 // A hole-filled texel has no jacobian: the occluder's velocity is all it knows; nor has one that
 // follows the layer over it, whose motion is all it knows.
 if((filled||followed.layered)&&view.fraction.w!=0.0){textureStore(fieldOut,p,${FIELD_LAYERS.jacobian},vec4u(encodeReprojectionJacobian(vec2f(0.0),vec2f(0.0)),0u,0u,0u));}
${scenePackText(colorFormat, lumaForm)}
}`

/**
 * The history reprojection, per render texel, after the nearest velocity (`velocityWgsl.ts`): what of
 * the last images the later passes read at each texel of this one —
 * - the texel's reprojection vector, the one its history follows (`followedVector`): the velocity
 *   dilated (`dilatedVector`) at the texel whose scene it shows — through a refracting layer, the one
 *   the distortion moved it to, whose marks and closest depth it then reads —, or the motion of the
 *   layer over it where that layer's light holds it, the parallax test then passed and no jacobian
 *   kept; the texel's own and nothing more loaded in an image where nothing moves;
 * - the reprojection edge over the 3×3's reprojection vectors: for each of the four pairs of opposite
 *   neighbours, one less the share of a render pixel each one's vector differs from the texel's
 *   along its own offset, the least of them, times 1.1; the velocity pass's own edge where it exceeds
 *   0.9, and none (one) where the texel took no neighbour's velocity, whose vectors are not read;
 *   off the last screen or on a cut, the texel is marked off screen;
 * - the parallax disocclusion: the closest occluders scattered where they stood (`velocityWgsl.ts`)
 *   read on the 2×2 around the last position of the surface the texel shows (`seen` less its vector:
 *   where that surface left its word, the history itself read at the texel's own place less it),
 *   each weighing how close its depth lies to the
 *   texel's own last depth — within three pixel diameters at its depth and the texel's own depth
 *   error —; where the hole-filling velocity of the closest of them matches the texel's own, the
 *   test is passed by that match; disoccluded below a half. A disoccluded texel takes that velocity
 *   as its reprojection, when it is one, so the history update reads the surface the occluder left;
 * - the thin geometry coverage history at the texel the reprojected point falls in, kept in the word
 *   for the thin geometry detection (`thinGeometryWgsl.ts`), read only where it runs this image
 *   (`view.quality.w`: a uniform branch, none taken else, the byte 0);
 * - the still witness (`stillWitness`), in the word's top byte: the jitter's phases where the texel
 *   is a ridge (`RIDGE_MARK`) or beside one whose surface it took (`witnessSighted`), one less than
 *   its own last word's else, none where its history restarts or the vector it follows slides it —
 *   what the shading rejection reads to keep a still line's lift on the images whose jitter misses
 *   it (`stillWitnessed`, `rejectionWgsl.ts`);
 * - where the history resurrects (`RESURRECTION`) and this image may (`view.resurrection.x`),
 *   whether the point the texel's closest surface falls at in the frame a pixel may be resurrected
 *   from (`resurrectionPoint`) lies off that frame's screen, a bit of the word.
 * - the image's colour, written for the passes after the shading analysis (`scenePackText`): the scene
 *   colour into a buffer of its words in the history's colour format `colorFormat`
 *   (`sceneColorWgsl`), the texel's word beside them (`SCENE_TEXEL_WORDS`), which the history update
 *   reads, and, where the level runs the spatial
 *   anti-aliaser, its LDR luma, which the anti-aliaser browses: a texel of an `r8unorm` texture
 *   (`lumaForm`), else a byte a texel of a buffer (`LDR_LUMA.words`) — four texels of a row share a
 *   word, and the texels of one word may be two workgroups': each texel clears its byte and sets it,
 *   two atomics on bytes no other texel touches.
 * The shading analysis brings its own histories to this image (`analysisHistoriesWgsl.ts`).
 * A vector load, a marks load and a depth load where the texel took a neighbour's velocity, and 9
 * of each for its edge where the velocity pass's edge is 0.9 or less (never at a still image), a
 * coverage history load (where the detection runs), 4 occluder words, the
 * texel's own last word (4 bytes) and the image's colour per render texel, the marks of the texel
 * whose surface it took where it took one and is no ridge; where it resurrects, a marks load and a
 * depth load more. In an image
 * whose layers give the history something to follow (`TaaView.layers`): the distortion's offsets
 * (8 bytes) where the refraction is followed, the layer's motion (4 bytes) where the layers' is, and
 * the translucency and the image's colour (16 bytes) where that motion stands apart.
 */
export const reprojectShader = (colorFormat: GPUTextureFormat, lumaForm: StorageForm = 'buffer') =>
  wgslProgram(
    `${reprojectDeclarations(lumaForm)}
${REPROJECT_HELPERS_TEXT}
${reprojectKernelHead()}
${reprojectKernelTail(colorFormat, lumaForm)}`,
    [
      MEASURE_BYTE_WGSL,
      ...packedStorageWgsl(...(lumaForm === 'texture' ? [LDR_LUMA.format] : [])),
      DITHER_WGSL,
      sceneColorWgsl(colorFormat),
      LUMA_601_WGSL,
      TAA_VIEW_WGSL,
      DEPTH_WGSL,
      // The layers the image's size: the layers' motion is drawn only then (`drawLayerMotion`).
      followedVectorWgsl(false),
      HOLE_FILL_WGSL,
      REPROJECTION_FIELD_WGSL,
      OCCLUDER_WORD_WGSL,
      RESURRECTION_WGSL,
      REPROJECTED_FLAGS_WGSL,
      STILL_WITNESS_WGSL,
      clampToExtent,
      ndcToPixel,
      PI,
      TWO_PI,
    ],
  )
