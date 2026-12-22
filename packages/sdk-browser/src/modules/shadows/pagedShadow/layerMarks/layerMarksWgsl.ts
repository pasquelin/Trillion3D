import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import {
  LIT_FROM_CODES_WGSL,
  litFromCodeOf,
  MATERIAL_WALKS_LIGHTS,
} from '../../../../lighting/translucency/modeWgsl.ts'
import { translucentReadsOf } from '../../../../lighting/direct/shadowWgsl.ts'
import {
  modelFlag,
  TRANSLUCENT_SHADOW_FLAG_SHIFT,
} from '../../../../materials/surface/surfaceModelWord.ts'
import { clipDirective } from '../../../../gpu/core/clipDistances.ts'
import { NO_VERTEX_WORDS } from '../../../../blend/cloudVertexText.ts'
import { blendVertexWgsl, cutBlendByPixel } from '../../../../blend/vertexWgsl.ts'
import { withCopies } from '../../../../blend/copyLane.ts'
import { BLEND_MAPS_WGSL } from '../../../../blend/mapsWgsl.ts'
import { stageSurface } from '../../../../blend/stageOptions.ts'
import { blendLit } from '../../../../blend/shaderSurface.ts'
import { materialTableWgsl } from '../../../../materials/table/materialWgsl.ts'
import { BLEND_BINDINGS } from '../../../../gpu/bind/bindLayout.ts'
import { FACING_MATERIAL_MASK } from '../../../../blend/facing.ts'
import { WORDS } from '../../../../blend/vertexReadsWgsl.ts'
import { BLEND_PHYSICAL_RECORD_WGSL } from '../../../../blend/physicalWgsl.ts'
import {
  BLEND_FRAGMENT_KEPT_WGSL,
  itemFlagsText,
  ownLayerText,
} from '../../../../blend/frontStageWgsl.ts'
import { GRAPH_FLAG, waterOf } from '../../../../blend/graphWgsl.ts'
import type { LayerMarkSource } from '../../../../blend/stagePipelines.ts'
import { pagedShadowSurfaceMarksWgsl } from '../../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'

/** The group of the tables the marks write; the next one holds the lights they walk (`PAGED_SHADOW_MARKING_BINDING`) and, at binding 0, the
 *  depth of the opaque surfaces. */
export const LAYER_MARKS_GROUP = 1
export const LAYER_MARKS_DEPTH_BINDING = 0

/**
 * THE LAYERS' MARK STAGE (`fsLayerMarks`): every fragment of a blended surface or of the thin water the opaque surfaces do not hide marks the
 * pages of the shadow maps its lighting reads (`pagedShadowMarkSurface`), at the point each read uses: the receiver pushed along the shading
 * normal, after the normal map, for a kind of light the surface traces, the raw point for one it samples. Whether it traces is the read's own
 * rule (`translucentReadsOf`), which the project's switches and the surface's marks decide, and the word of the image for the water's sun the
 * projection lays (`waterSunProjected`).
 *
 * One fragment is drawn a pixel the marking's stride keeps: the pass is drawn over a cell a stride, whose centre falls on that pixel's own
 * (`layerMarksViewport`), so the pixels the stride leaves out run nothing. A derivative, taken between two cells, is brought back to a
 * pixel's (`layerMarkPerPixel`): the maps are read at the level the surface is shown at.
 *
 * The cheapest tests come first: whether the surface is lit, the opaque depth — tested here, since a fragment that writes a table runs whatever
 * the fixed test says —, whether the surface walks the lights. The base map is sampled for a cutout alone, and the material is read for a
 * surface that traces alone: one that samples needs no normal. A fragment of no opacity is kept: its blend mode is not known here. A page
 * already asked is not written again (`pagedShadowRequestPage`).
 */
