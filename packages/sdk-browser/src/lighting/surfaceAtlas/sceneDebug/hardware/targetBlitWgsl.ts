import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { FULLSCREEN_VERTEX } from '../../../../gpu/shader/fullscreenTriangle.ts'
import { sceneInside } from '../sceneVisualizeWgsl.ts'
import { HARDWARE_PARAMS } from './layout.ts'

/** The draw that lays the radiance the kernels wrote over the display: the pixels of the draw's rect, the corners of a tile rounded. */
export const TARGET_BLIT_WGSL = wgslProgram(
  `${HARDWARE_PARAMS.wgsl}
@group(0) @binding(0) var<uniform> scene:HardwareParams;
@group(0) @binding(1) var shown:texture_2d<f32>;
@fragment fn hardwareBlit(@builtin(position) at:vec4f)->@location(0) vec4f{
 let local=at.xy-scene.tile.xy;
 if(!sceneInside(local)){discard;}
 return textureLoad(shown,vec2i(min(local,vec2f(scene.size.xy)-vec2f(1.0))),0);
}`,
  [sceneInside, FULLSCREEN_VERTEX],
)
