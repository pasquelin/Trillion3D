import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock, wgslFn } from '../../../../../../math/src/wgsl/decl.ts'
import { pixelToNdc, unprojectPoint } from '../../../../../../math/src/wgsl/projection.ts'
import { fieldLayout } from '../../../../gpu/core/fieldLayout.ts'
import { madeOnce } from '../../../../gpu/core/madeOnce.ts'
import { FULLSCREEN_VERTEX } from '../../../../gpu/shader/fullscreenTriangle.ts'
import { BLADE_OCCLUSION_FLOOR, BLADE_OCCLUSION_K } from './bladeWgsl.ts'
import { groundAtWgsl, groundClipmapBindings } from './groundClipmapWgsl.ts'
import { pushAtWgsl, pushBendWgsl, pushFieldBindings } from './pushWgsl.ts'
import { BLADE_TINT_DEPTH } from './seedWgsl.ts'

/**
 * THE FINE GRASS LAID BY A STEP (`layPass.ts` draws it): the fine grass under a meadow's blades
 * (`groundCover`, `../groundCover.ts`) is painted into the terrain's own surface, so where the push
 * field bends the blades (`pushBend`) the surface the resolve wrote is laid over too, by the same
 * wake — `trampleHold`, `trampleDuration`, `trampleDepth` —, before the blades are drawn over it.
 *
 * A trodden blade takes the open sky's light as it lies (`bladeShade`: its canopy's shade lifted
 * to 1 by its bend `b`, a quarter turn flat). The fine grass does alike: standing, what is seen of
 * it — the share `f = groundCover · w` of the ground — is shaded by `S` on average (`fineLit / μ`,
 * `μ = −ln(1 − f)`); laid, by `S + (1 − S) · b`. Its colour being the blades' mean `a + b·C` over
 * the ground `C` (`writeCoverColour`, at `LAID_HEIGHT`: a blade seen whole), the surface gains
 * `k · (a + b·C)`, `k = f · (1 − S) · b`: `C' = C · (1 + k·b) + k·a`, by the blend alone
 * (`layPass.ts`). Its roughness goes toward the laid grass's by `f · b`. Where no push is held, or
 * the variety grows none, the pixel is left as the resolve wrote it, bit for bit.
 *
 * Each pixel reads the scene's depth and finds the opaque surface's point, as the tyre marks do
 * (`pixelToNdc`, `unprojectPoint`), the push at it (`pushAt`) and the ground under it in the
 * terrain's clipmap (`groundAt`), the point taken where it lies on that ground within
 * `BLADE_TINT_DEPTH` of its distance — as a blade's root takes the ground's colour (`bladeTint`) —:
 * a stone or a body standing on the meadow is never laid.
 */

/** The bindings of the pass's group 0: its uniform, the scene's depth, the clipmap (three). Group
 *  1 is the push field's (`pushFieldBindings`). */
export const GRASS_LAY_BINDINGS = { lay: 0, depth: 1, ground: 2 } as const
/** The push field's group. */
const LAY_PUSH_GROUP = 1
/** The pass's entry points. */
export const GRASS_LAY_ENTRY = 'grassLay'
/** Where along a laid blade its colour is taken: the whole blade seen flat, its mean. */
export const LAID_HEIGHT = 0.5
/** The laid grass's roughness, a share of its blades': leaves pressed flat face the sky together,
 *  their tilts no longer widening the glint. */
export const LAID_ROUGHNESS = 0.75
/** The most share of the ground the fine grass hides: its depth stays finite. */
const FINE_MOST = 1 - 1e-6

/** The pass's uniform: from the image's clip space to the world relative to the eye
 *  (`clipToEye`, the opaque raster's projection inverted, its jitter in it); the terrain's inverse
 *  axes (`toLocalX`…, the columns of its matrix's inverse linear part); the eye in the terrain's
 *  local metres and in the world; the drawn size; the laid colour (`a`, then `b`); the wake
 *  (`bladeTrample`); the cover — `groundCover`, the leaf area, the weights it grows at. */
export const GRASS_LAY = fieldLayout('GrassLay', [
  ['clipToEye', 'mat4x4f'],
  ['toLocalX', 'vec4f'],
  ['toLocalY', 'vec4f'],
  ['toLocalZ', 'vec4f'],
  ['eyeLocal', 'vec4f'],
  ['eyeWorld', 'vec4f'],
  ['viewport', 'vec4f'],
  ['colour', 'vec4f'],
  ['trample', 'vec4f'],
  ['cover', 'vec4f'],
] as const)

