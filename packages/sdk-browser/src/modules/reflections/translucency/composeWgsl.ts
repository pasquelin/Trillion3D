import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { FULLSCREEN_VERTEX } from '../../../gpu/shader/fullscreenTriangle.ts'

/** The scale (`scale`: the throughput multiplies the image, its alpha the image's alpha) and the add (`add`: the radiance laid on the colour). */
export const COMPOSE_BINDINGS = { radiance: 0, throughput: 1 } as const
/** The two draws that lay the traced translucency on the image, the scale then the add (`COMPOSE_BINDINGS`). */
export const TRACED_TRANSLUCENCY_COMPOSE_WGSL = wgslProgram(
  `@group(0) @binding(${COMPOSE_BINDINGS.radiance}) var rttFinalRadiance:texture_2d<f32>;
@group(0) @binding(${COMPOSE_BINDINGS.throughput}) var rttFinalThroughput:texture_2d<f32>;
@fragment fn scale(@builtin(position) pixel:vec4f)->@location(0) vec4f{return textureLoad(rttFinalThroughput,vec2i(pixel.xy),0);}
@fragment fn add(@builtin(position) pixel:vec4f)->@location(0) vec4f{return vec4f(textureLoad(rttFinalRadiance,vec2i(pixel.xy),0).rgb,0.0);}`,
  [FULLSCREEN_VERTEX],
)
