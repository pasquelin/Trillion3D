import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { wgslFn } from '../../../../../math/src/wgsl/decl.ts'
import { worldMatrix3 } from '../../../../../math/src/wgsl/matrix.ts'
import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../../gpu/dispatch/grid.ts'
import { SMALL_BINDINGS } from '../../../gpu/bind/bindLayout.ts'
import { PAGE_INFO_STRUCT_WGSL, VIS_UNIFORMS_WGSL } from '../../../visibility/shader/pageWgsl.ts'
import { PAGE_GEOMETRY_WGSL } from '../../../visibility/shader/pageGeometryWgsl.ts'
import { visTriangle } from '../../../visibility/visWords.ts'
import {
  MODE_DEPTH,
  MODE_ID,
  rasterEntry,
  SHARED_BOX,
} from '../../../visibility/raster/contract.ts'
import { RASTER_TRI_WGSL } from '../../../visibility/raster/triWgsl.ts'
import {
  VIS_KEY_WGSL,
  pixelOffset,
  visWorkDeclaration,
  visWriteWgsl,
} from '../../../visibility/raster/pixelWgsl.ts'
import {
  clusterRasterKernels,
  type ClusterRasterTarget,
} from '../../../visibility/raster/clusterWgsl.ts'
import { VISIBLE_LAYOUT_WGSL } from '../../../geometry/dag/visible/layout.ts'
import { VIRTUAL_PAGE_SIZE } from '../../../../../sdk-core/src/lighting/surfaceAtlas/imprintResolution.ts'
import { CAPTURE_FORMATS } from '../layout.ts'
import {
  IMPRINT_TABLE_HEAD,
  IMPRINT_VIEW,
  IMPRINT_ROW_UNITS_SHIFT,
  IMPRINT_ROW_WGSL,
  IMPRINT_VIEW_READ_WGSL,
  IMPRINT_VIEW_WORDS,
} from './imprintViewTable.ts'

/**
 * THE RASTER OF THE IMPRINTS' VIEWS: the engine's software raster of clusters
 * (`../../../visibility/raster/clusterWgsl.ts`), a group a decoded cluster — one record for each view
 * that draws a cluster (`imprintDescentWgsl.ts`), its view the rank its row names in `depthBias`
 * (`imprintRows`) —, writing the visibility buffer by the camera's own rule (`visWriteWgsl`: the depth
 * phase, `MODE_DEPTH`, then the identifier phase, `MODE_ID`, which writes the greatest identifier
 * among the nearest). What differs from the camera's is the target (`ClusterRasterTarget`):
 *  - the row is the thread group's own rank, the rows the table's head holds (`lists`);
 *  - a corner is placed by the view of its row on the picture of its page (`rasterViewport` is the
 *    picture's size, the box a triangle keeps the whole of it: `rasterSpan`), and a pixel joins the
 *    atlas's buffer at the picture's place (`rect`);
 *  - a triangle whose box passes `SHARED_BOX` pixels is rastered by its whole group, a pixel a lane (a wall's face may cover a page);
 *  - a face is culled by the material's own side, as the camera's raster does (the page's flags): a one-sided surface shows
 *    its front only, a two-sided one both; the view mirrors the world (`imprintWinding`);
 *  - the view's box is the imprint's volume: a pixel of a depth outside [0, 1] is not drawn, the depth
 *    being the engine's reversed depth, 1 at the imprint's outer face and 0 at its inner one.
 * The bindings are the camera raster's without the image's final depth (`rasterLayoutEntries`), its
 * `lists` the table of views, its uniform's viewport the atlas.
 */
