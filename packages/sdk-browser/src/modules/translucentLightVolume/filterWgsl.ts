import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import {
  TRANSLUCENT_LIGHT_VOLUME_FRAME_WGSL,
  TRANSLUCENT_LIGHT_VOLUME_TEXEL_WGSL,
} from '../../lighting/translucency/frameWgsl.ts'
import { TRANSLUCENCY_WORKGROUP, VOLUME_FORMAT } from '../../lighting/translucency/layout.ts'

/** Where the filters bind what they read and write, in group 0: the frame, the texture the injection wrote, a volume
 *  read (`volume`: the image before's for the temporal pass, the temporal pass's for the blur — a stand-in
 *  where the blur reads the injected light) and the volume written (`written`), all of the one layout (`VOLUME_FORMAT`). */
export const FILTER_BINDING = {
  frame: 0,
  injected: 1,
  volume: 2,
  written: 3,
  marks: 4,
  historyMarks: 5,
} as const
const b = FILTER_BINDING

/**
 * THE TWO FILTERS OF THE INJECTED LIGHT, in this order, each one thread a cell of either cascade, writing their result into the
 * texture the surfaces sample (`VOLUME_FORMAT`: the ambient light's four channels in one slab, the directional light's three in the next, `lvSlab`).
 *
 * `temporalMain`, where the temporal filter is on: the injected light is blended with the cell of the volume of the image
 * before that lies at the same point (the previous cascade's box, the cell the point falls in) by the
 * history's weight, none where the history has no such cell (the point is outside the previous cascade, the camera cut it) and,
 * in the outer cascade, fading with the border (`lvBorder`) so that the border cells, which light everything past the volume,
 * take no history. The history was written multiplied by the pre-exposure of its own image: brought to this one by the
 * ratio the frame holds. What it writes — before the blur — is the history of the image after.
 *
 * `spatialMain`, the blur where it is on, the default: each cell is the mean of eight trilinear reads of the light it
 * takes — the temporal filter's where that ran, the injected light else — a half cell either side of its centre along
 * each axis, which is its 3 × 3 × 3 neighbours weighed 1, 2, 1 along each axis (a quarter, a half, a quarter), the cascade's
 * edge held (a read past it takes the edge cell). The injection is one cell a light's cell, so the blur hides the cells'
 * squares. With the blur off it only packs the light it takes.
 *
 * Where the cells are marked (`lv.marks.x`, `translucentLightVolumeMarkVoxels`) both filters write nothing but zero in a cell the dilated marks leave
 * empty, and the temporal filter takes no history from a cell the image before's marks left empty (`lv.marks.y`: it was never lit).
 */
