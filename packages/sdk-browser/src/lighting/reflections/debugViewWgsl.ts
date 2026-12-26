import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { FULLSCREEN_VERTEX } from '../../gpu/shader/fullscreenTriangle.ts'
import { surfaceReflects } from '../../materials/surface/surfaceModel.ts'
import { REFLECTION_PIXEL_TRACES_WGSL } from './reach.ts'
import { REFLECTION_TEXEL_WGSL } from './texelWgsl.ts'
import { REFLECTION_TRACE_BINDINGS as B } from './trace/traceBindings.ts'

/** The entries of the two views (`debugView.ts`): the stage that answered each texel's ray, the state of each pixel's history. */
export const REFLECTION_STAGES_ENTRY = 'reflectionStagesShown',
  REFLECTION_HISTORY_ENTRY = 'reflectionHistoryShown'

/** The bindings of the views' own group (0): the surface the ray generation read, at the trace's own numbers (`B.flags`, `B.normals`,
 *  `B.lobes`, which `REFLECTION_SURFACES_WGSL` declares); the fresh texels the trace wrote this image and the history the accumulation
 *  wrote and the one it read, at the numbers the trace's resolve and last pass read them at; and the render pixels a display pixel spans
 *  (`xy`). The reflection group (1) binds the reflection's view and the lighting's, where the drawn size is read (`reflectionViewport`). */
export const REFLECTION_DEBUG_BINDING = {
  flags: B.flags,
  normals: B.normals,
  lobes: B.lobes,
  fresh: B.freshIn,
  history: B.bilateralIn,
  last: B.historyIn,
  shown: 1,
} as const

/** The state of a history texel `h` in the colour the view of the histories paints it, `written` whether this image's accumulation wrote
 *  it anew — not the texel it read, handed on word for word (`temporalHeld`) —: red, written where no history was kept (a restart: it
 *  counts no image); magenta, it reflected what moves by itself (its mover's mark, `historyMover`); blue, handed on as it stood; green,
 *  settled (`historySettled`); else grey, the images it holds over the setting's — dark young, white full. In that order: the first that
 *  holds is painted. */
const HISTORY_SHADE = `fn reflectionHistoryShade(h:vec4u,written:bool)->vec3f{
 if(historyCount(h)<=0.0){return vec3f(1.0,0.0,0.0);}
 if(historyMover(h)){return vec3f(1.0,0.0,1.0);}
 if(!written){return vec3f(0.0,0.0,1.0);}
 if(historySettled(h)>0u){return vec3f(0.0,1.0,0.0);}
 return vec3f(saturate(historyCount(h)/max(reflectionView.denoise.x,1.0)));
}`

/**
 * THE TWO VIEWS OF THE REFLECTIONS' STATE over the display image (`'reflection-stages'`, `'reflection-history'`), raw, a pixel at a time
 * read at the render pixel it covers:
 *
 * - the stages: the stage that answered the ray of the pixel's grid texel, in its fixed colour, which the trace wrote in place of the
 *   ray's light (`stageViewWgsl.ts`, `REFLECTION_STAGE_VIEW`), where the texel cast a ray this image — its picked pixel reflects and its
 *   lobe traces (`reflectionTexelCasts`), the ray generation's own test over this image's surface: a texel that casts none keeps the fresh
 *   texel of the last image it cast, valid still, which the view would paint stale over the block that covers it now;
 * - the histories: the state of the pixel's history as the accumulation wrote it this image (`reflectionHistoryShade`), told handed on
 *   where its four words are the history it read there, the one `temporalHeld` copies: a written history's light, moment and count
 *   blended at a share, dithered by the image's draw, are never all the same words.
 *
 * A pixel whose texel cast no ray, or that holds no history (a clear's zeros, `historyValid`), is left as the image shows it.
 */
export const REFLECTION_DEBUG_WGSL = wgslProgram(
  `
@group(0) @binding(${REFLECTION_DEBUG_BINDING.fresh}) var reflectionFreshTexels:texture_2d<u32>;
@group(0) @binding(${REFLECTION_DEBUG_BINDING.history}) var reflectionKeptHistory:texture_2d<u32>;
@group(0) @binding(${REFLECTION_DEBUG_BINDING.last}) var reflectionLastHistory:texture_2d<u32>;
@group(0) @binding(${REFLECTION_DEBUG_BINDING.shown}) var<uniform> reflectionShown:vec4f;
fn reflectionShownPixel(at:vec2f)->vec2u{return vec2u(at*reflectionShown.xy);}
/** Whether the grid texel \`g\` cast a ray this image: the ray generation's test of its picked pixel (\`generateTexel\`). */
fn reflectionTexelCasts(g:vec2u)->bool{
 let coord=vec2i(reflectionPickedPixel(g));
 let flags=surfaceFlagsAt(coord);
 return surfaceReflects(flags)&&reflectionPixelTraces(coord,flags);
}
${HISTORY_SHADE}
/** What the view of the stages paints at the render pixel \`pixel\`: its texel's stage colour, opaque, where the texel cast a ray this image;
 *  nothing (a zero alpha: the image shows) elsewhere. */
fn reflectionStageAt(pixel:vec2u)->vec4f{
 let g=pixel/reflectionBlock();
 if(!reflectionTexelCasts(g)){return vec4f(0.0);}
 let texel=textureLoad(reflectionFreshTexels,vec2i(g),0).xy;
 if(!freshValid(texel)){return vec4f(0.0);}
 return vec4f(texelRadiance(texel),1.0);
}
/** What the view of the histories paints at the render pixel \`pixel\`: its history's state, opaque, told handed on where its words are the
 *  history the accumulation read there; nothing where it holds none. */
fn reflectionHistoryAt(pixel:vec2i)->vec4f{
 let held=textureLoad(reflectionKeptHistory,pixel,0);
 if(!historyValid(held)){return vec4f(0.0);}
 return vec4f(reflectionHistoryShade(held,any(held!=textureLoad(reflectionLastHistory,pixel,0))),1.0);
}
@fragment fn ${REFLECTION_STAGES_ENTRY}(@builtin(position) at:vec4f)->@location(0) vec4f{
 let shown=reflectionStageAt(reflectionShownPixel(at.xy));
 if(shown.a==0.0){discard;}
 return shown;
}
@fragment fn ${REFLECTION_HISTORY_ENTRY}(@builtin(position) at:vec4f)->@location(0) vec4f{
 let shown=reflectionHistoryAt(vec2i(reflectionShownPixel(at.xy)));
 if(shown.a==0.0){discard;}
 return shown;
}`,
  [REFLECTION_TEXEL_WGSL, REFLECTION_PIXEL_TRACES_WGSL, surfaceReflects, FULLSCREEN_VERTEX],
)

/** The two views drawn of the transparents' front surface (`frontLayer.ts`), the same program compiled for its layer (`REFLECTION_LAYER` 1):
 *  its blocks (`reflectionBlock`, the front's side) and its trace's flags read; drawn over the opaque surface's where a front pixel reflects,
 *  over the front's own surface, fresh texels and histories (`encodeReflectionDebug`). Without it a glass showed the stages and the history of
 *  the surface behind it. */
export const REFLECTION_FRONT_DEBUG_WGSL = (() => {
  const opaque = 'override REFLECTION_LAYER:u32=0u;'
  if (!REFLECTION_DEBUG_WGSL.includes(opaque)) throw new Error('the views name no surface layer')
  return REFLECTION_DEBUG_WGSL.replace(opaque, 'override REFLECTION_LAYER:u32=1u;')
})()
