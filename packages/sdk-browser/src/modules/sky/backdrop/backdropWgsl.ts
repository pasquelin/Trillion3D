import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { INVERSE_PI, INVERSE_TWO_PI } from '../../../../../math/src/wgsl/constants.ts'
import { pixelToNdc, ndcRayDir, ndcRayStart } from '../../../../../math/src/wgsl/projection.ts'
import { fieldLayout } from '../../../gpu/core/fieldLayout.ts'
import { FULLSCREEN_VERTEX } from '../../../gpu/shader/fullscreenTriangle.ts'
import { SKY_MAX_RADIANCE } from '../../../lighting/atmosphere/layout.ts'

/**
 * WHERE A BACKDROP'S PICTURE IS READ (`../../../../../sdk-core/src/modules/sky/backdrop.ts`): the
 * one rule the image behind the surfaces (`BACKDROP_CODE`) and the sky light's copy of it
 * (`copyPanoramaFaceMain`, `../skyLight/copyWgsl.ts`) share, so the light is the picture shown.
 * - `backdropTurned(d, turn)`: the scene direction `d` turned back by the picture's turn about the
 *   up axis (its sine and cosine): where a picture turned counter-clockwise, seen from above, is read;
 * - `backdropCubeRead(picture, pictureSampler, d, turn, inverseSide)`: the picture's light along the
 *   scene direction `d`, read turned, at the mip whose texels span a cube's of `1 / inverseSide`
 *   texels a side (a quarter of the picture's width a face side): what the sky light's faces and its
 *   copy of a specified cubemap read (`backdropFaceMain`, `copyPanoramaFaceMain`);
 * - `backdropUv(d)`: the place of the unit scene direction `d` in an equirectangular picture, its
 *   centre (u 0.5) facing -z — where a camera not turned looks —, u growing toward +x, to the right
 *   of a view looking at its centre, v 1 straight up: Unreal's long-lat mapping
 *   (`LookupLongLat`, `atan2(x, -z)`), its -Y the scene's -z. Straight up is the picture's top row
 *   where it is read turned (`flipY`: a picture file), the last row of raw texels (`texture.data`,
 *   whose first row is at v 0, straight down, as on a dome's sphere).
 */
export const BACKDROP_READ_WGSL = wgslBlock(
  'BACKDROP_READ_WGSL',
  [INVERSE_PI, INVERSE_TWO_PI],
  `
fn backdropTurned(d:vec3f,turn:vec2f)->vec3f{return vec3f(d.x*turn.y-d.z*turn.x,d.y,d.x*turn.x+d.z*turn.y);}
fn backdropUv(d:vec3f)->vec2f{return vec2f(atan2(d.x,-d.z)*INVERSE_TWO_PI+0.5,asin(clamp(d.y,-1.0,1.0))*INVERSE_PI+0.5);}
fn backdropCubeRead(picture:texture_2d<f32>,pictureSampler:sampler,d:vec3f,turn:vec2f,inverseSide:f32)->vec3f{
 let lod=max(log2(f32(textureDimensions(picture).x)*inverseSide*0.25),0.0);
 return textureSampleLevel(picture,pictureSampler,backdropUv(backdropTurned(normalize(d),turn)),lod).rgb;
}`,
)

/** The pass's block: the view's inverse matrix, its eye (`w`: the projection's clip-w weight, 1 for
 *  a perspective view, 0 for an orthographic one), the picture's turn (`xy`: sine, cosine) and light
 *  (`z`: intensity × the image's pre-exposure), and the image's size (`xy`). */
export const BACKDROP_LAYOUT = fieldLayout('BackdropBlock', [
  ['inverseViewProj', 'mat4x4f'],
  ['eye', 'vec4f'],
  ['turn', 'vec4f'],
  ['size', 'vec4f'],
] as const)

/**
 * THE IMAGE BEHIND THE SURFACES: one full-screen triangle at the far plane, tested against the
 * scene's depth — drawn only where no surface is —, writing none. A pixel's ray is the view's, by
 * the one rule the air's is (`ndcRayStart`, `ndcRayDir`): from the eye, or along the view for an
 * orthographic one, through the view's own matrix — its temporal jitter, a planar reflection's
 * mirror —; the picture is read along it (`backdropDir`) at the footprint of the pixel
 * (`textureSampleGrad`, its across-the-seam step taken the short way), times the scale, held to
 * the sky's most (`SKY_MAX_RADIANCE`, as the air's sky and the light's faces are).
 */
export const BACKDROP_CODE = wgslProgram(
  `${BACKDROP_LAYOUT.wgsl}
@group(0) @binding(0) var<uniform> backdrop:BackdropBlock;
@group(0) @binding(1) var picture:texture_2d<f32>;
@group(0) @binding(2) var pictureSampler:sampler;
fn backdropDir(pixel:vec2f)->vec3f{
 let ndc=pixelToNdc(pixel,backdrop.size.xy);
 let start=ndcRayStart(backdrop.inverseViewProj,backdrop.eye,ndc);
 return ndcRayDir(backdrop.inverseViewProj,start,ndc);
}
@fragment fn backdropMain(@builtin(position) pixel:vec4f)->@location(0) vec4f{
 let uv=backdropUv(backdropTurned(backdropDir(pixel.xy),backdrop.turn.xy));
 var dx=dpdx(uv);
 var dy=dpdy(uv);
 dx.x-=round(dx.x);
 dy.x-=round(dy.x);
 let light=textureSampleGrad(picture,pictureSampler,uv,dx,dy).rgb*backdrop.turn.z;
 return vec4f(clamp(light,vec3f(0.0),vec3f(${SKY_MAX_RADIANCE}.0)),1.0);
}`,
  [BACKDROP_READ_WGSL, pixelToNdc, ndcRayStart, ndcRayDir, FULLSCREEN_VERTEX],
)

/** The entry of the image behind the surfaces. */
export const BACKDROP_ENTRY = 'backdropMain'