const FILTER_WGSL = wgslBlock(
  'FILTER_WGSL',
  [TRANSLUCENT_LIGHT_VOLUME_FRAME_WGSL, TRANSLUCENT_LIGHT_VOLUME_TEXEL_WGSL],
  `
/** The cell \`c\` of cascade \`cascade\` held to the cascade, in the slab of \`kind\` of the stacked texture. */
fn lvTexelAt(cascade:u32,kind:u32,c:vec3i)->vec3i{
 let dim=i32(lv.mode.x);
 let k=clamp(c,vec3i(0),vec3i(dim-1));
 return vec3i(k.xy,k.z+i32(lvSlab(cascade,kind))*dim);
}
/** The light of cell \`c\` of cascade \`cascade\` in the volume \`t\`. */
fn lvLoad(t:texture_3d<f32>,cascade:u32,c:vec3i)->LvTexel{
 return LvTexel(textureLoad(t,lvTexelAt(cascade,0u,c),0),textureLoad(t,lvTexelAt(cascade,1u,c),0).xyz);
}
/** The light \`t\` written to cell \`cell\` of cascade \`cascade\`. */
fn lvStore(cascade:u32,cell:vec3u,t:LvTexel){
 let dim=lv.mode.x;
 textureStore(lvWritten,vec3u(cell.xy,cell.z+lvSlab(cascade,0u)*dim),t.ambient);
 textureStore(lvWritten,vec3u(cell.xy,cell.z+lvSlab(cascade,1u)*dim),vec4f(t.directional,0.0));
}
/** The injected light of cell \`c\` of cascade \`cascade\`. */
fn lvInjected(cascade:u32,c:vec3i)->LvTexel{return lvLoad(lvInjectedIn,cascade,c);}
/** The light the blur takes at cell \`c\` of cascade \`cascade\`: the temporal filter's volume where that ran (\`mode.w\`), the injected light else. */
fn lvBlurred(cascade:u32,c:vec3i)->LvTexel{
 if(lv.mode.w!=0u){return lvLoad(lvVolume,cascade,c);}
 return lvInjected(cascade,c);
}
/** Whether cell \`c\` of cascade \`cascade\`, inside it, is marked in \`marks\`: the stacked marks hold the cascades one after the other along the depth. */
fn lvMarkedIn(marks:texture_3d<u32>,cascade:u32,c:vec3i)->bool{
 return textureLoad(marks,vec3i(c.xy,c.z+i32(cascade*lv.mode.x)),0).x!=0u;
}
/** A cell of no light, which the filters write where a cell is not marked. */
fn lvEmpty()->LvTexel{return LvTexel(vec4f(0.0),vec3f(0.0));}
/** The weight of the cell \`offset\` away along one axis in the blur: a quarter, a half, a quarter. */
fn lvBlurWeight(offset:i32)->f32{return select(0.25,0.5,offset==0);}
@compute @workgroup_size(${TRANSLUCENCY_WORKGROUP},${TRANSLUCENCY_WORKGROUP},${TRANSLUCENCY_WORKGROUP})
fn temporalMain(@builtin(global_invocation_id) id:vec3u){
 let dim=lv.mode.x;
 if(id.x>=dim||id.y>=dim||id.z>=dim*2u){return;}
 let cascade=id.z/dim;
 let cell=vec3i(i32(id.x),i32(id.y),i32(id.z%dim));
 if(lv.marks.x!=0u&&!lvMarkedIn(lvMarks,cascade,cell)){
  lvStore(cascade,vec3u(id.xy,id.z%dim),lvEmpty());
  return;
 }
 var value=lvInjected(cascade,cell);
 if(lv.mode.z!=0u){
  let P=lvCellPoint(cascade,vec3f(cell));
  // Floored: a point up to a cell before the previous volume is outside it (truncating toward zero would read its first cell there).
  let history=vec3i(floor((P-lv.prevCorner[cascade].xyz)/lv.prevScale[cascade].w));
  let dimension=i32(dim);
  var alpha=1.0;
  if(any(history<vec3i(0))||any(history>=vec3i(dimension))){alpha=0.0;}
  // A cell the image before left unmarked was not lit: no history.
  else if(lv.marks.y!=0u&&!lvMarkedIn(lvHistoryMarks,cascade,history)){alpha=0.0;}
  if(cascade==1u){alpha*=lvBorder(cascade,(vec3f(cell)+vec3f(0.5))/f32(dim));}
  if(alpha>0.0){
   var past=lvLoad(lvVolume,cascade,history);
   past.ambient=vec4f(past.ambient.rgb*lv.weights.y,past.ambient.a);
   past.directional*=lv.weights.y;
   let share=lv.weights.z*alpha;
   value.ambient=mix(value.ambient,past.ambient,share);
   value.directional=mix(value.directional,past.directional,share);
  }
 }
 lvStore(cascade,vec3u(id.xy,id.z%dim),value);
}
@compute @workgroup_size(${TRANSLUCENCY_WORKGROUP},${TRANSLUCENCY_WORKGROUP},${TRANSLUCENCY_WORKGROUP})
fn spatialMain(@builtin(global_invocation_id) id:vec3u){
 let dim=lv.mode.x;
 if(id.x>=dim||id.y>=dim||id.z>=dim*2u){return;}
 let cascade=id.z/dim;
 let cell=vec3i(i32(id.x),i32(id.y),i32(id.z%dim));
 if(lv.marks.x!=0u&&!lvMarkedIn(lvMarks,cascade,cell)){
  lvStore(cascade,vec3u(id.xy,id.z%dim),lvEmpty());
  return;
 }
 var value=lvEmpty();
 if(lv.mode.y!=0u){
  for(var z=-1;z<=1;z++){for(var y=-1;y<=1;y++){for(var x=-1;x<=1;x++){
   let w=lvBlurWeight(x)*lvBlurWeight(y)*lvBlurWeight(z);
   let t=lvBlurred(cascade,cell+vec3i(x,y,z));
   value.ambient+=t.ambient*w;
   value.directional+=t.directional*w;
  }}}
 }else{
  value=lvBlurred(cascade,cell);
 }
 lvStore(cascade,vec3u(id.xy,id.z%dim),value);
}`,
)

/** The filters' program: its two entry points, \`temporalMain\` and \`spatialMain\`. */
export const FILTER_PROGRAM = wgslProgram(
  `@group(0) @binding(${b.frame}) var<uniform> lv:TranslucencyFrame;
@group(0) @binding(${b.injected}) var lvInjectedIn:texture_3d<f32>;
@group(0) @binding(${b.volume}) var lvVolume:texture_3d<f32>;
@group(0) @binding(${b.written}) var lvWritten:texture_storage_3d<${VOLUME_FORMAT},write>;
@group(0) @binding(${b.marks}) var lvMarks:texture_3d<u32>;
@group(0) @binding(${b.historyMarks}) var lvHistoryMarks:texture_3d<u32>;
`,
  [FILTER_WGSL],
)
