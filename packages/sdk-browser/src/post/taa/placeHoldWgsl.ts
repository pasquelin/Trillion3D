import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { NO_LAYER_MOTION } from '../../blend/responsive.ts'
import { TAA_VIEW_WGSL } from './bindingsWgsl.ts'
import { SCENE_COLOR_WORDS, SCENE_TEXEL_WORDS } from './colorSpaceWgsl.ts'
import { HELD_BIT, SAMPLE_PLACE_WGSL } from './samplePlaceWgsl.ts'
import { REDUCED_LAYERS_WGSL, TRANSLUCENCY_WGSL } from './translucencyWgsl.ts'
import { CAMERA_MOTION_WGSL, PACK_DEPTH_OFFSET } from './nearestSurfaceWgsl.ts'
import { REPROJECTION_VECTOR_WGSL } from './velocityWgsl.ts'
import { ANALYSIS_CELL_WGSL } from './analysisGridWgsl.ts'
import { DEPTH_WGSL } from './depthWgsl.ts'
import { REJECTION_BITS } from './rejectionBits.ts'
import { FIELD_FORMAT, FIELD_LAYERS, REPROJECTION_FIELD_WGSL } from './reprojectionFieldWgsl.ts'

/** The bindings of the pass that holds the bed's texels beside something else (`placeHoldShader`). */
export const HOLD_BINDINGS = {
  view: 0,
  sceneColor: 1,
  place: 2,
  distortion: 3,
  translucency: 4,
  modulation: 5,
  current: 6,
  tint: 7,
  added: 8,
  depth: 9,
  field: 10,
  vectors: 11,
  layerMotion: 12,
  rejection: 13,
  sampler: 14,
} as const
/** The side of the pass's workgroup, in render texels. */
export const HOLD_TILE = 8
/** The tile and the texel read around it on each side. */
const SPAN = HOLD_TILE + 2
/** @internal How many texels a tile reads. */
export const HOLD_READS = SPAN * SPAN
/** The most what the layers do to the scene may change over the texels around one whose bed is moved: a share of the brightest of
 *  them, a pre-exposed image's white at the most, for the light they add; a share of the most they let through; and of the whole display
 *  for the display layers. Half a texel of it is some one level of 255 at the most. */
const STEADY = 0.01
/** How far, in render texels, the bed's history must lie from the surface's for the layers there to be asked: under it the nine about the
 *  texel tell (`holds`). */
const SLIDE_LEAST = 0.05

/** The pass's bindings, and what a tile keeps of the texels it reads. */
const HOLD_BINDINGS_TEXT = `
@group(0) @binding(${HOLD_BINDINGS.view}) var<uniform> view:TaaView;
@group(0) @binding(${HOLD_BINDINGS.sceneColor}) var<storage,read_write> sceneColor:array<u32>;
@group(0) @binding(${HOLD_BINDINGS.place}) var place:texture_2d<f32>;
@group(0) @binding(${HOLD_BINDINGS.distortion}) var distortionOffsets:texture_2d<f32>;
@group(0) @binding(${HOLD_BINDINGS.translucency}) var translucency:texture_2d<f32>;
@group(0) @binding(${HOLD_BINDINGS.modulation}) var modulation:texture_2d<f32>;
@group(0) @binding(${HOLD_BINDINGS.current}) var current:texture_2d<f32>;
@group(0) @binding(${HOLD_BINDINGS.tint}) var filterNow:texture_2d<f32>;
@group(0) @binding(${HOLD_BINDINGS.added}) var addNow:texture_2d<f32>;
@group(0) @binding(${HOLD_BINDINGS.depth}) var depth:texture_depth_2d;
@group(0) @binding(${HOLD_BINDINGS.field}) var fieldOut:texture_storage_2d_array<${FIELD_FORMAT},write>;
@group(0) @binding(${HOLD_BINDINGS.vectors}) var vectors:texture_2d<u32>;
@group(0) @binding(${HOLD_BINDINGS.layerMotion}) var layerMotion:texture_2d<f32>;
@group(0) @binding(${HOLD_BINDINGS.rejection}) var rejection:texture_2d<f32>;
@group(0) @binding(${HOLD_BINDINGS.sampler}) var layersSampler:sampler;
// Of each texel read: 0 no water; 1 water; 2 water that shows its bed; 4 more where a layer bends the scene there. Then the light the layers add, the share of the scene they
// let through, the brightest channel of the image, and the display layers' tint and what they add.
var<workgroup> wet:array<u32,${HOLD_READS}>;
var<workgroup> light:array<vec3f,${HOLD_READS}>;
var<workgroup> through:array<vec3f,${HOLD_READS}>;
var<workgroup> bright:array<f32,${HOLD_READS}>;
var<workgroup> tint:array<vec3f,${HOLD_READS}>;
var<workgroup> added:array<vec3f,${HOLD_READS}>;
/** Whether a texel read shows its bed. */
var<workgroup> tells:atomic<u32>;
/** Whether a layer covers a texel read: the layers' targets hold none where nothing is drawn. */
var<workgroup> laid:atomic<u32>;
`

