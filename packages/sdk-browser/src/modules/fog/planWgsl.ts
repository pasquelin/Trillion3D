import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { ndcToUv } from '../../../../math/src/wgsl/projection.ts'
import { LAST_PLACE_WGSL } from '../../lighting/bounce/screen/vectorsWgsl.ts'
import { FOG_VOLUME_FLAG } from '../../lighting/fog/frame.ts'
import { FOG_SURFACE_WGSL } from '../../lighting/fog/gridWgsl.ts'

/** Whether a cell is hidden (`fogCellHidden`), one reading for the plan and for the pass that traces the lights' shadows (`tracedWgsl.ts`), which leaves such cells out: the program declares the frame and the furthest depth (`fogFurthest`). */
export const FOG_HIDDEN_WGSL = wgslBlock(
  'FOG_HIDDEN_WGSL',
  [FOG_SURFACE_WGSL],
  `
/** The back of the cell, half a cell toward the eye: where the cell is wholly behind a surface if the furthest depth is nearer. */
fn fogCellBack(cell:vec3u)->vec4f{return vec4f(fogCellPoint(cell,vec3f(0.5,0.5,-0.5)).xyz,1.0);}
/** Whether the cell lies wholly behind the surfaces of its pixels, where the setting holds such cells hidden. */
fn fogCellHidden(cell:vec3u)->bool{
 if((u32(frame.medium.w)&${FOG_VOLUME_FLAG.skipHidden}u)==0u){return false;}
 let clip=frame.depthViewProj*fogCellBack(cell);
 let furthest=textureLoad(fogFurthest,vec2i(min(cell.xy,vec2u(frame.grid.xy)-vec2u(1u))),0).r;
 return furthest>clip.z/clip.w;
}`,
)

/**
 * WHAT A CELL DOES THIS IMAGE, one reading for every pass that works on its samples (`fogCellPlan`): the
 * scatter that lights them and the static term's pass that adds the baked light to them (`staticWgsl.ts`)
 * take the same samples because they read the same plan. The program declares the frame (`frame`), the
 * furthest depth of this image and of the one before (`fogFurthest`, `fogPreviousFurthest`) and the scene's
 * depth (`fogDepth`).
 *
 * A cell wholly behind the surfaces of its pixels — the furthest depth over its pixels and half a cell
 * around them (`fogFurthest`) is nearer than the cell, half a cell toward the eye — is hidden: it holds
 * nothing, light or extinction. The history of a cell is the previous volume at where the cell's centre
 * was in the previous image: its point through the previous view-projection, the slice of its depth. It is
 * dropped where that falls outside the volume, or where the surfaces of the previous image hid it
 * (`fogRepairHistory`: the four cells around the read are tested against the previous image's furthest
 * depth; one that failed moves the read toward the side that passed, none that passed drops the history).
 * A cell whose history is dropped takes `frame.blend.y` samples, one for each of the offsets of the images
 * before, and averages them, so that a cell the camera just uncovered is as smooth as one the blend has
 * kept; any other takes one, at the offset the image's jitter names (`fogSampleOffset`).
 */
