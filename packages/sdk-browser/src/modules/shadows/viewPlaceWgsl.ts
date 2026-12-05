import { wgslFn } from '../../../../math/src/wgsl/decl.ts'

/** A pixel to device coordinates inside `viewport` (`x`, `y`, width, height in pixels), `y` flipped. */
export const viewportNdc = wgslFn(
  'viewportNdc',
  [],
  'fn viewportNdc(pixel:vec2f,viewport:vec4f)->vec2f{return vec2f(2.0*(pixel.x-viewport.x)/viewport.z-1.0,1.0-2.0*(pixel.y-viewport.y)/viewport.w);}',
)

/** The view-space `x` and `y` of the device coordinates `ndc` at the view depth `depth`, through `clipToView`: read off the
 *  unprojected point under an orthographic projection, scaled along its ray to the depth under a perspective. */
export const viewXYAtDepth = wgslFn(
  'viewXYAtDepth',
  [],
  `fn viewXYAtDepth(clipToView:mat4x4f,orthographic:bool,ndc:vec2f,depth:f32)->vec2f{
 let p=clipToView*vec4f(ndc,0.5,1.0);
 if(orthographic){return p.xy/p.w;}
 let v=p.xyz/p.w;
 return v.xy/(-v.z)*depth;
}`,
)