/** What a tile reads of a texel: the water, then, where a texel shows its bed, the layers over it. */
const HOLD_READS_TEXT = `fn texelRead(i:u32,group:vec2u)->vec2i{
 return clamp(vec2i(group*${HOLD_TILE}u+vec2u(i%${SPAN}u,i/${SPAN}u))-1,vec2i(0),vec2i(view.render.xy)-1);
}
fn readWater(i:u32,group:vec2u){
 let N=textureLoad(place,texelRead(i,group),0).xyz;
 var seen=select(0u,1u,dot(N,N)>0.25);
 if(placeOf(N).z!=0.0){seen=2u;atomicStore(&tells,1u);}
 wet[i]=seen;
}
fn layersOver()->bool{return textureDimensions(translucency).x>1u;}
// Whether a glass bends the scene: by its target, since the view's word is 0 in a still image, which it bends as well.
fn bentOver()->bool{return textureDimensions(distortionOffsets).x>1u;}
fn filtersOver()->bool{return textureDimensions(filterNow).x>1u;}
// Whether the vectors hold the bed's motion: one texel stands for them where they do not.
fn bedSlides()->bool{return textureDimensions(vectors).x>1u;}
fn readLayers(i:u32,group:vec2u){
 if(atomicLoad(&tells)==0u){return;}
 let p=texelRead(i,group);
 if(bentOver()){
  let o=textureLoad(distortionOffsets,p,0);
  if(any(o.rg!=o.ba)){wet[i]+=4u;}
 }
 if(filtersOver()){
  tint[i]=textureLoad(filterNow,p,0).rgb;added[i]=textureLoad(addNow,p,0).rgb;
  if(any(tint[i]!=vec3f(1.0))||any(added[i]!=vec3f(0.0))){atomicStore(&laid,1u);}
 }
 if(!layersOver()){return;}
 let modulated=textureDimensions(modulation).x>1u;
 var over:vec4f;var times=vec3f(1.0);
 if(view.resurrection.z>0.0){
  let at=vec2f(p)+0.5;
  over=reducedLayersAt(translucency,at,view.render.xy,view.resurrection.zw);
  if(modulated){times=reducedLayersAt(modulation,at,view.render.xy,view.resurrection.zw).rgb;}
 }else{
  over=textureLoad(translucency,p,0);
  if(modulated){times=textureLoad(modulation,p,0).rgb;}
 }
 light[i]=over.rgb;through[i]=over.a*times;
 if(any(light[i]!=vec3f(0.0))||any(through[i]!=vec3f(1.0))){atomicStore(&laid,1u);}
 let seen=textureLoad(current,p,0).rgb;
 bright[i]=max(seen.r,max(seen.g,seen.b));
}
`

/** @internal What is said of a texel: its bed stays at its centre. */
export const HELD = 1
/** @internal What is said of a texel: its history follows the water's surface. */
export const STAYS = 2

/** What the layers do over some texels, whether they do it alike, what is said of a texel from those about it (`holds`), whether its
 *  history lay under other layers (`carried`), and the pass. */
