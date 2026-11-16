import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { bitIsSet, bitWord } from '../../../../math/src/wgsl/integer.ts'
import {
  clampToExtent,
  jitteredPoint,
  sceneDepthLimit,
} from '../../../../math/src/wgsl/sampling.ts'
import { visPageIndex, visRowIn } from '../visWords.ts'
import { VIS_MASK_TAIL, visClipTest, visShader, visVertex } from '../shader/visWgsl.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'

/** @internal The selection mask's middle value (`r8unorm`): the selection the scene hides; none is
 *  0, and the selection the scene shows 1. */
export const SELECTION_HIDDEN = 0.5

/** Past this, a pixel of the selection's mask is one the scene shows. */
export const SELECTION_SHOWN_ABOVE = 0.75

/**
 * THE SELECTION'S MASK (`selectionMask.ts`), which the outline lines
 * (`../../modules/effects/outline/outlineWgsl.ts`), as Unreal's editor draws its selection again
 * (`PostProcessSelectionOutline.cpp`, `Nanite::DrawEditorSelection`): the rows of the chosen roots
 * the GPU cut submitted this image, listed apart (`selectionRowsWgsl.ts`: `selectionRows` holds the
 * command, then one entry an instance, `row · perRow + batch`, of `corners` corners), drawn again with
 * the camera's matrix, the image's jitter taken off, into a mask the size of the selection's
 * rectangle at the display's resolution: its edge is the same in every image, where the
 * identifiers' moves a texel with the jitter. A row is cut as the raster cuts it (`maskKeep`). A
 * covered pixel holds whether the scene shows its nearest selected surface there: the scene's texel
 * under it draws the selection (`selectionDraws`), or its depth, carried to the point, does not pass
 * it (`sceneDepthLimit`, with the image's jitter); the line is laid around the whole silhouette,
 * fainter where the scene hides it, as Unreal's.
 *
 * `selection.clip` takes the jittered clip position to the rectangle's: `xy·clip.xy + clip.zw·w`
 * (`selectionClip`); `origin` is the rectangle's corner in display pixels, `sceneScale` the scene's
 * texels per display pixel, `scene` its size and `jitter` the image's (`taaRenderJitter`).
 */
export const VIS_SELECTION_VERTEX = 'vis_selection_vs',
  VIS_SELECTION_FRAGMENT = 'vis_selection_fs'
const visSelectionWgsl = (clipping?: Clipping) =>
  wgslBlock(
    `VIS_SELECTION_WGSL(${clipping})`,
    [sceneDepthLimit, clampToExtent, jitteredPoint, visRowIn, visPageIndex, bitWord, bitIsSet],
    `struct Selection{clip:vec4f,jitter:vec2f,scene:vec2f,sceneScale:vec2f,origin:vec2f,perRow:u32,corners:u32,}
@group(1) @binding(0) var<uniform> selection:Selection;
@group(1) @binding(1) var<storage,read> selectionRows:array<u32>;
@group(1) @binding(2) var selectionScene:texture_depth_2d;
@group(1) @binding(3) var selectionIds:texture_2d<u32>;
@group(1) @binding(4) var<storage,read> selectionChosen:array<u32>;
// The row and first corner of an instance; past the list, none: its corners reach no row's.
fn selectionBatch(instance:u32)->vec2u{
 if(4u+instance>=arrayLength(&selectionRows)){return vec2u(0u,0xffff0000u);}
 let entry=selectionRows[4u+instance];
 return vec2u(entry/selection.perRow,(entry%selection.perRow)*selection.corners);
}
// Whether the scene's texel under the point \`at\` (its texels, unjittered) draws a chosen root: the
// selection itself, which never hides it.
fn selectionDraws(at:vec2f)->bool{
 let p=clampToExtent(vec2i(floor(jitteredPoint(at,selection.jitter))),vec2i(selection.scene));
 let id=textureLoad(selectionIds,p,0).r;
 if(!visRowIn(id,arrayLength(&pages))){return false;}
 let placement=pages[visPageIndex(id)].placement;
 let word=bitWord(placement);
 return word<arrayLength(&selectionChosen)&&bitIsSet(selectionChosen[word],placement);
}
${visVertex(
  VIS_SELECTION_VERTEX,
  `${VIS_MASK_TAIL} out.position=vec4f(out.position.xy*selection.clip.xy+selection.clip.zw*out.position.w,out.position.zw);
`,
  clipping,
  'selectionBatch(instanceIndex)',
)}
@fragment fn ${VIS_SELECTION_FRAGMENT}(in:VSOut)->@location(0) vec4f{
${visClipTest(clipping, 'discard;')} let page=pages[in.instance];
 let gx=dpdx(in.tc.xy);let gy=dpdy(in.tc.xy);
 if(!maskKeep(page,in.tc.xy,in.tc.z,gx,gy)){discard;}
 let z=in.position.z;
 let at=(in.position.xy+selection.origin)*selection.sceneScale;
 let shown=selectionDraws(at)||z>=sceneDepthLimit(selectionScene,vec2i(selection.scene),at,selection.jitter,z);
 return vec4f(select(${SELECTION_HIDDEN},1.0,shown),0.0,0.0,0.0);
}
`,
  )

/** The selection mask's module: the raster's, with its selection stages (`visSelectionWgsl`),
 *  assembled at its first use only, once for each way to cut at the plane, or none. */
const selectionShaders: Record<string, string> = {}
export const visSelectionShader = (clipping?: Clipping) =>
  (selectionShaders[`${clipping}`] ??= visShader({
    diagnostic: visSelectionWgsl(clipping),
    clipping,
  }))
