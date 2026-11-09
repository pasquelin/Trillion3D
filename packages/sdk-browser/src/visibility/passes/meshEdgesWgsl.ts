import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { cornerBarycentric, wireframeEdge } from '../../../../math/src/wgsl/barycentric.ts'
import { linearToSrgb } from '../../../../math/src/wgsl/color.ts'
import { sceneDepthLimit } from '../../../../math/src/wgsl/sampling.ts'
import { visClipTest, visShader, visVertex } from '../shader/visWgsl.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'

/** Floats of the edges' uniform, the `MeshEdgesView` struct: the clip transform, the scene depth's
 *  jitter and size, the scene's texels per display pixel, the colour and its opacity, the switch
 *  to each surface's own colour (`writeMeshEdgesView`). */
export const MESH_EDGES_UNIFORM_FLOATS = 16

/**
 * THE MESH EDGES (`meshEdges.ts`): every triangle the GPU cut submitted this image, both rasters'
 * rows, drawn again with the raster's vertex stage — the image's jitter taken off its clip
 * position (`view.clip`, `selectionClip`), at the display's resolution, after the temporal pass —,
 * each fragment the coverage of the triangle's edges at its barycentrics (`wireframeEdge`, an edge
 * about one pixel wide whatever the triangle's size), laid only where the scene's depth, carried to
 * the point (`sceneDepthLimit`, the guides' and the selection's rule), shows it: the edges of what a
 * nearer surface hides are left out, as the reference's wireframe of its cluster meshes reads its
 * visibility buffer. A line row is its own edge, laid whole. The colour is the uniform's, or, where
 * `surface` is set, the row's material base colour as the display shows it; the opacity, the
 * uniform's alpha, scales the coverage the pass blends with.
 */
export const VIS_EDGES_VERTEX = 'vis_edges_vs',
  VIS_EDGES_FRAGMENT = 'vis_edges_fs'
const visEdgesWgsl = (clipping?: Clipping) =>
  wgslBlock(
    `VIS_EDGES_WGSL(${clipping})`,
    [wireframeEdge, cornerBarycentric, sceneDepthLimit, linearToSrgb],
    `struct MeshEdgesView{clip:vec4f,jitter:vec2f,scene:vec2f,sceneScale:vec2f,surface:u32,pad:u32,colour:vec4f,}
@group(1) @binding(0) var<uniform> edges:MeshEdgesView;
@group(1) @binding(1) var edgesScene:texture_depth_2d;
${visVertex(
  VIS_EDGES_VERTEX,
  ` out.tc=cornerBarycentric(corner%3u);
 out.position=vec4f(out.position.xy*edges.clip.xy+edges.clip.zw*out.position.w,out.position.zw);
`,
  clipping,
)}
@fragment fn ${VIS_EDGES_FRAGMENT}(in:VSOut)->@location(0) vec4f{
${visClipTest(clipping, 'discard;')} let deltas=max(fwidth(in.tc),vec3f(1e-6));
 let page=pages[in.instance];
 let coverage=select(wireframeEdge(in.tc,deltas),1.0,pageShape(page).lineWidth>0.0);
 let z=in.position.z;
 let at=in.position.xy*edges.sceneScale;
 if(coverage==0.0||z<sceneDepthLimit(edgesScene,vec2i(edges.scene),at,edges.jitter,z)){discard;}
 let colour=select(edges.colour.rgb,linearToSrgb(materialAt(page.material).baseColor.rgb),edges.surface!=0u);
 return vec4f(colour,coverage*edges.colour.a);
}
`,
  )

/** The mesh edges' module: the raster's, with its edge stages (`visEdgesWgsl`), assembled at its
 *  first use only, once for each way to cut at the plane, or none. */
const edgesShaders: Record<string, string> = {}
export const visEdgesShader = (clipping?: Clipping) =>
  (edgesShaders[`${clipping}`] ??= visShader({ diagnostic: visEdgesWgsl(clipping), clipping }))