const imprintTarget = (): ClusterRasterTarget => ({
  item: 'groupRow=select(NONE,at,at<lists[0]);',
  itemOwn: `imprintRowView=imprintViewOf(imprintRowRank(pages[row].depthBias));
 imprintFrame=vec2f(imprintRowView.rect.zw);`,
  frame: 'let vp=imprintRowView.viewProj*page.world;\n let det=imprintWinding(page);',
  clip: (v) => `vp*vec4f(pagePosition(page,h,${v}),1.0)`,
  setupPage: 'page',
  triangle: '',
  masked: 'false',
  entries: `@compute @workgroup_size(WORKGROUP_THREADS) fn ${rasterEntry(MODE_DEPTH)}(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_index) lane:u32,@builtin(num_workgroups) n:vec3u){clusterGroup(g,lane,n,${MODE_DEPTH}u);}
@compute @workgroup_size(WORKGROUP_THREADS) fn ${rasterEntry(MODE_ID)}(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_index) lane:u32,@builtin(num_workgroups) n:vec3u){clusterGroup(g,lane,n,${MODE_ID}u);}`,
  // A face of a wall may cover a whole page, 16 384 pixels, which one lane would walk alone while every other group waits on it.
  sharedBox: SHARED_BOX,
})

/** The winding the setup turns faces by: the determinant of the page's world, reversed because a imprint's view mirrors the world (`imprintPageView`). */
const IMPRINT_WINDING = wgslFn(
  'imprintWinding',
  [worldMatrix3],
  'fn imprintWinding(page:PageInfo)->f32{return -determinant(worldMatrix3(page.world));}',
)

const IMPRINT_FRAME = wgslFn('rasterViewport', [], 'fn rasterViewport()->vec2f{return imprintFrame;}')
/** The widest box a triangle keeps in a imprint's picture: the whole of a page, 128 pixels, less the first. */
const IMPRINT_BOX = wgslFn('rasterSpan', [], `fn rasterSpan()->i32{return ${VIRTUAL_PAGE_SIZE};}`)

/** The view of a row, from the table of views (`lists`, behind its head). */
const viewText = `struct ImprintRasterView{viewProj:mat4x4f,rect:vec4u,}
var<private> imprintRowView:ImprintRasterView;
var<private> imprintFrame:vec2f;
${wgslConsts({ IMPRINT_TABLE_HEAD, IMPRINT_VIEW_WORDS })}
fn imprintWord(v:u32,k:u32)->u32{return lists[IMPRINT_TABLE_HEAD+v*IMPRINT_VIEW_WORDS+k];}
fn imprintViewOf(v:u32)->ImprintRasterView{return ImprintRasterView(imprintMatrix(v),imprintRect(v));}
`

/** The pixel stage: the fragment of a triangle of the imprint's picture, joining the atlas's buffer. */
const pixelText = `
fn writePixel(t:Tri,pixel:vec2i,c:vec3f,mode:u32){
 if(pixel.x>t.maxPixel.x||pixel.y>t.maxPixel.y){return;}
 let plane=t.depth.x+t.depth.y*c.y+t.depth.z*c.z;
 // The view's volume is the imprint's: nothing before its outer face nor behind its inner one.
 if(!(plane>0.0&&plane<=1.0)){return;}
 let page=pages[t.row];
 // The row's coplanar layer lifts its key as the camera's raster does (\`visKey\`): coplanar surfaces show one winner.
 let key=visKey(plane,imprintRowUnits(page.depthBias));
 let offset=pixelOffset(vec2u(pixel)+imprintRowView.rect.xy);
 let ids=mode==${MODE_ID}u;
 if(!visPasses(offset,key,ids)){return;}
 visWrite(offset,key,page.packedBase|visTriangle(t.triangle),ids);
}
`

/**
 * The raster's program; `subgroups` the device's subgroup operations. The capture draws every
 * surface through the fixed-function path — the programmable raster is off, as the reference's capture
 * turns it off —: no alpha mask cuts a row (`imprintTarget`: no row is masked) and no world position offset
 * moves a vertex (`pageWpoLocal` stays its default of zero), whatever graphs the session holds.
 */
