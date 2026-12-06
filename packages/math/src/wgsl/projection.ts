import { wgslFn } from './decl.ts'

/**
 * Between pixels, normalised device coordinates and the world, as the shaders compute it: `y`
 * grows down the screen and up in device coordinates. One way each: a pixel to device coordinates
 * divides by the size (`pixelToNdc`), device coordinates to a pixel flip `y` as `½ − y·½`, one
 * rounding after an exact halving (`ndcToPixel`, which `clipToFramebuffer` calls).
 */

export const uvToNdc = wgslFn(
  'uvToNdc',
  [],
  'fn uvToNdc(uv:vec2f)->vec2f{return vec2f(uv.x*2.0-1.0,1.0-uv.y*2.0);}',
)

/** A pixel to device coordinates: its texture coordinates (`pixel / size`) through `uvToNdc`. */
export const pixelToNdc = wgslFn(
  'pixelToNdc',
  [uvToNdc],
  'fn pixelToNdc(pixel:vec2f,size:vec2f)->vec2f{return uvToNdc(pixel/size);}',
)

/** A pixel to device coordinates inside `viewport` (`x`, `y`, width, height in pixels): its place
 *  from the viewport's corner through `pixelToNdc`. */
export const viewportNdc = wgslFn(
  'viewportNdc',
  [pixelToNdc],
  'fn viewportNdc(pixel:vec2f,viewport:vec4f)->vec2f{return pixelToNdc(pixel-viewport.xy,viewport.zw);}',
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

/** The three first lanes of the homogeneous `h`, each divided by its `w`. */
export const perspectiveDivide = wgslFn(
  'perspectiveDivide',
  [],
  'fn perspectiveDivide(h:vec4f)->vec3f{return h.xyz/h.w;}',
)

/** Normalised device coordinates to texture coordinates, `y` flipped: `(½ + x·½, ½ − y·½)`, one
 *  rounding after an exact halving. */
export const ndcToUv = wgslFn(
  'ndcToUv',
  [],
  'fn ndcToUv(c:vec2f)->vec2f{return vec2f(0.5,-0.5)*c+0.5;}',
)

/** Device coordinates to a pixel: their texture coordinates (`ndcToUv`) times the size. */
export const ndcToPixel = wgslFn(
  'ndcToPixel',
  [ndcToUv],
  'fn ndcToPixel(ndc:vec2f,size:vec2f)->vec2f{return ndcToUv(ndc)*size;}',
)

/** The weight of a point of device coordinates against the screen's edge: one inside, falling to nothing at it. */
export const screenEdgeVignette = wgslFn(
  'screenEdgeVignette',
  [],
  `fn screenEdgeVignette(ndc:vec2f)->f32{
 let v=saturate(abs(ndc)*5.0-vec2f(4.0));
 return saturate(1.0-dot(v,v));
}`,
)

/** The pixel of the clip point `clip` (`ndcToPixel`), its depth beside; on the CPU, `clipPixelX`
 *  and `clipPixelY` (`../projection/clip.ts`). */
export const clipToFramebuffer = wgslFn(
  'clipToFramebuffer',
  [perspectiveDivide, ndcToPixel],
  `fn clipToFramebuffer(clip:vec4f,size:vec2f)->vec3f{
 let ndc=perspectiveDivide(clip);
 return vec3f(ndcToPixel(ndc.xy,size),ndc.z);
}`,
)

/** The homogeneous image of the point `p`, no division (`../vector/vector.ts`). */
export const transformHomogeneousPoint = wgslFn(
  'transformHomogeneousPoint',
  [],
  'fn transformHomogeneousPoint(m:mat4x4f,p:vec3f)->vec4f{return m*vec4f(p,1.0);}',
)

/** The image of the point `p` under `m`, its `xyz` taken as is (no division): an affine map's point. */
export const transformPoint = wgslFn(
  'transformPoint',
  [transformHomogeneousPoint],
  'fn transformPoint(m:mat4x4f,p:vec3f)->vec3f{return transformHomogeneousPoint(m,p).xyz;}',
)

export const unprojectPoint = wgslFn(
  'unprojectPoint',
  [transformHomogeneousPoint, perspectiveDivide],
  `fn unprojectPoint(inverseViewProjection:mat4x4f,ndc:vec3f)->vec3f{
 let point=transformHomogeneousPoint(inverseViewProjection,ndc);
 return perspectiveDivide(point);
}`,
)

/**
 * THE RAY OF A PIXEL of a view whose inverse matrix is `inverseViewProj` and whose eye is `eye`
 * (`w` 1 for a perspective view), at the device coordinates `ndc`: it leaves the eye, or an
 * orthographic view's point of the pixel on its near plane (device depth 1), and runs through the
 * pixel's point halfway in depth, a unit direction. The one rule of a pixel's ray: the air's
 * (`airRay`) and the sky module's backdrop's.
 */
export const ndcRayStart = wgslFn(
  'ndcRayStart',
  [unprojectPoint],
  `fn ndcRayStart(inverseViewProj:mat4x4f,eye:vec4f,ndc:vec2f)->vec3f{
 if(eye.w==0.0){return unprojectPoint(inverseViewProj,vec3f(ndc,1.0));}
 return eye.xyz;
}`,
)

/** The unit direction of the ray of the pixel `ndc` that leaves `start` (`ndcRayStart`). */
export const ndcRayDir = wgslFn(
  'ndcRayDir',
  [unprojectPoint],
  'fn ndcRayDir(inverseViewProj:mat4x4f,start:vec3f,ndc:vec2f)->vec3f{return normalize(unprojectPoint(inverseViewProj,vec3f(ndc,0.5))-start);}',
)

/** Whether the projection a screen slab describes is a perspective: its word `w`, one under a
 *  perspective, zero under an orthographic projection. Every reader of that word. */
export const slabPerspective = wgslFn(
  'slabPerspective',
  [],
  'fn slabPerspective(slab:vec4f)->bool{return slab.w>0.5;}',
)

/** The slice of a view depth in a grid whose depth slices follow its logarithm (the fog volume's, the translucency global illumination
 *  volume's): `log2(depth · law.x + law.y) · law.z`, the law `(scale, offset, slices a doubling)` the grid carries; fractional. */
export const logSliceOfDepth = wgslFn(
  'logSliceOfDepth',
  [],
  'fn logSliceOfDepth(depth:f32,law:vec3f)->f32{return log2(depth*law.x+law.y)*law.z;}',
)

/** The view depth a slice of such a grid starts at under the law `law` (`logSliceOfDepth`'s inverse). */
export const depthOfLogSlice = wgslFn(
  'depthOfLogSlice',
  [],
  'fn depthOfLogSlice(slice:f32,law:vec3f)->f32{return (exp2(slice/law.z)-law.y)/law.x;}',
)

/** The distance in metres along the view's axis of a device depth `z`, from the projection's terms `terms` = `(x, y, perspective, 0)`: `x / z` under a perspective (`z` held off zero), `y + (1 − z) · x` under
 *  an orthographic projection. */
export const viewDepthOfDevice = wgslFn(
  'viewDepthOfDevice',
  [],
  'fn viewDepthOfDevice(terms:vec4f,z:f32)->f32{return select(terms.y+(1.0-z)*terms.x,terms.x/max(z,1e-30),terms.z>0.5);}',
)

/** The same distance in centimetres, held short of the largest finite float (a depth of zero is infinitely far). */
export const viewDepthCmOfDevice = wgslFn(
  'viewDepthCmOfDevice',
  [viewDepthOfDevice],
  'fn viewDepthCmOfDevice(terms:vec4f,z:f32)->f32{return min(viewDepthOfDevice(terms,z)*100.0,3.4e38);}',
)

/** The device depth of a distance in metres along the view's axis, under the same terms (`viewDepthOfDevice`'s inverse). */
export const deviceDepthOfView = wgslFn(
  'deviceDepthOfView',
  [],
  'fn deviceDepthOfView(terms:vec4f,distance:f32)->f32{return select(1.0-(distance-terms.y)/terms.x,terms.x/max(distance,1e-30),terms.z>0.5);}',
)
