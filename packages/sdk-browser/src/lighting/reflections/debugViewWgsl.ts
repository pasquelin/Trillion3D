import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { SCREEN_PASS_VERTEX } from '../../diagnostic/see/screenPass.ts'
import { REFLECTION_TEXEL_WGSL } from './texelWgsl.ts'

/** The entries of the two views (`debugView.ts`): the stage that answered each texel's ray, the state of each pixel's history. */
export const REFLECTION_STAGES_ENTRY = 'reflectionStagesShown',
  REFLECTION_HISTORY_ENTRY = 'reflectionHistoryShown'

/** The bindings of the views' own group (0): the fresh texels the trace wrote this image, the history the accumulation wrote, and the render
 *  pixels a display pixel spans (`xy`). The reflection group (1) binds the view (`reflectionView`) alone. */
export const REFLECTION_DEBUG_BINDING = { fresh: 0, history: 1, shown: 2 } as const

/** The state of a history texel `h` in the colour the view of the histories paints it, `traced` whether the pixel's texel cast a ray this
 *  image: red, written where no history was kept (a restart: it counts no image); magenta, it reflected what moves by itself (its mover's
 *  mark, `historyMover`); blue, the pixel resolved nothing and its texel's history was handed on as it stood (`temporalHeld`); green,
 *  settled (`historySettled`); else grey, the images it holds over the setting's — dark young, white full. In that order: the first that
 *  holds is painted. */
const HISTORY_SHADE = `fn reflectionHistoryShade(h:vec4u,traced:bool)->vec3f{
 if(historyCount(h)<=0.0){return vec3f(1.0,0.0,0.0);}
 if(historyMover(h)){return vec3f(1.0,0.0,1.0);}
 if(!traced){return vec3f(0.0,0.0,1.0);}
 if(historySettled(h)>0u){return vec3f(0.0,1.0,0.0);}
 return vec3f(saturate(historyCount(h)/max(reflectionView.denoise.x,1.0)));
}`

/**
 * THE TWO VIEWS OF THE REFLECTIONS' STATE over the display image (`'reflection-stages'`, `'reflection-history'`), raw, a pixel at a time
 * read at the render pixel it covers: the stage that answered the ray of the pixel's grid texel, in its fixed colour, which the trace
 * wrote in place of the ray's light (`stageViewWgsl.ts`, `REFLECTION_STAGE_VIEW`); and the state of the pixel's history as the
 * accumulation wrote it this image (`reflectionHistoryShade`). A pixel whose texel cast no ray, or that holds no history, is left as the
 * image shows it.
 */
export const REFLECTION_DEBUG_WGSL = wgslProgram(
  `${SCREEN_PASS_VERTEX}
@group(0) @binding(${REFLECTION_DEBUG_BINDING.fresh}) var reflectionFreshTexels:texture_2d<u32>;
@group(0) @binding(${REFLECTION_DEBUG_BINDING.history}) var reflectionKeptHistory:texture_2d<u32>;
@group(0) @binding(${REFLECTION_DEBUG_BINDING.shown}) var<uniform> reflectionShown:vec4f;
fn reflectionShownPixel(at:vec2f)->vec2u{return vec2u(at*reflectionShown.xy);}
${HISTORY_SHADE}
@fragment fn ${REFLECTION_STAGES_ENTRY}(@builtin(position) at:vec4f)->@location(0) vec4f{
 let texel=textureLoad(reflectionFreshTexels,vec2i(reflectionShownPixel(at.xy)/reflectionBlock()),0).xy;
 if(!freshValid(texel)){discard;}
 return vec4f(texelRadiance(texel),1.0);
}
@fragment fn ${REFLECTION_HISTORY_ENTRY}(@builtin(position) at:vec4f)->@location(0) vec4f{
 let pixel=reflectionShownPixel(at.xy);
 let held=textureLoad(reflectionKeptHistory,vec2i(pixel),0);
 if(!historyValid(held)){discard;}
 let traced=freshValid(textureLoad(reflectionFreshTexels,vec2i(pixel/reflectionBlock()),0).xy);
 return vec4f(reflectionHistoryShade(held,traced),1.0);
}`,
  [REFLECTION_TEXEL_WGSL],
)