const HOLD_TEXT = `${PACK_DEPTH_OFFSET}
struct Over{most:f32,lit:vec3f,dim:vec3f,clear:vec3f,veiled:vec3f,tintMost:vec3f,tintLeast:vec3f,addedMost:vec3f,addedLeast:vec3f}
fn overOne(i:u32)->Over{return Over(bright[i],light[i],light[i],through[i],through[i],tint[i],tint[i],added[i],added[i]);}
fn overBoth(a:Over,b:Over)->Over{
 return Over(max(a.most,b.most),max(a.lit,b.lit),min(a.dim,b.dim),max(a.clear,b.clear),min(a.veiled,b.veiled),max(a.tintMost,b.tintMost),min(a.tintLeast,b.tintLeast),max(a.addedMost,b.addedMost),min(a.addedLeast,b.addedLeast));
}
fn layersPart(o:Over)->bool{
 if(filtersOver()&&any(max(o.tintMost-o.tintLeast,o.addedMost-o.addedLeast)>vec3f(${STEADY}))){return true;}
 return layersOver()&&(any(o.lit-o.dim>vec3f(${STEADY}*min(o.most,1.0)))||any(o.clear-o.veiled>${STEADY}*o.clear));
}
fn cellOf(lane:u32)->vec2u{return vec2u(lane%${HOLD_TILE}u,lane/${HOLD_TILE}u)+1u;}
fn holds(lane:u32)->u32{
 let cell=cellOf(lane);let own=cell.y*${SPAN}u+cell.x;
 if((wet[own]&3u)!=2u){return 0u;}
 let layered=atomicLoad(&laid)!=0u;
 var apart=false;
 var over:Over;
 if(layered){over=overOne(own);}
 for(var k=0u;k<9u;k++){
  let i=own-${SPAN + 1}u+k%3u+(k/3u)*${SPAN}u;
  apart=apart||wet[i]==0u||wet[i]>=4u;
  if(layered){over=overBoth(over,overOne(i));}
 }
 if(layered&&layersPart(over)){return ${HELD | STAYS}u;}
 return select(0u,${HELD}u,apart);
}
// The layers of a target as the four texels about the corner \`corner\` of the image hold them on the mean, at the size they were drawn at.
fn layersAbout(layers:texture_2d<f32>,corner:vec2f,drawn:vec2f)->vec4f{
 let at=clamp(corner*view.render.zw*drawn,vec2f(0.5),drawn-0.5);
 return textureSampleLevel(layers,layersSampler,at/vec2f(textureDimensions(layers)),0.0);
}
// The layers over the four texels about a corner, on the mean, \`most\` the brightness they are held to: those of the tile from \`i\` on.
fn overTile(i:u32,most:f32)->Over{
 let lit=(light[i]+light[i+1u]+light[i+${SPAN}u]+light[i+${SPAN + 1}u])*0.25;
 let clear=(through[i]+through[i+1u]+through[i+${SPAN}u]+through[i+${SPAN + 1}u])*0.25;
 let tinted=(tint[i]+tint[i+1u]+tint[i+${SPAN}u]+tint[i+${SPAN + 1}u])*0.25;
 let more=(added[i]+added[i+1u]+added[i+${SPAN}u]+added[i+${SPAN + 1}u])*0.25;
 return Over(most,lit,lit,clear,clear,tinted,tinted,more,more);
}
// Those past the tile, read about \`corner\` of the image.
fn overAbout(corner:vec2f,most:f32)->Over{
 var lit=vec3f(0.0);var clear=vec3f(1.0);var tinted=vec3f(1.0);var more=vec3f(0.0);
 if(layersOver()){
  let drawn=select(view.render.xy,view.resurrection.zw,view.resurrection.z>0.0);
  let lay=layersAbout(translucency,corner,drawn);
  lit=lay.rgb;clear=vec3f(lay.a);
  if(textureDimensions(modulation).x>1u){clear*=layersAbout(modulation,corner,drawn).rgb;}
 }
 if(filtersOver()){tinted=layersAbout(filterNow,corner,view.render.xy).rgb;more=layersAbout(addNow,corner,view.render.xy).rgb;}
 return Over(most,lit,lit,clear,clear,tinted,tinted,more,more);
}
// Whether the history of a texel lay under other layers than it does, the bed's vector leading it \`slid\` texels aside of where the surface's
// leads: the four texels by four about that place, as four means, differ, or the plane through them does not pass by the texel's own. A
// veil that thickens evenly is one plane, however far; the edge of a layer is none, in the four or jumped. Those of the tile are at hand.
fn carried(p:vec2i,own:u32,slid:vec2f)->bool{
 if(all(abs(slid)<vec2f(${SLIDE_LEAST}))){return false;}
 let first=floor(vec2f(p)-slid)-1.0;
 let cell=vec2f(vec2u(own%${SPAN}u,own/${SPAN}u))+first-vec2f(p);
 let near=all(cell>=vec2f(0.0))&&all(cell<=vec2f(${SPAN - 4}.0));
 if(near&&atomicLoad(&laid)==0u){return false;}
 let here=overOne(own);
 let off=(vec2f(p)-first-1.5)*0.25;
 var over:Over;
 var plane=Over(here.most,vec3f(0.0),vec3f(0.0),vec3f(0.0),vec3f(0.0),vec3f(0.0),vec3f(0.0),vec3f(0.0),vec3f(0.0));
 for(var k=0u;k<4u;k++){
  let aside=vec2u(k&1u,k>>1u);
  var there:Over;
  if(near){let c=vec2u(cell)+2u*aside;there=overTile(c.y*${SPAN}u+c.x,here.most);}
  else{there=overAbout(first+1.0+2.0*vec2f(aside),here.most);}
  if(k==0u){over=there;}else{over=overBoth(over,there);if(layersPart(over)){return true;}}
  let share=0.25+dot(off,vec2f(aside)*2.0-1.0);
  plane.lit+=there.lit*share;plane.clear+=there.clear*share;plane.tintMost+=there.tintMost*share;plane.addedMost+=there.addedMost*share;
 }
 plane.dim=plane.lit;plane.veiled=plane.clear;plane.tintLeast=plane.tintMost;plane.addedLeast=plane.addedMost;
 return layersPart(overBoth(here,plane));
}
// Whether the vector of a texel is the surface's to write again: not where the texel takes an older image's history, whose reprojection the
// rejection wrote, nor where it took the vector of what stands nearer beside it (\`nearestSurface\`), which may move by itself.
fn vectorOwn(p:vec2i,own:u32)->bool{
 if((analysisBitsAt(p)&${REJECTION_BITS.resurrected}u)!=0u){return false;}
 if((wet[own+1u]&3u)!=0u&&(wet[own-1u]&3u)!=0u&&(wet[own+${SPAN}u]&3u)!=0u&&(wet[own-${SPAN}u]&3u)!=0u){return true;}
 let most=vec2i(view.render.xy)-1;
 let z=textureLoad(depth,p,0);let zError=pixelDeviceZError(z);
 var packed=packDepthOffset(vec2i(0),z);
 for(var axis=0;axis<2;axis++){
  let aside=select(vec2i(0,1),vec2i(1,0),axis==0);
  let z0=textureLoad(depth,min(p+aside,most),0);let z1=textureLoad(depth,max(p-aside,vec2i(0)),0);
  if((z0+z1)*0.5-z<=max(abs(z1-z0)*0.25,zError)){continue;}
  packed=max(packed,max(packDepthOffset(aside,z0),packDepthOffset(-aside,z1)));
 }
 let beside=i32(own)+i32(packed&3u)-1+(i32((packed>>2u)&3u)-1)*${SPAN};
 return (wet[beside]&3u)!=0u;
}
fn surfaceVector(p:vec2i,own:u32)->vec2f{
 var still=vec2f(0.0);
 // A camera that stands moves nothing: its depth is not read.
 if(view.draws.y==0u){still=cameraOnlyMotion(screenOfTexel(p),textureLoad(depth,p,0));}
 if(view.layers.x==0.0||!layersOver()){return still;}
 let layer=textureLoad(layerMotion,p,0).rg;
 if(layer.x>=${NO_LAYER_MOTION}.0){return still;}
 let covers=translucencyRatio(textureLoad(current,p,0).rgb,vec4f(light[own],max(through[own].r,max(through[own].g,through[own].b))))>0.5;
 return select(still,screenVelocity(layer),covers);
}
// The vector of the surface, and 1 where the texel of which \`said\` is said takes it in place of the bed's; 0 else.
fn surfaceInstead(p:vec2i,own:u32,said:u32)->vec3f{
 if(!bedSlides()||(wet[own]&3u)!=2u||!(layersOver()||filtersOver())){return vec3f(0.0);}
 let stays=(said&${STAYS}u)!=0u;
 var word=0u;
 if(!stays){word=textureLoad(vectors,p,0).r;if(!hasOwnMotion(word)){return vec3f(0.0);}}
 let surface=surfaceVector(p,own);
 if(!stays&&!carried(p,own,pixelVelocity(decodeVector(word)-surface))){return vec3f(0.0);}
 return vec3f(surface,select(0.0,1.0,vectorOwn(p,own)));
}
@compute @workgroup_size(${HOLD_TILE},${HOLD_TILE}) fn holdPlaces(@builtin(workgroup_id) id:vec3u,@builtin(local_invocation_index) lane:u32){
 let more=lane+${HOLD_TILE * HOLD_TILE}u;
 readWater(lane,id.xy);
 if(more<${HOLD_READS}u){readWater(more,id.xy);}
 workgroupBarrier();
 readLayers(lane,id.xy);
 if(more<${HOLD_READS}u){readLayers(more,id.xy);}
 workgroupBarrier();
 let at=id.xy*${HOLD_TILE}u+vec2u(lane%${HOLD_TILE}u,lane/${HOLD_TILE}u);
 let inside=all(at<vec2u(view.render.xy));
 let said=holds(lane);
 if(!inside){return;}
 let p=vec2i(at);
 if((said&${HELD}u)!=0u){sceneColor[(at.y*u32(view.analysisGrid.x)+at.x)*${SCENE_TEXEL_WORDS}u+${SCENE_COLOR_WORDS}u]|=${HELD_BIT}u;}
 let cell=cellOf(lane);let own=cell.y*${SPAN}u+cell.x;
 let taken=surfaceInstead(p,own,said);
 if(taken.z==0.0){return;}
 textureStore(fieldOut,p,${FIELD_LAYERS.vector},vec4u(encodeVector(taken.xy),0u,0u,0u));
 if(view.fraction.w!=0.0){textureStore(fieldOut,p,${FIELD_LAYERS.jacobian},vec4u(encodeReprojectionJacobian(vec2f(0.0),vec2f(0.0)),0u,0u,0u));}
}`

