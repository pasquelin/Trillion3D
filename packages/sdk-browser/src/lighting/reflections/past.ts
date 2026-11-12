import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { hizDepthWgsl } from '../../visibility/hiz/gpu/pyramidTexture.ts'
import { SCREEN_PAST_WGSL } from '../bounce/screen/vectorsWgsl.ts'
import { REFLECTION_DEPTH_FORMAT } from './grids.ts'
import { REFLECTION_SIDE } from './constants.ts'
import { REFLECTION_TRACE_BINDINGS as B } from './trace/traceBindings.ts'
import {
  REFLECTION_DEPTH_BINDING,
  REFLECTION_LINEAR_DEPTH_WGSL,
  reflectionBindingsWgsl,
} from './viewLayout.ts'

/** The surfaces' vectors of this image, two words a texel (`decodeVector`, `depthStepOf`): where each surface stood in the image before, which
 *  the accumulation (`temporalWgsl.ts`) and a screen hit (`reflectionPast`) read. */
export const REFLECTION_VECTORS_WGSL = wgslBlock(
  'REFLECTION_VECTORS_WGSL',
  [],
  `@group(0) @binding(${B.vectors}) var temporalVectors:texture_2d<u32>;`,
)

/**
 * WHERE A SCREEN HIT STOOD IN THE LAST IMAGE, and whether the last image showed it there — what a hit takes the lit image by (`seen.ts`,
 * `rayLightWgsl.ts`).
 *
 * `reflectionPast`: where the hit at the world point `hit`, on the screen of this image at `S` (pixels, continuous) and the device depth `z`,
 * stood in the last image, read over this image's vectors (`temporalVectors`) as the reservoirs read theirs (`screenPast`): the pixel it was
 * found at, where the camera's motion alone carries it, or, where the surface it lands on moves by itself, `S` less its vector. Neither is moved
 * by the change of sub-pixel jitter between the two images: the march puts a hit on the edge of the pixel it enters, which that change would
 * move back into the pixel the ray came from.
 * `reflectionPastTexel`: the texel of the lit image the place lies in, held within it. `reflectionPastAgrees`: whether the depth the last image kept at that
 * texel (`reflectionDepthHistory`, written after each image's trace, `keepDepth`; this image's own where the one held is not
 * the last image's, `ReflectionView.traced.y`) lies from the depth the place is expected at, `z`, by less than `thickness` (the setting's,
 * `ReflectionView.historyThickness`) times a share from a half to twice by `noise`: the hit then lands on what the last image showed there.
 * `reflectionKeptDepth`: the depth an image keeps at a pixel, and stands in with where the one held is not the last image's — the depth the march
 * walks (`hizFrontDepth`): the opaque depth, and the nearest transparent surface's folded over it where the image folds it in
 * (`hizFoldTransparents`), as the lit image shows that surface there. A pane the march met is a surface the last image showed: measured against the
 * opaque depth behind it, every hit on a pane was refused and no surface reflected one; the fold off, the opaque depth, bit for bit.
 *
 * The kept depth is read at a texel only (`textureLoad`), so it is bound as a sampled texture or, where `stored`, as a read-only storage texture:
 * the scene stage through the scene's triangles binds it the second way, the sampled textures of its stage being the sixteen WebGPU allows
 * once the fog's cubemap is counted, while a compute stage may hold four storage textures and that stage holds three.
 */
export const reflectionPastWgsl = (group: number, stored = false) =>
  wgslBlock(
    `reflectionPastWgsl(${group},${stored})`,
    [
      reflectionBindingsWgsl(group),
      hizDepthWgsl(group, REFLECTION_DEPTH_BINDING),
      REFLECTION_LINEAR_DEPTH_WGSL,
      REFLECTION_VECTORS_WGSL,
      SCREEN_PAST_WGSL,
    ],
    `@group(0) @binding(${B.depthHistory}) var reflectionDepthHistory:${stored ? `texture_storage_2d<${REFLECTION_DEPTH_FORMAT},read>` : 'texture_2d<f32>'};
@group(0) @binding(${B.depthKeep}) var reflectionDepthKeep:texture_storage_2d<${REFLECTION_DEPTH_FORMAT},write>;
fn reflectionPast(hit:vec3f,S:vec2f,z:f32)->ScreenPast{return screenPast(temporalVectors,hit,S,z);}
fn reflectionPastTexel(past:ScreenPast)->vec2i{
 let size=reflectionView.radiance.xy;
 return vec2i(clamp(past.pixel,vec2f(0.5),size-vec2f(0.5)));
}
/** The depth this image shows at pixel \`p\`, which a hit landing there is measured against: the one the march walks. */
fn reflectionKeptDepth(p:vec2i)->f32{return hizFrontDepth(p);}
fn reflectionPastAgrees(past:ScreenPast,noise:f32,thickness:f32)->bool{
 if(!past.valid){return false;}
 let at=reflectionPastTexel(past);
 let kept=select(reflectionKeptDepth(at),textureLoad(reflectionDepthHistory,at${stored ? '' : ',0'}).r,reflectionView.traced.y!=0u);
 return abs(kept-past.z)<thickness*mix(0.5,2.0,noise);
}
/** The depth this image shows (\`reflectionKeptDepth\`), kept for the next image's hits (\`reflectionDepthHistory\`): a thread a pixel. */
@compute @workgroup_size(${REFLECTION_SIDE},${REFLECTION_SIDE})
fn keepDepth(@builtin(global_invocation_id) id:vec3u){
 if(any(vec2f(id.xy)>=view.viewport.xy)){return;}
 textureStore(reflectionDepthKeep,vec2i(id.xy),vec4f(reflectionKeptDepth(vec2i(id.xy)),0.0,0.0,0.0));
}`,
  )