export const FOG_PLAN_WGSL = wgslBlock(
  'FOG_PLAN_WGSL',
  [FOG_HIDDEN_WGSL, ndcToUv, LAST_PLACE_WGSL],
  `
/** Where the cell at \`P\` was in the previous volume, in its texture coordinates: its place in the
 *  previous view, over the cells that image covered of the textures, held to where they end. Its depth there is
 *  the clip weight, or for an orthographic view — whose weight is 1 — the depth the clip depth gives. A cell
 *  behind the last eye (\`lastPlace\`) stood nowhere in that view — its division mirrors it, its depth has no
 *  slice —: it lies off the volume, below its first corner. */
fn fogHistoryUV(P:vec3f)->vec3f{
 let clip=frame.prevViewProj*vec4f(P,1.0);
 let last=lastPlace(clip,vec2f(0.0));
 let depth=select(clip.w,(clip.z/clip.w-frame.depthMap.y)/frame.depthMap.x,fogOrtho());
 let uvw=vec3f(ndcToUv(last.at),fogSliceAtDepth(depth)*frame.sliceMap.w);
 return select(vec3f(-1.0),min(uvw*vec3f(frame.history.xy,1.0),vec3f(frame.history.zw,1.0)),last.ahead);
}
/** The four texels of the previous furthest depth around \`uv\`, in the order a gather returns
 *  them: bottom-left, bottom-right, top-right, top-left. */
fn fogPreviousAround(uv:vec2f)->vec4f{
 let last=vec2i(frame.texture.xy)-vec2i(1);
 let at=vec2i(floor(uv*frame.texture.xy-0.5));
 let w=textureLoad(fogPreviousFurthest,clamp(at,vec2i(0),last),0).r;
 let z=textureLoad(fogPreviousFurthest,clamp(at+vec2i(1,0),vec2i(0),last),0).r;
 let x=textureLoad(fogPreviousFurthest,clamp(at+vec2i(0,1),vec2i(0),last),0).r;
 let y=textureLoad(fogPreviousFurthest,clamp(at+vec2i(1,1),vec2i(0),last),0).r;
 return vec4f(x,y,z,w);
}
struct FogHistory{uv:vec2f,valid:bool,}
/** The read \`uv\` of the previous volume moved off the cells the previous image's surfaces hid: the
 *  cell's depth \`z\` before (device) against the furthest depth around the four cells it falls
 *  between. */
fn fogRepairHistory(uv:vec2f,z:f32)->FogHistory{
 let size=frame.texture.xy;
 let full=uv*size;
 let at=max(floor(full-0.5),vec2f(0.0));
 let inside=full-at;
 let seen=fogPreviousAround(min((at+1.0)/size/frame.previous.xy,frame.previous.zw))<vec4f(z);
 if(all(seen)){return FogHistory(uv,true);}
 if(all(seen.wz)){return FogHistory((at+vec2f(inside.x,0.5))/size,true);}
 if(all(seen.xy)){return FogHistory((at+vec2f(inside.x,1.5))/size,true);}
 if(all(seen.wx)){return FogHistory((at+vec2f(0.5,inside.y))/size,true);}
 if(all(seen.zy)){return FogHistory((at+vec2f(1.5,inside.y))/size,true);}
 if(seen.x){return FogHistory((at+vec2f(0.5,1.5))/size,true);}
 if(seen.y){return FogHistory((at+vec2f(1.5,1.5))/size,true);}
 if(seen.w){return FogHistory((at+vec2f(0.5,0.5))/size,true);}
 if(seen.z){return FogHistory((at+vec2f(1.5,0.5))/size,true);}
 return FogHistory(uv,false);
}
/** What a cell does this image (\`fogCellPlan\`): whether the surfaces of its pixels hide it, the weight of
 *  its history, how many samples it takes, and where its history lies in the previous volume. */
struct FogPlan{hidden:bool,alpha:f32,samples:u32,history:vec3f,}
/** The cell's plan: hidden where it lies wholly behind the surfaces of its pixels; else its history
 *  dropped where it falls outside the previous volume or was hidden, and the samples one for each
 *  offset of the images before where the history is missing. */
fn fogCellPlan(cell:vec3u)->FogPlan{
 let flags=u32(frame.medium.w);
 let reproject=(flags&${FOG_VOLUME_FLAG.usesHistory}u)!=0u;
 let skipHidden=(flags&${FOG_VOLUME_FLAG.skipHidden}u)!=0u;
 if(fogCellHidden(cell)){return FogPlan(true,0.0,0u,vec3f(0.0));}
 var historyUV=fogHistoryUV(fogCellPoint(cell,vec3f(0.5)).xyz);
 var valid=true;
 if(skipHidden&&reproject){
  let before=frame.prevViewProj*fogCellBack(cell);
  let moved=fogRepairHistory(historyUV.xy,before.z/before.w);
  historyUV=vec3f(moved.uv,historyUV.z);
  valid=moved.valid;
 }
 var alpha=frame.blend.x;
 var samples=1u;
 if(reproject){
  if(any(historyUV<vec3f(0.0))||any(historyUV>=vec3f(frame.history.zw,1.0))||!valid){alpha=0.0;}
  if(alpha<0.001&&frame.blend.y>1.0){samples=u32(frame.blend.y);}
 }
 return FogPlan(false,alpha,samples,historyUV);
}
`,
)