export const imprintRasterSource = (subgroups = false) =>
  wgslProgram(
    `@group(0) @binding(${SMALL_BINDINGS.indices}) var<storage,read> indices:array<u32>;
@group(0) @binding(${SMALL_BINDINGS.positions}) var<storage,read> positions:array<f32>;
@group(0) @binding(${SMALL_BINDINGS.pages}) var<storage,read> pages:array<PageInfo>;
@group(0) @binding(${SMALL_BINDINGS.uniform}) var<uniform> uni:Uniforms;
@group(0) @binding(${SMALL_BINDINGS.uvs}) var<storage,read> uvs:array<f32>;
${visWorkDeclaration(false, SMALL_BINDINGS.work)}
// The table of views (\`imprintViewTable.ts\`): the rows the image holds, then the views.
@group(0) @binding(${SMALL_BINDINGS.lists}) var<storage,read> lists:array<u32>;
${viewText}${pixelText}${clusterRasterKernels(subgroups, imprintTarget())}`,
    [
      PAGE_INFO_STRUCT_WGSL,
      VIS_UNIFORMS_WGSL,
      PAGE_GEOMETRY_WGSL,
      RASTER_TRI_WGSL,
      IMPRINT_WINDING,
      IMPRINT_FRAME,
      IMPRINT_BOX,
      IMPRINT_VIEW_READ_WGSL,
      IMPRINT_ROW_WGSL,
      VIS_KEY_WGSL,
      visWriteWgsl(false),
      pixelOffset,
      visTriangle,
      FLAT_INDEX_WGSL,
      WORKGROUP_THREADS_WGSL,
    ],
  )

/** The entry points of the rows' kernel and of the export. */
export const IMPRINT_ROWS_ENTRY = 'imprintRows'
export const IMPRINT_EXPORT_ENTRY = 'imprintExport'
export const IMPRINT_EXPORT_VIEWS_ENTRY = 'imprintExportViews'
export const IMPRINT_CLEAR_IDS_ENTRY = 'imprintClearIds'
export const IMPRINT_CLEAR_SURFACES_ENTRY = 'imprintClearSurfaces'

/**
 * THE ROWS' VIEWS: once the decode made a row of every cluster the cull listed, each row takes the
 * view that draws it — the tag its record held — in the low bits of its `depthBias`, the depth units
 * of its coplanar layer the decode wrote there moved above them (`IMPRINT_ROW_UNITS_SHIFT`): the raster
 * reads both (`imprintRowRank`, `imprintRowUnits`). Group 0: the list of visible clusters, the decoded rows
 * (written). A thread a record.
 */
export const imprintRowsSource = () =>
  wgslProgram(
    `@group(0) @binding(0) var<storage,read> visible:array<u32>;
@group(0) @binding(1) var<storage,read_write> pages:array<PageInfo>;
${wgslConsts({ IMPRINT_ROW_UNITS_SHIFT })}
@compute @workgroup_size(WORKGROUP_THREADS) fn ${IMPRINT_ROWS_ENTRY}(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let v=flatIndex(id,n,WORKGROUP_THREADS);
 if(v>=visible[VIS_SW]){return;}
 pages[v].depthBias=visible[VISIBLE_HEADER_WORDS+VISIBLE_RECORD_WORDS*v+2u]|(pages[v].depthBias<<IMPRINT_ROW_UNITS_SHIFT);
}`,
    [PAGE_INFO_STRUCT_WGSL, VISIBLE_LAYOUT_WGSL, FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL],
  )

/**
 * THE EXPORT: the visibility buffer's two planes — the depth keys, then the identifiers — turned into the
 * capture atlas's textures over the rectangle of each view: the identifier of the nearest triangle
 * (`ids`, 0 where none) and its depth. A second entry writes each view's record into the identifier
 * texture's rows past the atlas (`pixelTriangleWgsl.ts`, `imprintViewAt`). Group 0: the buffer, the table of
 * views, the two textures written, the atlas's side. Dispatch: 16 × 16 workgroups of 8 × 8 a view, the
 * views along z; the second entry one workgroup a view.
 */