/**
 * WHICH TEXELS OF THE BED STAY AT THEIR CENTRE. The bed alone lies off the centres (`samplePlaceWgsl.ts`): what stands in the water or
 * before it was sampled at them, and the update moves its whole kernel. So a texel is held (`HELD_BIT`, laid on its word of the scene
 * colour's buffer) where one of the nine about it
 * - shows no water: its normal is 0 where none is drawn, about 1 long elsewhere, whichever way it leans;
 * - shows the scene bent by a layer (`distortion`), another place's colour;
 * or where what the layers do to the scene changes over the nine, on any channel: the light they add, whatever their mode, or the share of
 * the scene they let through, the transmittance times the modulation; or, where the layers that multiply or subtract act on the display's
 * values (`../../blend/display/displayFilter.ts`), their tint and what they add, which the update resolves by the same kernel. Under a layer
 * all alike, the bed moves as in the open.
 *
 * Where a layer begins, or where the texel's history lies under other layers than it does (`carried`), wherever the bed's vector leads it,
 * the history follows the water's
 * surface, or the layer that covers it, as it does without the bed's own motion (`waterBedMotionWgsl.ts`): the layer stands over a bed that
 * ripples slide, and a history that slid with it carried the layer's edge away. The vector the reprojection wrote is written again, where it is
 * the texel's own (`vectorOwn`). The analysis ran before: its rejection measured the history the bed's vector led to. Where the bed's vectors
 * are not drawn (`bedSlides`), nothing is written again. In an image that draws layers alone, a texel of the bed: one read of the vectors;
 * where they move, one of the depth under a camera that moves, and two more where a layer moves by itself; where its history lies aside and
 * past the texels the tile read, two to four bilinear reads of each of the layers' targets; and, a texel whose vector is written again, one
 * of the rejection, and five more of the depth beside something out of the water.
 *
 * Reads a render texel, shared by the tile: 1.6 of the normals; in a tile that shows a bed, 1.6 of the offsets where the image bends its
 * scene, 1.6 of the image and of each of the layers' targets where it draws layers — four times that of layers drawn smaller, read
 * bilinearly as the image composed them —, 1.6 of each of the display layers where it has any.
 */
export const placeHoldShader = () =>
  wgslProgram(`${HOLD_BINDINGS_TEXT}${HOLD_READS_TEXT}${HOLD_TEXT}`, [
    TAA_VIEW_WGSL,
    ANALYSIS_CELL_WGSL,
    DEPTH_WGSL,
    SAMPLE_PLACE_WGSL,
    REDUCED_LAYERS_WGSL,
    TRANSLUCENCY_WGSL,
    CAMERA_MOTION_WGSL,
    REPROJECTION_VECTOR_WGSL,
    REPROJECTION_FIELD_WGSL,
  ])
