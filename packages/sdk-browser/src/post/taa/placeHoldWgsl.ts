import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { TAA_VIEW_WGSL } from './bindingsWgsl.ts'
import { SCENE_COLOR_WORDS, SCENE_TEXEL_WORDS } from './colorSpaceWgsl.ts'
import { HELD_BIT, SAMPLE_PLACE_WGSL } from './samplePlaceWgsl.ts'
import { REDUCED_LAYERS_WGSL } from './translucencyWgsl.ts'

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
} as const
/** The side of the pass's workgroup, in render texels. */
export const HOLD_TILE = 8
/** The tile and the texel read around it on each side. */
const SPAN = HOLD_TILE + 2
/** @internal How many texels a tile reads. */
export const HOLD_READS = SPAN * SPAN
/** The most what the layers do to the scene may change over the texels around one whose bed is moved: a share of the brightest of
 *  them, the display's white at the most, for the light they add; a share of the most they let through; and of the whole display
 *  for the display layers. Half a texel of it is some one level of 255 at the most. */
const STEADY = 0.01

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
// Of each texel read: 0 no water; 1 water; 2 water that tells a place; 4 more where a layer bends the scene there. Then the light the layers add, the share of the scene they
// let through, the brightest channel of the image, and the display layers' tint and what they add.
var<workgroup> wet:array<u32,${HOLD_READS}>;
var<workgroup> light:array<vec3f,${HOLD_READS}>;
var<workgroup> through:array<vec3f,${HOLD_READS}>;
var<workgroup> bright:array<f32,${HOLD_READS}>;
var<workgroup> tint:array<vec3f,${HOLD_READS}>;
var<workgroup> added:array<vec3f,${HOLD_READS}>;
/** Whether a texel read tells a place. */
var<workgroup> tells:atomic<u32>;
`

/** What a tile reads of a texel: the water, then, where a texel tells a place, the layers over it. */
const HOLD_READS_TEXT = `fn texelRead(i:u32,group:vec2u)->vec2i{
 return clamp(vec2i(group*${HOLD_TILE}u+vec2u(i%${SPAN}u,i/${SPAN}u))-1,vec2i(0),vec2i(view.render.xy)-1);
}
fn readWater(i:u32,group:vec2u){
 let N=textureLoad(place,texelRead(i,group),0).xyz;
 var seen=select(0u,1u,dot(N,N)>0.25);
 if(any(placeOf(N).xy!=vec2f(0.0))){seen=2u;atomicStore(&tells,1u);}
 wet[i]=seen;
}
fn layersOver()->bool{return textureDimensions(translucency).x>1u;}
// Whether a glass bends the scene: by its target, since the view's word is 0 in a still image, which it bends as well.
fn bentOver()->bool{return textureDimensions(distortionOffsets).x>1u;}
fn filtersOver()->bool{return textureDimensions(filterNow).x>1u;}
fn readLayers(i:u32,group:vec2u){
 if(atomicLoad(&tells)==0u){return;}
 let p=texelRead(i,group);
 if(bentOver()){
  let o=textureLoad(distortionOffsets,p,0);
  if(any(o.rg!=o.ba)){wet[i]+=4u;}
 }
 if(filtersOver()){tint[i]=textureLoad(filterNow,p,0).rgb;added[i]=textureLoad(addNow,p,0).rgb;}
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
 let seen=textureLoad(current,p,0).rgb;
 bright[i]=max(seen.r,max(seen.g,seen.b));
}
`

/** Whether a texel is held, from those about it, and the pass. */
const HOLD_TEXT = `fn holds(lane:u32)->bool{
 let own=(lane/${HOLD_TILE}u+1u)*${SPAN}u+lane%${HOLD_TILE}u+1u;
 if((wet[own]&3u)!=2u){return false;}
 let layered=layersOver();let filters=filtersOver();
 var apart=false;var most=0.0;
 var lit=light[own];var dim=lit;var clear=through[own];var veiled=clear;
 var tintMost=tint[own];var tintLeast=tintMost;var addedMost=added[own];var addedLeast=addedMost;
 for(var k=0u;k<9u;k++){
  let i=own-${SPAN + 1}u+k%3u+(k/3u)*${SPAN}u;
  apart=apart||wet[i]==0u||wet[i]>=4u;
  if(layered){
   lit=max(lit,light[i]);dim=min(dim,light[i]);
   clear=max(clear,through[i]);veiled=min(veiled,through[i]);
   most=max(most,bright[i]);
  }
  if(filters){
   tintMost=max(tintMost,tint[i]);tintLeast=min(tintLeast,tint[i]);
   addedMost=max(addedMost,added[i]);addedLeast=min(addedLeast,added[i]);
  }
 }
 let filtersApart=filters&&any(max(tintMost-tintLeast,addedMost-addedLeast)>vec3f(${STEADY}));
 return apart||filtersApart||(layered&&(any(lit-dim>vec3f(${STEADY}*min(most,1.0)))||any(clear-veiled>${STEADY}*clear)));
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
 if(any(at>=vec2u(view.render.xy))||!holds(lane)){return;}
 sceneColor[(at.y*u32(view.analysisGrid.x)+at.x)*${SCENE_TEXEL_WORDS}u+${SCENE_COLOR_WORDS}u]|=${HELD_BIT}u;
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
 * Reads a render texel, shared by the tile: 1.6 of the normals; in a tile that tells a place, 1.6 of the offsets where the image bends its
 * scene, 1.6 of the image and of each of the layers' targets where it draws layers — four times that of layers drawn smaller, read
 * bilinearly as the image composed them —, 1.6 of each of the display layers where it has any.
 */
export const placeHoldShader = () =>
  wgslProgram(`${HOLD_BINDINGS_TEXT}${HOLD_READS_TEXT}${HOLD_TEXT}`, [
    TAA_VIEW_WGSL,
    SAMPLE_PLACE_WGSL,
    REDUCED_LAYERS_WGSL,
  ])
