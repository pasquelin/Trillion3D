import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { IMPRINT_MOVED_WORD } from '../../../../../sdk-core/src/lighting/surfaceAtlas/imprintRecords.ts'
import { PRIORITY_HISTOGRAM_SIZE } from '../../../../../sdk-core/src/lighting/surfaceAtlas/lightingMath.ts'
import { FEEDBACK_AT } from '../feedbackLayout.ts'
import { lightingCommonWgsl } from './commonWgsl.ts'
import { PAGE_LIGHTING } from './layout.ts'

/**
 * WHERE THE UPDATE CONTEXT LISTS A PAGE (`contextWgsl.ts`): its view of the cache's eyes (`pageView`), its update speed
 * (`updateSpeed`), the bucket of its priority (`priorityBucket`) and the list of each update it is chosen in (`listedAt`), one rule
 * for the histogram, the cut and the listing. The rays' feedback buffer, which the speed reads, is the context program's binding
 * `CONTEXT_FEEDBACK_BINDING`.
 */

/** The binding of the rays' feedback buffer in the context program, read: the image each page was last read at its finest level. */
export const CONTEXT_FEEDBACK_BINDING = 4

const PRIORITY_STATE = wgslConsts({
  PAGE_LAST_UPDATE: PAGE_LIGHTING.lastUpdate,
  BUCKETS: PRIORITY_HISTOGRAM_SIZE,
  NEVER_LIT_FRAMES: 2048,
  FEEDBACK_HI_RES: FEEDBACK_AT.lastUsedHiRes,
  IMPRINT_MOVED: IMPRINT_MOVED_WORD,
})

/** A page's priority and lists, over the context program's tables (1) and context (2). */
export const PAGE_PRIORITY_WGSL = wgslBlock(
  'LIGHTING_PAGE_PRIORITY_WGSL',
  [
    lightingCommonWgsl({
      tables: 1,
      tablesAccess: 'read_write',
      context: { binding: 2, access: 'atomic' },
    }),
  ],
  `${PRIORITY_STATE}
@group(0) @binding(${CONTEXT_FEEDBACK_BINDING}) var<storage,read> feedback:array<u32>;
struct PageView{distance:f32,near:bool}
/** The distance of the eye \`eye\` from the box of the page's part of its imprint (its \`centre\` and \`reach\` in the imprint's space) and whether that
 *  box is within the prioritised distance of every plane of the frustum \`planes\` of that view. */
fn viewOfPage(imprint:ScImprint,centre:vec3f,reach:vec3f,eye:vec3f,planes:array<vec4f,5>)->PageView{
 let toEye=eye-imprint.origin;
 let eyeLocal=vec3f(dot(toEye,imprint.axisX),dot(toEye,imprint.axisY),dot(toEye,imprint.axisZ));
 var view:PageView;
 view.distance=length(max(abs(eyeLocal-centre)-reach,vec3f(0.0)));
 view.near=false;
 if(lgFlag(FLAG_PRIORITIZE_FRUSTUM)){
  let fromEye=imprint.axisX*centre.x+imprint.axisY*centre.y+imprint.axisZ*centre.z-toEye;
  let spread=abs(imprint.axisX)*reach.x+abs(imprint.axisY)*reach.y+abs(imprint.axisZ)*reach.z;
  var within=true;
  for(var k=0u;k<5u;k++){
   let plane=planes[k];
   within=within&&dot(plane.xyz,fromEye)+plane.w<=dot(spread,abs(plane.xyz))+lp.frustumDistance;
  }
  view.near=within;
 }
 return view;
}
/** The page's view of the cache's eyes: the nearest eye's distance, and whether the box is near the frustum of either view (the cache's
 *  views, two at most: the nearest to any of them, near any of their frustums). */
fn pageView(page:u32)->PageView{
 let imprint=scImprint(scPageW(page,0u));
 let uv0=vec2f(scPageF(page,4u),scPageF(page,5u));
 let uv1=vec2f(scPageF(page,6u),scPageF(page,7u));
 let e=imprint.extent;
 let centre=vec3f(e.x*(uv0.x+uv1.x-1.0),e.y*(1.0-uv0.y-uv1.y),0.0);
 let reach=vec3f(e.x*(uv1.x-uv0.x),e.y*(uv1.y-uv0.y),e.z);
 var view=viewOfPage(imprint,centre,reach,lp.camera.xyz,lp.frustum);
 if(lp.otherEye.w>0.5){
  let other=viewOfPage(imprint,centre,reach,lp.otherEye.xyz,lp.otherFrustum);
  view.distance=min(view.distance,other.distance);
  view.near=view.near||other.near;
 }
 return view;
}
/** The image the rays last read \`page\` at its finest level, 0 where they never did or the buffer holds no such part. */
fn pageLastUsedHiRes(page:u32)->u32{
 let at=feedback[FEEDBACK_HI_RES]+page;
 if(at>=arrayLength(&feedback)){return 0u;}
 return feedback[at];
}
fn updateSpeed(page:u32,view:PageView)->f32{
 if(lgFlag(FLAG_FEEDBACK)){
  let used=pageLastUsedHiRes(page);
  if(used+2u>=lp.frame&&used<=lp.frame){return 4.0;}
 }
 return select(1.0,2.0,view.near)/(1.0+max(view.distance*lp.firstClipmapRcp,0.0));
}
fn priorityBucket(last:u32,speed:f32)->u32{
 let waited=select(lp.frame-last,NEVER_LIT_FRAMES,last==0u);
 return u32(f32(BUCKETS-1u)-clamp(log2(max(4.0*f32(waited)*speed,1.0)),0.0,f32(BUCKETS-1u)));
}
/** The update clock the mesh imprints of \`imprint\` last moved at, 0 where they never did (\`IMPRINT_MOVED_WORD\` of its record). */
fn imprintMovedAt(imprint:u32)->u32{return scW(scW(SC_AT_IMPRINTS_AT)+imprint*SC_IMPRINT_WORDS+IMPRINT_MOVED);}
/** The last update of \`page\` in update \`c\` as its list and bucket take it: none, a page never lit, where the indirect update has no valid history. */
fn lastUpdateOf(page:u32,c:u32)->u32{return select(scPageW(page,PAGE_LAST_UPDATE+c),0u,c==1u&&!lgFlag(FLAG_HISTORY_VALID));}
/** Where \`page\`, last updated at \`last\`, is listed in update \`c\`: its list — the update's moved queue (\`c+2\`) where its imprint moved at the clock of that update or
 *  after (the move is told before the lighting that follows it, which runs a tick later: \`MeshImprintsInstance.movedAt\`), its still queue (\`c\`) otherwise — and the bucket
 *  of its priority. A world that never moved lists every page in the still queues. */
fn listedAt(page:u32,c:u32,last:u32,speed:f32)->vec2u{
 let moved=imprintMovedAt(scPageW(page,0u));
 return vec2u(c+select(0u,2u,moved!=0u&&moved>=last),priorityBucket(last,speed));
}`,
)
