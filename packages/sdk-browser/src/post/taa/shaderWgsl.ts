import * as layer from './layers.ts'
import { bindingsWgsl, formOf, type UpdateShape } from './bindingsWgsl.ts'
import { HISTORY_WEIGHTS_WGSL, historyReadWgsl, historyWeightsWgsl } from './historyWgsl.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { RANGE_BOUND } from '../../../../math/src/wgsl/constants.ts'
import { clampToExtent } from '../../../../math/src/wgsl/sampling.ts'
import { ndcToUv, uvToNdc } from '../../../../math/src/wgsl/projection.ts'
import {
  COLOR_SPACES_WGSL,
  DITHER_INTO_FLOAT_WGSL,
  FULL_PRECISION,
  colorSpacesWgsl,
  sceneColorWgsl,
  SCENE_COLOR_WORDS,
  SCENE_TEXEL_WORDS,
  type Precision,
} from './colorSpaceWgsl.ts'
import { REPROJECTION_VECTOR_WGSL } from './velocityWgsl.ts'
import { SHOWN_PLACE_WGSL } from './samplePlaceWgsl.ts'
import { ANTI_ALIAS_OFFSET_WGSL } from './spatialAntiAliasingWgsl.ts'

/** What the history update opens with: bindings, uniform, the colour spaces, the scene colour's
 *  words in the history's colour format (`sceneColorWgsl`) and their read at a render texel
 *  (`sceneColorAt`), with the reprojection's word beside them (`sceneWordAt`, `SCENE_TEXEL_WORDS`),
 *  the history's read and weight laws (`historyWgsl.ts`), the reprojection vector's decoding and the
 *  anti-aliaser's offset (`spatialAntiAliasingWgsl.ts`), and the layers' bindings (`layers.ts`). */
export const taaPrelude = (shape: UpdateShape, p: Precision = FULL_PRECISION, oneTap = false) =>
  wgslBlock(
    `taaPrelude(${shape.filtered}, ${shape.color}, ${shape.validity}, ${shape.half}, ${p.F}${formOf(shape)}${oneTap ? ', one tap' : ''})`,
    [
      bindingsWgsl(shape),
      COLOR_SPACES_WGSL,
      colorSpacesWgsl(p),
      DITHER_INTO_FLOAT_WGSL,
      sceneColorWgsl(shape.color),
      historyReadWgsl(p, oneTap),
      HISTORY_WEIGHTS_WGSL,
      historyWeightsWgsl(p),
      REPROJECTION_VECTOR_WGSL,
      ANTI_ALIAS_OFFSET_WGSL,
      ...(shape.placed ? [SHOWN_PLACE_WGSL] : []),
      RANGE_BOUND,
      clampToExtent,
      ndcToUv,
      uvToNdc,
    ],
    `${layer.layerText(shape.filtered, 'bindings')}
fn sceneTexelAt(c:vec2i)->u32{return (u32(c.y)*u32(view.analysisGrid.x)+u32(c.x))*${SCENE_TEXEL_WORDS}u;}
fn sceneColorAt(c:vec2i)->vec4f{
 let at=sceneTexelAt(c);
 var words:array<u32,${SCENE_COLOR_WORDS}>;
 for(var k=0u;k<${SCENE_COLOR_WORDS}u;k++){words[k]=sceneColor[at+k];}
 return unpackSceneColor(words);
}
fn sceneWordAt(c:vec2i)->u32{return sceneColor[sceneTexelAt(c)+${SCENE_COLOR_WORDS}u];}`,
  )