const layerMarksStageWgsl = ({ graphs, translucentShadow }: LayerMarkSource) => {
  const reads = translucentReadsOf(translucentShadow, 'marks')
  const water = waterOf(graphs)
  return wgslBlock(
    `layerMarksStageWgsl(${reads.sun}, ${reads.local}, ${reads.reachesLocal}${graphs.length ? ', graphs' : ''})`,
    [
      stageSurface(true, graphs),
      materialTableWgsl(BLEND_BINDINGS.material),
      BLEND_FRAGMENT_KEPT_WGSL,
      BLEND_PHYSICAL_RECORD_WGSL,
      LIT_FROM_CODES_WGSL,
      litFromCodeOf,
      modelFlag,
      blendLit,
    ],
    `@group(${LAYER_MARKS_GROUP + 1}) @binding(${LAYER_MARKS_DEPTH_BINDING}) var layerSceneDepth:texture_depth_2d;
var<private> layerMarkPerPixel:vec2f;
@fragment fn fsLayerMarks(in:VSOut,@builtin(front_facing) front:bool){
 // Every derivative wants uniform control flow: taken before the first test returns.
 layerMarkPerPixel=1.0/vec2f(pagedShadowMarking.markStride);
 let g=blendGrads(in);
 let flags=${itemFlagsText(graphs)};
 if(!blendLit(flags)){return;}
 let cell=vec2u(in.position.xy);
 let pixel=pagedShadowMarking.viewRectMin+cell*pagedShadowMarking.markStride;
 if(in.position.z<textureLoad(layerSceneDepth,vec2i(pixel),0)){return;}
 let thin=materialAt(in.${WORDS.material}&${FACING_MATERIAL_MASK}u).transmission>0.0;
 let own=${ownLayerText(graphs)};
 if(!(own||${MATERIAL_WALKS_LIGHTS})){return;}
 // The base map is sampled only where the cutout asks its alpha: a thin layer is kept whole, a cutout of 0 passes any alpha.
 var base=vec4f(1.0);
 if(!thin&&in.alphaAo.x>0.0){base=blendBase(in,g);}
 if(!blendFragmentKept(in,base,thin,front)){return;}
 let marks=(in.ids.y>>${TRANSLUCENT_SHADOW_FLAG_SHIFT}u)&7u;
 let water=${water ? `(g.graph.flags&${GRAPH_FLAG.water}u)!=0u` : 'false'};
 let reads=PagedShadowSurfaceReads(${reads.sun}||(water&&pagedShadowMarking.waterSunProjected!=0u),${reads.reachesLocal},${reads.local});
 var axis=vec3f(0.0);
 if(reads.tracesSuns||(reads.readsLocals&&reads.tracesLocals)){
  // Its lobes are not begun: they move neither the normal nor the colour through the back.
  let s=blendSurface(in,front,g,base);
  // A thin surface, lit through its back, is read at its raw point; the water's stage reads no such colour: pushed whatever its record holds.
  if(water||all(s.subsurface==vec3f(0.0))){axis=normalize(s.N);}
 }
 pagedShadowMarkSurface(in.view,axis,vec4f(vec2f(pixel)+0.5,in.position.zw),reads,pagedShadowMarginSide(cell.x));
}`,
  )
}

/** `code` with each screen derivative brought back from a cell to a pixel, those the graphs take of their own coordinates with them. */
const perPixel = (code: string) => code.replace(/\bdpd([xy])\(/g, 'layerMarkPerPixel.$1*dpd$1(')

/** The module of the layers' mark stage over the tables of `layout`: the blend's vertex stage, its maps, the marks and the stage, for the
 *  graphs, the clipping and the shadow reads the blend programs of `source` were made with; `throttled`, over maps that each hold their own
 *  bias. */
export const layerMarksShader = (
  source: LayerMarkSource,
  layout: PagedShadowLayout,
  throttled: boolean,
) => {
  const { clipping, graphs, offsets } = source
  return perPixel(
    cutBlendByPixel(
      wgslModule(
        // The lobed layout: a normal map may read the second UV set (`blendUv`).
        blendVertexWgsl(
          true,
          clipping,
          withCopies(NO_VERTEX_WORDS, graphs),
          offsets,
          graphs.length > 0,
        ),
        BLEND_MAPS_WGSL,
        pagedShadowSurfaceMarksWgsl(layout, LAYER_MARKS_GROUP, throttled),
        layerMarksStageWgsl(source),
        ...clipDirective(clipping),
      ),
      clipping,
    ),
  )
}
