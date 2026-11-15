import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { hizDepthWgsl } from '../../visibility/hiz/gpu/pyramidTexture.ts'
import { SCREEN_PAST_WGSL } from '../bounce/screen/vectorsWgsl.ts'
import { VECTOR_CODEC_WGSL } from '../../post/taa/velocityWgsl.ts'
import { REFLECTION_DEPTH_FORMAT } from './grids.ts'
import { REFLECTION_SIDE } from './constants.ts'
import { REFLECTION_TRACE_BINDINGS as B } from './trace/traceBindings.ts'
import {
  REFLECTION_DEPTH_BINDING,
  REFLECTION_LINEAR_DEPTH_WGSL,
  reflectionBindingsWgsl,
} from './viewLayout.ts'

/** The surfaces' vectors of this image, two words a texel (`decodeVector`, `depthStepOf`): where each surface stood in the image before, which
 *  the accumulation (`temporalWgsl.ts`) and a screen hit (`reflectionPast`) read. `temporalVectorsAt`: the words at the pixel `coord`,
 *  held within the texture. `reflectionMovesAt`: whether the surface seen at the screen point `S` (pixels, continuous) moves by itself
 *  (`hasOwnMotion`), the one test of it the accumulation (`temporalHitMotion`) and the trace (`reflectionMover`) share. */
export const REFLECTION_VECTORS_WGSL = wgslBlock(
  'REFLECTION_VECTORS_WGSL',
  [VECTOR_CODEC_WGSL],
  `@group(0) @binding(${B.vectors}) var temporalVectors:texture_2d<u32>;
fn temporalVectorsAt(coord:vec2i)->vec4u{
 let last=vec2i(textureDimensions(temporalVectors))-vec2i(1);
 return textureLoad(temporalVectors,clamp(coord,vec2i(0),last),0);
}
fn reflectionMovesAt(S:vec2f)->bool{return hasOwnMotion(temporalVectorsAt(vec2i(S)).r);}`,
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
 * `ReflectionView.historyThickness`) times a share from a half to twice by `noise`: the hit then lands on what the last image showed there
 * (`reflectionKeptAgrees`, the same test at any texel).
 * `reflectionPastShown`: the texel of the last image whose light the hit takes, and whether the last image showed the hit's surface there — the
 * texel the place lies in where it agrees, else, of its eight neighbours that agree, the one whose centre lies nearest the place; none where
 * none of the nine does (hidden, or moved). The images are drawn at the antialiasing's sub-pixel jitter, each at its own: a surface a pixel
 * or two across covers other pixels from one image to the next, and the pixel this image's march met it in may hold, in the last, what lies
 * beside it, while the last image shows the surface a pixel off. Refused there, the hit's light was lost — black where no scene trace takes
 * the ray — in the images whose jitter moved the surface's edge, and a small bright thing reflected under the jitter lost most of its light
 * (the floor's bulbs of `reflection-under-jitter.gpu.ts`). Where the texel agrees, as every texel of a still view drawn without a jitter
 * does, it is the one read, as before. Costs nothing there; a hit whose texel disagrees reads up to eight more kept depths and, where one
 * agrees, its light.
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
fn reflectionKeptAgrees(at:vec2i,z:f32,noise:f32,thickness:f32)->bool{
 let kept=select(reflectionKeptDepth(at),textureLoad(reflectionDepthHistory,at${stored ? '' : ',0'}).r,reflectionView.traced.y!=0u);
 return abs(kept-z)<thickness*mix(0.5,2.0,noise);
}
fn reflectionPastAgrees(past:ScreenPast,noise:f32,thickness:f32)->bool{
 if(!past.valid){return false;}
 return reflectionKeptAgrees(reflectionPastTexel(past),past.z,noise,thickness);
}
struct ReflectionShown{texel:vec2i,shown:bool,}
fn reflectionPastShown(past:ScreenPast,noise:f32,thickness:f32)->ReflectionShown{
 let at=reflectionPastTexel(past);
 var found=ReflectionShown(at,reflectionPastAgrees(past,noise,thickness));
 if(found.shown||!past.valid){return found;}
 let last=vec2i(reflectionView.radiance.xy)-vec2i(1);
 var nearest=1e30;
 for(var k=0;k<9;k++){
  let n=at+vec2i(k%3-1,k/3-1);
  if(k==4||any(n<vec2i(0))||any(n>last)){continue;}
  let gap=vec2f(n)+vec2f(0.5)-past.pixel;
  let d=dot(gap,gap);
  if(d<nearest&&reflectionKeptAgrees(n,past.z,noise,thickness)){
   nearest=d;
   found=ReflectionShown(n,true);
  }
 }
 return found;
}
/** The depth this image shows (\`reflectionKeptDepth\`), kept for the next image's hits (\`reflectionDepthHistory\`): a thread a pixel. */
@compute @workgroup_size(${REFLECTION_SIDE},${REFLECTION_SIDE})
fn keepDepth(@builtin(global_invocation_id) id:vec3u){
 if(any(vec2f(id.xy)>=view.viewport.xy)){return;}
 textureStore(reflectionDepthKeep,vec2i(id.xy),vec4f(reflectionKeptDepth(vec2i(id.xy)),0.0,0.0,0.0));
}`,
  )
