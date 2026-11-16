import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { TAA_VIEW_WGSL } from '../../post/taa/bindingsWgsl.ts'
import { VOLUME_VELOCITY_WGSL } from '../../post/taa/volumeVelocity.ts'

/**
 * THE VELOCITY OF A VOLUME (DensityVolumesLiveShadingPipeline.usf:842-855): the
 * pixel where a volume becomes opaque (its opacity crosses one half with this volume, and the point where the ray first meets
 * extinction lies inside the span) writes the velocity of that point into the vectors the temporal pass reads, replacing the
 * texel (a store, no merge). The velocity is the point's screen position now (the pixel's, as the point is on its ray) less
 * the one the last image's camera gave it, and the step of its device depth.
 *
 * The scatter point is the first with extinction (declared). The program declares dvVelocity (a storage texture of the vectors), dvTaaView (the temporal pass's view uniform, `TaaView`),
 * and dvView.flags.w, whether the image writes velocity.
 */
export const DENSITY_VOLUME_VELOCITY_WGSL = wgslBlock(
  'DENSITY_VOLUME_VELOCITY_WGSL',
  [TAA_VIEW_WGSL, VOLUME_VELOCITY_WGSL],
  `
fn dvWriteVelocity(viewPixel:vec2u,world:vec3f){
 if(dvView.flags.w==0u||any(vec2f(viewPixel)>=dvTaaView.render.xy)){return;}
 let before=dvTaaView.prevViewProj*vec4f(world-dvView.eye.xyz,1.0);
 if(before.w<=0.0){return;}
 let last=before.xyz/before.w;
 let now=dvView.viewProj*vec4f(world,1.0);
 let screen=vec2f(1.0,-1.0)*((vec2f(viewPixel)+vec2f(0.5))*dvTaaView.render.zw*2.0-vec2f(1.0));
 let word=volumeVelocityWord(screen-last.xy,now.z/now.w-last.z);
 textureStore(dvVelocity,vec2i(viewPixel),vec4u(word.x,word.y,0u,0u));
}
`,
)