const CONSTS = wgslBlock(
  'GRASS_LAY_CONSTS',
  [],
  `const GRASS_LAY_K=${BLADE_OCCLUSION_K};
const GRASS_LAY_FLOOR=${BLADE_OCCLUSION_FLOOR};
const GRASS_LAY_FINE_MOST=${FINE_MOST};
const GRASS_LAY_TINT_DEPTH=${BLADE_TINT_DEPTH};`,
)

/** The mean shade of the fine grass seen from above, of depth `mu` under blades of leaf area
 *  `leaf` at weight `w`: `fineLit / μ` (`../groundCover.ts`), the blades' own law integrated over
 *  the depth what is seen lies at. */
export const grassFineShadeWgsl = wgslFn(
  'grassFineShade',
  [CONSTS],
  `fn grassFineShade(leaf:f32,w:f32,mu:f32)->f32{
 let a=GRASS_LAY_K*leaf*w;
 let left=exp(-mu);
 let m=clamp((-log(GRASS_LAY_FLOOR)-a)/GRASS_LAY_K,0.0,mu);
 let seen=exp(-a)*(1.0-exp(-(1.0+GRASS_LAY_K)*m))/(1.0+GRASS_LAY_K)+GRASS_LAY_FLOOR*(exp(-m)-left);
 return seen/max(1.0-left,1e-6);
}`,
)

/**
 * The shares a pixel is laid by, under the push `push` (`pushAt`), the variety's wake `trample`
 * and cover `cover` (`GRASS_LAY.cover`), at the layer's weight `w`: `x` its colour's,
 * `f · (1 − S) · b`, `y` its roughness's, `f · b` (header). None where the variety grows none at
 * `w`, where the push bends nothing, or where it has no fine grass.
 */
export const grassLaySharesWgsl = wgslFn(
  'grassLayShares',
  [CONSTS, pushBendWgsl, grassFineShadeWgsl],
  `fn grassLayShares(push:vec2f,trample:vec4f,cover:vec4f,w:f32)->vec2f{
 if(!(w>cover.z&&cover.w>=w)){return vec2f(0.0);}
 let b=min(length(pushBend(push,trample)),1.0);
 let f=min(cover.x*w,GRASS_LAY_FINE_MOST);
 if(!(b>0.0)||!(f>0.0)){return vec2f(0.0);}
 let s=grassFineShade(cover.y,w,-log(1.0-f));
 return vec2f(f*(1.0-s)*b,f*b);
}`,
)

const SCENE = `${GRASS_LAY.wgsl}
@group(0) @binding(${GRASS_LAY_BINDINGS.lay}) var<uniform> lay:GrassLay;
@group(0) @binding(${GRASS_LAY_BINDINGS.depth}) var layDepth:texture_depth_2d;
struct GrassLayOut{@location(0) base:vec4f,@location(1) rough:vec4f,}`

/** The fragment stage: the pixel's surface found, the push and the ground read there, the shares
 *  laid (`grassLayShares`) handed to the blend — the colour `k · a` and `1 + k · b`, the
 *  roughness's share —; a pixel it lays nothing discarded. */
const FRAGMENT = `@fragment fn ${GRASS_LAY_ENTRY}(@builtin(position) at:vec4f)->GrassLayOut{
 let z=textureLoad(layDepth,vec2i(at.xy),0);
 if(z<=0.0){discard;}
 let rel=unprojectPoint(lay.clipToEye,vec3f(pixelToNdc(at.xy,lay.viewport.xy),z));
 let push=pushAt(lay.eyeWorld.xz+rel.xz);
 if(!(dot(push,push)>0.0)){discard;}
 let p=lay.eyeLocal.xyz+mat3x3f(lay.toLocalX.xyz,lay.toLocalY.xyz,lay.toLocalZ.xyz)*rel;
 let ground=groundAt(p.xz);
 if(ground.hole||abs(p.y-ground.height)>GRASS_LAY_TINT_DEPTH*distance(p,lay.eyeLocal.xyz)){discard;}
 let k=grassLayShares(push,lay.trample,lay.cover,ground.weight);
 if(!(k.y>0.0)){discard;}
 return GrassLayOut(vec4f(k.x*lay.colour.rgb,1.0+k.x*lay.colour.w),vec4f(0.0,0.0,0.0,k.y));
}`

/** The pass's program, made on the first ask: the full-screen triangle and `grassLay`. */
export const grassLayWgsl = madeOnce(() =>
  wgslProgram(`${SCENE}\n${FRAGMENT}`, [
    FULLSCREEN_VERTEX,
    CONSTS,
    groundClipmapBindings(0, GRASS_LAY_BINDINGS.ground),
    pushFieldBindings(LAY_PUSH_GROUP),
    pixelToNdc,
    unprojectPoint,
    pushAtWgsl,
    groundAtWgsl,
    grassLaySharesWgsl,
  ]),
)