export const imprintExportSource = () =>
  wgslProgram(
    `@group(0) @binding(0) var<storage,read> work:array<u32>;
@group(0) @binding(1) var<storage,read> lists:array<u32>;
@group(0) @binding(2) var capIds:texture_storage_2d<${CAPTURE_FORMATS.ids},write>;
@group(0) @binding(3) var capDepth:texture_storage_2d<${CAPTURE_FORMATS.depth},write>;
@group(0) @binding(4) var<uniform> atlas:vec4u;
${wgslConsts({ IMPRINT_TABLE_HEAD, IMPRINT_VIEW_WORDS, RECT_AT: IMPRINT_VIEW.at.rect })}
@compute @workgroup_size(8,8) fn ${IMPRINT_EXPORT_ENTRY}(@builtin(workgroup_id) wid:vec3u,@builtin(local_invocation_id) lid:vec3u){
 let base=IMPRINT_TABLE_HEAD+wid.z*IMPRINT_VIEW_WORDS+RECT_AT;
 let rect=vec4u(lists[base],lists[base+1u],lists[base+2u],lists[base+3u]);
 let p=wid.xy*8u+lid.xy;
 if(p.x>=rect.z||p.y>=rect.w){return;}
 let at=rect.xy+p;
 let offset=at.y*atlas.x+at.x;
 let key=work[offset];
 let id=work[atlas.x*atlas.x+offset];
 textureStore(capIds,at,vec4u(id,0u,0u,0u));
 textureStore(capDepth,at,vec4f(bitcast<f32>(key),0.0,0.0,0.0));
}
@compute @workgroup_size(8,8) fn ${IMPRINT_CLEAR_IDS_ENTRY}(@builtin(workgroup_id) wid:vec3u,@builtin(local_invocation_id) lid:vec3u){
 let base=IMPRINT_TABLE_HEAD+wid.z*IMPRINT_VIEW_WORDS+RECT_AT;
 let rect=vec4u(lists[base],lists[base+1u],lists[base+2u],lists[base+3u]);
 let p=wid.xy*8u+lid.xy;
 if(p.x>=rect.z||p.y>=rect.w){return;}
 textureStore(capIds,rect.xy+p,vec4u(0u));
 textureStore(capDepth,rect.xy+p,vec4f(0.0));
}
@compute @workgroup_size(32) fn ${IMPRINT_EXPORT_VIEWS_ENTRY}(@builtin(workgroup_id) wid:vec3u,@builtin(local_invocation_id) lid:vec3u){
 if(lid.x>=IMPRINT_VIEW_WORDS){return;}
 textureStore(capIds,vec2u(lid.x,atlas.x+wid.x),vec4u(lists[IMPRINT_TABLE_HEAD+wid.x*IMPRINT_VIEW_WORDS+lid.x],0u,0u,0u));
}`,
    [],
  )

/**
 * THE CLEAR OF THE CAPTURE, before the raster draws: over the rectangle of each view the identifiers and the depth
 * hold no triangle (`imprintClearIds`, bound as the export is), and the albedo, the normal and the emission hold what an
 * emptied capture holds (`imprintClearSurfaces`): no albedo, the normal facing the imprint, no emission. The raster, the export and the
 * resolve then write the texels a surface reached alone. Group 0 of the surfaces' entry: the table of views, the
 * albedo, the normal and the emission written; the same dispatch as the export's, the views along z.
 */
export const imprintClearSurfacesSource = () =>
  wgslProgram(
    `@group(0) @binding(1) var<storage,read> lists:array<u32>;
@group(0) @binding(2) var capAlbedo:texture_storage_2d<${CAPTURE_FORMATS.albedo},write>;
@group(0) @binding(3) var capNormal:texture_storage_2d<${CAPTURE_FORMATS.normal},write>;
@group(0) @binding(4) var capEmissive:texture_storage_2d<${CAPTURE_FORMATS.emissive},write>;
${wgslConsts({ IMPRINT_TABLE_HEAD, IMPRINT_VIEW_WORDS, RECT_AT: IMPRINT_VIEW.at.rect })}
@compute @workgroup_size(8,8) fn ${IMPRINT_CLEAR_SURFACES_ENTRY}(@builtin(workgroup_id) wid:vec3u,@builtin(local_invocation_id) lid:vec3u){
 let base=IMPRINT_TABLE_HEAD+wid.z*IMPRINT_VIEW_WORDS+RECT_AT;
 let rect=vec4u(lists[base],lists[base+1u],lists[base+2u],lists[base+3u]);
 let p=wid.xy*8u+lid.xy;
 if(p.x>=rect.z||p.y>=rect.w){return;}
 let at=rect.xy+p;
 textureStore(capAlbedo,at,vec4f(0.0));
 textureStore(capNormal,at,vec4f(0.5,0.5,0.0,0.0));
 textureStore(capEmissive,at,vec4u(0u));
}`,
    [],
  )
