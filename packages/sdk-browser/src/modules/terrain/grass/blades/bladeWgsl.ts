import { wgslBlock, wgslConst, wgslFn, wgslStruct } from '../../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { rand4dPcg32 } from '../../../../../../math/src/wgsl/sampling.ts'
import { octCellsDecode } from '../../../../../../math/src/wgsl/octahedral.ts'
import { fieldLayout } from '../../../../gpu/core/fieldLayout.ts'
import { MODEL_FLAG } from '../../../../materials/surface/surfaceModelWord.ts'
import { NO_MARKS_SURFACE_FLAG } from '../../../../materials/surface/surfaceModel.ts'
import { SUBSURFACE_FLAG } from '../../../../materials/surface/subsurface.ts'
import { BLADE_NORMAL_FAR, canopyTowardWgsl } from '../../../../materials/surface/canopy.ts'
import { WIND_AT_WGSL, WIND_WGSL } from '../../../../scene/wind/windWgsl.ts'
import { groundClipmapBindings } from './groundClipmapWgsl.ts'
import { pushAtWgsl, pushBendWgsl, pushFieldBindings, pushPrevAtWgsl } from './pushWgsl.ts'
import { VECTOR_CODEC_WGSL } from '../../../../post/taa/velocityWgsl.ts'
import {
  BLADE_DITHER_RANGE,
  BLADE_NORMAL_BITS,
  BLADE_ONE_TRIANGLE_RANGE,
  BLADE_RECORD_WGSL,
  BLADE_TOP_RANGE,
  BLADE_TUFT,
  bladeAcrossWgsl,
  bladeFarWgsl,
  bladeSeenFaceWgsl,
  bladeToEyeWgsl,
  bladeUnitWgsl,
} from './seedWgsl.ts'
import { graphFrameWgsl } from '../../../../visibility/shader/graphFrameWgsl.ts'
import { blueNoiseWgsl } from '../../../../gpu/noise/blueNoiseWgsl.ts'

/**
 * THE BLADES DRAWN, a raster of the GPU's own triangles straight into the surfaces the opaque
 * resolve wrote (`bladePass.ts` draws it, `blade.ts` is the TypeScript twin, step for step): each
 * blade a strip of `2 · rows + 1` vertices, a pair across its width at each of `rows` heights and
 * one at its tip — one triangle where `rows` is 1 —, instanced over the blades the seeding placed
 * (`BladeRecord`, in `BLADE_DRAW_ORDER`: the four ranges, the nearest's room's top, the tufts'
 * cards in place of the one-triangle range where a variety draws them, the fifth range). Its root
 * stands on the ground the clipmap holds, as the seeding read it there (`groundAt`, the record's
 * `ground`, its normal and weight), in the terrain's local metres, carried
 * into the world by the terrain's matrix; every size of the blade is the world's metres — the
 * terrain stretched or not, a blade never is.
 *
 * The blade's spine is a quadratic Bézier from its root: the first half of its length along the
 * way it leaves the root, the second along the way it reaches its tip, the two laid off upright by
 * tilts in quarter turns (`bladeTilt`) — at rest its own lean, its bend added at the tip, then the
 * wind (`windAt`, gentler at the root) and the push of what passes (`pushBend(pushAt)`), a softer
 * blade giving more —, the curve scaled back to the blade's length: the wind bends a blade, never
 * stretches it. Its width runs across the spine, turned by its facing, its twist, and toward the
 * eye as it narrows on screen; it narrows to its tip by `tipTaper`, and is never drawn thinner
 * across the ray than `minPixels` (the seeding kept a blade thinner than that, or seen by its
 * edge, by the chance of its seen width, so its coverage is its own: `bladeRange`).
 *
 * Its surface: a normal rounded across its width, turned to the side the eye sees and blended
 * into the ground's as the blade narrows on screen; a colour from its root's to its tip's, the
 * ground's colour under it taken at the root (`groundTint`), its tone, its dryness, shaded by the
 * canopy above each point of it (`bladeOcclusion`) less as a step lays it down, joining the
 * ground's colour past the thinning's start (`BladeRecord.tint`'s top byte) and the light of the
 * canopy the cover lays there (`bladeLobe`, `../../../../materials/surface/canopy.ts`); a physical surface
 * of no metal, a thin sheet that lets `transmission` of its colour through and stops `opacity` of
 * the light behind it (`SUBSURFACE_FLAG`), taking no tyre mark. It writes the depth (reverse-Z)
 * — the depth pyramid is built again over it (`encodeFromDepth`) — and, as a colour, its own
 * reprojection vector where the wind or a push moved it since the image before (`bladeVector`; 0
 * where it stood, the velocity stage's camera motion at its depth then standing): no `discard`, no
 * `frag_depth` — the early depth test holds. A near blade coming or going, the fifth range's
 * (`BLADE_DITHER_RANGE`), is drawn whole in its own colour by a pipeline of its own whose pixels
 * are cut where the image's blue noise falls under the share it is not yet drawn by
 * (`bladeDitherCut`, `bladeFragmentDithered`): its coverage, which the temporal pass averages,
 * never its size; that pipeline and the tufts' alone discard, drawn after the others
 * (`BLADE_DRAW_ORDER`).
 *
 * A tuft (`tuftVertex`, `tuftFragment`; a variety's `tuftCards`, `BLADE_CARD_RANGE`): a card facing
 * the eye, upright on the record's root, its spine the blade's — the same wind, push and bend
 * (`bladeTilt`, `bladeCurve`) —, `BLADE_TUFT_WIDE` of its height wide, coloured as the blade from
 * its root to its top (`bladeColour`), on which `BLADE_TUFT` blade silhouettes stand, each as wide
 * as the raster covers across the ray of the record's blade (`tuftBladeWide`, `tuftAlpha`): the share of each pixel's row they cover, box filtered over its
 * footprint, so a card a few pixels wide covers what its blades would; its pixels cut where the
 * blue noise falls over that share (`bladeDitherCut`), as the fifth range's — the temporal pass
 * averages them. It discards, drawn with the others that do.
 */

/** The format of the blades' own reprojection vectors: a word a pixel (`bladeVector`). */
export const BLADE_VECTOR_FORMAT: GPUTextureFormat = 'r32uint'
/** The salt of a blade's own hash in the raster (`bladeJitter`), apart from the seeding's. */
export const BLADE_DRAW_SALT = 0x6b6c
/** The wind's speed, m/s, at which a blade of stiffness 0 gives half of what it can. */
export const BLADE_WIND_HALF = 6
/** The share of the wind's tilt, and of the push's, its root takes: a blade bends mostly at its
 *  top under the wind, all along under a foot. */
export const BLADE_WIND_ROOT = 0.25,
  BLADE_PUSH_ROOT = 0.6
/** The most a blade tilts, in quarter turns: never quite flat. */
export const BLADE_TILT_MOST = 0.97
/** How far a blade's normal leans off its middle at its edges: the round of its width. */
export const BLADE_ROUND = 0.6
/**
 * The slope variance a mat of laid blades adds to a blade's roughness, as GGX's `α²`
 * (`bladeRoughness`): trodden leaves lie crossed over one another, curled and folded along their
 * middle, their faces leaning every way off the ground by a root mean square slope of a blade's
 * own round at its edges (`BLADE_ROUND`) along each axis — a mean square of `BLADE_ROUND²` an
 * axis, a lobe's `α²` twice that (a Beckmann lobe's: the variances of the slopes add to it). The
 * strip draws one face a pixel, and a push lays every blade about it the same way up: without it
 * a laid mat is one sheet facing the sky at the blades' own roughness, a mirror to a low sun — a
 * blade laid under a sun 10.9° high, seen 5° to 25° over the ground toward it, sent four to six
 * times a standing blade's light, a quarter more at most with it (`bladeOcclusion.test.ts`).
 */
export const BLADE_LAID_SLOPES = 2 * BLADE_ROUND ** 2
/** How much of the ground's normal a blade's takes once it is under a pixel wide: the canopy's
 *  (`canopy.ts`). */
export { BLADE_NORMAL_FAR }
/**
 * The slope variance a canopy's mean normal stands for (`bladeLobe`, the ground cover): the far
 * blades of every yaw averaged, `mix(face, ground, BLADE_NORMAL_FAR)` over faces lying about the
 * ground, give `BLADE_NORMAL_FAR · ground`, a mean normal of length `B = BLADE_NORMAL_FAR`; by the
 * rule a filtered normal follows, `2 (1 − B) / B` — 0.5 —, added to the lobe's `α²`.
 */
export const BLADE_CANOPY_SLOPES = (2 * (1 - BLADE_NORMAL_FAR)) / BLADE_NORMAL_FAR
/** A tuft's card's width over its height (`tuftVertex`). */
const BLADE_TUFT_WIDE = 0.5
/** The salt of a tuft's own hash (`tuftShape`), apart from the blades'. */
export const BLADE_TUFT_SALT = 0x7475
/**
 * The light of the sky a point of a blade takes under its canopy (`bladeOcclusion`): Beer's law,
 * `exp(−K · L · (1 − t))`, the leaves above a point at height `t` of the blade (0 at its root, 1
 * at its tip) its share `1 − t` of the variety's leaf area `L` (`leafArea`, square metres of leaf
 * a square metre of ground), `K` the extinction of leaves standing nearly upright under a diffuse
 * sky. `L` is the variety's blades a square metre times their mean height and root width times
 * `BLADE_LEAF_SHAPE`, a tapered blade's share of that rectangle (`bladeLeafArea`), times the
 * layer's weight at its root (the share the seeding keeps at a density scale of 1). Never below
 * `BLADE_OCCLUSION_FLOOR`: the leaves pass and scatter some of what they stop, so the deepest root
 * is never black.
 */
export const BLADE_OCCLUSION_K = 0.5,
  BLADE_LEAF_SHAPE = 0.55,
  BLADE_OCCLUSION_FLOOR = 0.15
/** The surface flags the blades write: lit, physical, a thin transmitting sheet, no tyre mark.
 *  @internal */
export const BLADE_SURFACE_FLAGS = MODEL_FLAG.physical | SUBSURFACE_FLAG | NO_MARKS_SURFACE_FLAG

/**
 * A variety's draw uniform for one view, written whole at each image (`writeBladeDraw`): the
 * world relative to the eye to clip space, the image's jitter in it (`worldToClip`), the same
 * with no jitter (`viewToClip`) and to the image before's clip space by its camera (`beforeToClip`,
 * the velocity stage's `prevViewProj`); the terrain's local axes in the world (`axisX`…, its matrix's linear part) and their normals'
 * (`normalX`…, its inverse transpose); the eye in the terrain's local metres and in the world;
 * the view's forward, its focal length in pixels at a unit depth and its near plane; the blades'
 * tallest height (`heightMax`) and their widths, in the world's metres; their shape (`bend`,
 * `lean`, `twist`, `tipTaper`, `stiffness`); their colours and how they take the light; the
 * narrowest they are drawn (`minPixels`); their leaf area (`leafArea`, `bladeOcclusion`); their
 * wake under a step (`trample`, `bladeTrample`); each range's first record (`ranges`); whether
 * the view's wind or its push field moved since the image before (`swaying`, `bladeTiltThen`).
 */
export const BLADE_DRAW = fieldLayout('BladeDrawUni', [
  ['worldToClip', 'mat4x4f'],
  ['viewToClip', 'mat4x4f'],
  ['beforeToClip', 'mat4x4f'],
  ['axisX', 'vec4f'],
  ['axisY', 'vec4f'],
  ['axisZ', 'vec4f'],
  ['normalX', 'vec4f'],
  ['normalY', 'vec4f'],
  ['normalZ', 'vec4f'],
  ['eyeLocal', 'vec3f'],
  ['focal', 'f32'],
  ['eyeWorld', 'vec3f'],
  ['near', 'f32'],
  ['forward', 'vec3f'],
  ['heightMax', 'f32'],
  ['rootColor', 'vec3f'],
  ['bend', 'f32'],
  ['tipColor', 'vec3f'],
  ['lean', 'f32'],
  ['dryColor', 'vec3f'],
  ['twist', 'f32'],
  ['width', 'vec2f'],
  ['tipTaper', 'f32'],
  ['stiffness', 'f32'],
  ['colorVariation', 'f32'],
  ['groundTint', 'f32'],
  ['roughness', 'f32'],
  ['transmission', 'f32'],
  ['opacity', 'f32'],
  ['minPixels', 'f32'],
  ['leafArea', 'f32'],
  ['trample', 'vec4f'],
  ['ranges', 'vec4u'],
  ['swaying', 'u32'],
] as const)

/** The bindings of the raster, group 0: its uniform, the world's wind, the clipmap (three), the
 *  records, the graph frame and the blue noise the fifth range is cut by (`bladeDitherCut`);
 *  group 1 is the push field's (`pushFieldBindings`). */
export const BLADE_DRAW_BINDINGS = {
  draw: 0,
  wind: 1,
  ground: 2,
  records: 5,
  frame: 6,
  noise: 7,
} as const
/** The push field's group. */
const BLADE_PUSH_GROUP = 1

const DRAW_STRUCT_WGSL = wgslStruct(BLADE_DRAW.name, [], BLADE_DRAW.wgsl)
const DRAW_UNIFORM_WGSL = wgslBlock(
  'BLADE_DRAW_UNIFORM',
  [DRAW_STRUCT_WGSL],
  `@group(0) @binding(${BLADE_DRAW_BINDINGS.draw}) var<uniform> draw:BladeDrawUni;`,
)

const CONSTS_WGSL = wgslConst(
  'BLADE_DRAW_CONSTS',
  [],
  `const BLADE_TUFT_SALT=${BLADE_TUFT_SALT};
const BLADE_WIND_HALF=${BLADE_WIND_HALF}.0;
const BLADE_WIND_ROOT=${BLADE_WIND_ROOT};
const BLADE_PUSH_ROOT=${BLADE_PUSH_ROOT};
const BLADE_TILT_MOST=${BLADE_TILT_MOST};
const BLADE_ROUND=${BLADE_ROUND};
const BLADE_NORMAL_FAR=${BLADE_NORMAL_FAR};
const BLADE_OCCLUSION_K=${BLADE_OCCLUSION_K};
const BLADE_OCCLUSION_FLOOR=${BLADE_OCCLUSION_FLOOR};
const BLADE_LAID_SLOPES=${BLADE_LAID_SLOPES};
const BLADE_CANOPY_SLOPES=${BLADE_CANOPY_SLOPES};
const BLADE_DRAW_SALT=${BLADE_DRAW_SALT};`,
)

/** A blade as its record's `packed` word holds it (`bladeLook`): its height and width in the
 *  world's metres, its facing in radians, its dryness and its tone from 0 to 1. */
const BLADE_LOOK_WGSL = wgslStruct(
  'BladeLook',
  [],
  'struct BladeLook{height:f32,yaw:f32,width:f32,dry:f32,tone:f32}',
)

/** The blade of `packed` (`BladeRecord.packed`, `seedWgsl.ts` lays its bits out). */
export const bladeLookWgsl = wgslFn(
  'bladeLook',
  [BLADE_LOOK_WGSL],
  `fn bladeLook(packed:u32)->BladeLook{
 let h=f32(packed&255u)*(1.0/255.0)*draw.heightMax;
 let yaw=f32((packed>>8u)&255u)*(6.283185307179586/256.0);
 let w=mix(draw.width.x,draw.width.y,f32((packed>>16u)&15u)*(1.0/15.0));
 let dry=f32((packed>>20u)&15u)*(1.0/15.0);
 let tone=f32(packed>>24u)*(1.0/255.0);
 return BladeLook(h,yaw,w,dry,tone);
}`,
)

/** The ground under a blade as its record holds it (`BladeRecord.normalWeight`, `bladeGroundWord`):
 *  its unit normal in the terrain's local axes, its octahedral cells unfolded about the up axis
 *  (`octCellsDecode`), and the layer's weight (`w`). TypeScript twin: `bladeGroundOf`.
 *  @internal */
export const bladeGroundOfWgsl = wgslFn(
  'bladeGroundOf',
  [octCellsDecode],
  `fn bladeGroundOf(word:u32)->vec4f{
 let mask=${(1 << BLADE_NORMAL_BITS) - 1}u;
 let n=octCellsDecode(vec2u(word&mask,(word>>${BLADE_NORMAL_BITS}u)&mask),${BLADE_NORMAL_BITS}u);
 return vec4f(n.xzy,f32(word>>${2 * BLADE_NORMAL_BITS}u)*(1.0/255.0));
}`,
)

/** A share from 0 to 1 of the blade rooted at `root` (the terrain's local metres along x and z),
 *  its own, apart from the seeding's hashes: how it leans, gives and twists. */
export const bladeJitterWgsl = wgslFn(
  'bladeJitter',
  [rand4dPcg32, CONSTS_WGSL, bladeUnitWgsl],
  `fn bladeJitter(root:vec2f)->f32{
 let h=rand4dPcg32(vec4i(bitcast<i32>(root.x),bitcast<i32>(root.y),BLADE_DRAW_SALT,0)).x;
 return bladeUnit(h);
}`,
)

/** A tilt `t` (quarter turns along the ground's x and z) cut to `BLADE_TILT_MOST`. */
const bladeTiltCutWgsl = wgslFn(
  'bladeTiltCut',
  [CONSTS_WGSL],
  `fn bladeTiltCut(t:vec2f)->vec2f{let l=length(t);return select(t,t*(BLADE_TILT_MOST/l),l>BLADE_TILT_MOST);}`,
)

/**
 * The tilts of a blade (`xy` at its root, `zw` at its tip), in quarter turns along the ground's x
 * and z: its lean along its facing `facing` (a unit vector on the ground), by its own share `u`
 * between 0.6 and 1.4 of it; its bend added at the tip; the wind `windV` (m/s on the ground) as a
 * blade gives to it, more as it is softer, at most a quarter turn; the push `push` (`pushBend`).
 * The wind and the push tilt the root by `BLADE_WIND_ROOT` and `BLADE_PUSH_ROOT` of their tip's.
 */
export const bladeTiltWgsl = wgslFn(
  'bladeTilt',
  [bladeTiltCutWgsl],
  `fn bladeTilt(facing:vec2f,windV:vec2f,push:vec2f,u:f32)->vec4f{
 let give=1.0/(1.0+2.0*draw.stiffness*(0.7+0.6*u));
 let w=windV*(give/(length(windV)+BLADE_WIND_HALF));
 let rest=facing*(draw.lean*(0.6+0.8*u));
 let root=bladeTiltCut(rest+w*BLADE_WIND_ROOT+push*BLADE_PUSH_ROOT);
 let tip=bladeTiltCut(rest+facing*draw.bend+w+push);
 return vec4f(root,tip);
}`,
)

/** The unit way a tilt `t` (quarter turns on the ground) leans off the world's up. */
const bladeLeanWgsl = wgslFn(
  'bladeLean',
  [],
  `fn bladeLean(t:vec2f)->vec3f{
 let l=length(t);
 let a=l*1.5707963267948966;
 let d=select(vec2f(0.0),t/l,l>1e-6);
 return vec3f(d.x*sin(a),cos(a),d.y*sin(a));
}`,
)

/** A blade's spine, from its root (`bladeCurve`): its Bézier's middle and last control points, in
 *  the world's metres from the root. */
const BLADE_CURVE_WGSL = wgslStruct('BladeCurve', [], 'struct BladeCurve{p1:vec3f,p2:vec3f}')

/**
 * The spine of a blade of `height` under the tilts `tilt` (`bladeTilt`): half its height along the
 * way it leaves its root, half along the way it reaches its tip — a polyline of the blade's
 * length —, the curve scaled so that its length is the height: the length of a quadratic is the
 * integral of its speed `|2 · p1 + 2 · (p2 − 2 · p1) · t|`, which three Gauss–Legendre nodes take
 * within a thousandth of a blade bent one way, two hundredths of one bent back on itself — both
 * ways off the root lie above the ground, so the speed never nears 0 and stays smooth.
 */
export const bladeCurveWgsl = wgslFn(
  'bladeCurve',
  [BLADE_CURVE_WGSL, bladeLeanWgsl],
  `fn bladeCurve(height:f32,tilt:vec4f)->BladeCurve{
 let p1=bladeLean(tilt.xy)*(0.5*height);
 let p2=p1+bladeLean(tilt.zw)*(0.5*height);
 let a=2.0*(p2-2.0*p1);
 let b=2.0*p1;
 let l=(5.0*length(b+a*0.1127016653792583)+8.0*length(b+a*0.5)+5.0*length(b+a*0.8872983346207417))*(1.0/18.0);
 let s=select(1.0,height/l,l>0.0);
 return BladeCurve(p1*s,p2*s);
}`,
)

/** A vertex of a blade (`bladeVertexAt`): its place from the root in the world's metres, its
 *  normal on the side its strip faces, and its height along the blade from 0 to 1. */
const BLADE_VERTEX_WGSL = wgslStruct(
  'BladeVertex',
  [],
  'struct BladeVertex{offset:vec3f,normal:vec3f,t:f32}',
)

/**
 * Vertex `i` of a blade of `rows` pairs (`2 · rows + 1` vertices: pair `k` at height `k / rows`,
 * its left first, then the tip) on the spine `curve`: across it by `side`, its facing's width
 * axis on the ground turned toward the eye's — `toEye` on the ground, unit — by `turn`, then by
 * its twist `twist` (radians at its tip, straight at its root), kept square to the spine; `width`
 * wide at the root, narrowing to the tip as `1 − t^p`, `p` from 4 (blunt) to 1 (sharp) by
 * `tipTaper`. Its normal is the strip's — its width axis across its spine, toward the side the
 * strip faces — leaned out at its edges by `BLADE_ROUND`.
 */
export const bladeVertexAtWgsl = wgslFn(
  'bladeVertexAt',
  [BLADE_VERTEX_WGSL, BLADE_CURVE_WGSL, CONSTS_WGSL, bladeAcrossWgsl],
  `fn bladeVertexAt(i:u32,rows:u32,curve:BladeCurve,yaw:f32,toEye:vec2f,turn:f32,twist:f32,width:f32)->BladeVertex{
 let tip=i>=2u*rows;
 let t=select(f32(i/2u)/f32(rows),1.0,tip);
 let edge=select(select(-1.0,1.0,(i&1u)==1u),0.0,tip);
 let point=curve.p1*(2.0*(1.0-t)*t)+curve.p2*(t*t);
 var tangent=curve.p1*(2.0*(1.0-t))+(curve.p2-curve.p1)*(2.0*t);
 tangent=select(vec3f(0.0,1.0,0.0),normalize(tangent),dot(tangent,tangent)>1e-20);
 let across=bladeAcross(yaw,toEye,turn);
 let a=twist*t;
 let c=cos(a);let s=sin(a);
 let side0=vec3f(across.x*c-across.y*s,0.0,across.x*s+across.y*c);
 let square=side0-tangent*dot(side0,tangent);
 let side=select(side0,normalize(square),dot(square,square)>1e-12);
 let normal=normalize(cross(side,tangent));
 let p=mix(4.0,1.0,draw.tipTaper);
 let w=width*(1.0-pow(t,p));
 return BladeVertex(point+side*(0.5*edge*w),normalize(normal+side*(edge*BLADE_ROUND)),t);
}`,
)

/** The linear colour `tint` (`BladeRecord.tint`): its first three bytes squared, and its top byte —
 *  how far the blade's colour has joined the ground's.
 *  @internal */
export const bladeTintOfWgsl = wgslFn(
  'bladeTintOf',
  [],
  `fn bladeTintOf(tint:u32)->vec4f{
 let q=vec4f(f32(tint&255u),f32((tint>>8u)&255u),f32((tint>>16u)&255u),f32(tint>>24u))*(1.0/255.0);
 return vec4f(q.rgb*q.rgb,q.a);
}`,
)

/** The share of the sky's light a blade standing in its canopy takes at height `t` along it
 *  (`BLADE_OCCLUSION_K`), its root on a layer of weight `weight`: 1 at its tip, less down to its
 *  root, never below the floor.
 *  @internal */
export const bladeOcclusionWgsl = wgslFn(
  'bladeOcclusion',
  [CONSTS_WGSL],
  `fn bladeOcclusion(t:f32,weight:f32)->f32{
 return clamp(exp(-BLADE_OCCLUSION_K*draw.leafArea*weight*(1.0-t)),BLADE_OCCLUSION_FLOOR,1.0);
}`,
)

/** The light a blade takes at height `t` under the push `push` (`pushBend`, a tilt in quarter
 *  turns), its root on a layer of weight `weight`: its canopy's (`bladeOcclusion`), lifted to the
 *  open sky's as it lies — by its tilt, a quarter turn flat above the others.
 *  @internal */
export const bladeShadeWgsl = wgslFn(
  'bladeShade',
  [bladeOcclusionWgsl],
  `fn bladeShade(t:f32,push:vec2f,weight:f32)->f32{
 return mix(bladeOcclusion(t,weight),1.0,min(length(push),1.0));
}`,
)

/** The roughness of a blade under the push `push` (`pushBend`, a tilt in quarter turns): its
 *  variety's, widened as it lies — by its tilt, a quarter turn flat — by the slopes of a laid mat
 *  (`BLADE_LAID_SLOPES`), the variances added to its lobe's `α² = roughness⁴`; 1 at most.
 *  TypeScript twin: `bladeRoughness`.
 *  @internal */
export const bladeRoughnessWgsl = wgslFn(
  'bladeRoughness',
  [CONSTS_WGSL],
  `fn bladeRoughness(push:vec2f)->f32{
 let a=draw.roughness*draw.roughness;
 return min(sqrt(sqrt(a*a+BLADE_LAID_SLOPES*min(length(push),1.0))),1.0);
}`,
)

/**
 * The normal a blade's pixel writes and the roughness of its lobe (`xyz`, `w`): its face's normal
 * `face` mixed toward the ground's `ground` by `blend`, the far filter's share (`BLADE_NORMAL_FAR`),
 * and `rough`, the blade's own (`bladeRoughness`). A blade fading into the ground (its colour's share
 * `fade`) joins the canopy the cover lays there (`canopyNormal`): its face turns toward `toward`, the
 * way to the eye along the ground (`canopyToward`), and its mix toward the ground's normal goes to
 * `BLADE_NORMAL_FAR`, by that share — faded, `mix(toward, ground, BLADE_NORMAL_FAR)`, the cover's
 * normal where its canopy is whole. A mix of normals is the mean of a
 * pixel's spread of them, shorter than a unit vector by that spread: its length `ℓ` keeps the
 * slope variance the mean lost, `2 (1 − ℓ) / ℓ` (a lobe's `1 − ℓ` is the mean square slope along
 * an axis, `α²` twice it), added to the lobe's `α² = rough⁴`, so a far blade nearly flat to the eye
 * keeps the spread of its blades' faces, not a sheet's gloss: a standing blade 80 % toward the
 * ground under a sun 10.9° high, seen 5° to 40° over the ground toward it, sent up to four times a
 * near standing blade's light at the blades' roughness, one and a half at most with it
 * (`bladeOcclusion.test.ts`). A blade fading into the ground (its colour's share `fade`) takes the
 * canopy's lobe as the cover lays it (`BLADE_CANOPY_SLOPES`) by that share, as it takes its
 * colour. 1 at most; near, `ℓ` 1, nothing added — nor taken where a unit face's length rounds a
 * hair over 1, which left a roughness under ~0.022 a NaN. Its cost, a pixel: the length the normalize took,
 * a division, two square roots and a few products and mixes. TypeScript twin: `bladeLobe`.
 *  @internal */
export const bladeLobeWgsl = wgslFn(
  'bladeLobe',
  [CONSTS_WGSL],
  `fn bladeLobe(face:vec3f,ground:vec3f,toward:vec3f,blend:f32,fade:f32,rough:f32)->vec4f{
 let m=mix(mix(face,toward,fade),ground,mix(blend,BLADE_NORMAL_FAR,fade));
 let l=max(length(m),1e-4);
 let r=rough*rough;
 let a=r*r+mix(max(2.0*(1.0-l)/l,0.0),BLADE_CANOPY_SLOPES,fade);
 return vec4f(m/l,min(sqrt(sqrt(a)),1.0));
}`,
)

/**
 * The linear colour of blade `look` at height `t` along it, over the ground's `tint`
 * (`bladeTintOf`): from its root's — the ground's colour taken by `groundTint` — to its tip's; its
 * tone raising or lowering it by `colorVariation`, a little warmer when lighter; its dryness
 * drawing it to `dryColor`; times the light its canopy lets it take (`shade`, `bladeShade`);
 * joining the ground's colour by the tint's share.
 *  @internal */
export const bladeColourWgsl = wgslFn(
  'bladeColour',
  [BLADE_LOOK_WGSL],
  `fn bladeColour(look:BladeLook,tint:vec4f,t:f32,shade:f32)->vec3f{
 let root=mix(draw.rootColor,tint.rgb,draw.groundTint);
 let v=draw.colorVariation*(2.0*look.tone-1.0);
 var c=mix(root,draw.tipColor,t)*max(vec3f(0.0),1.0+v*vec3f(1.1,1.0,0.7));
 c=mix(c,draw.dryColor*max(0.0,1.0+0.5*v),look.dry);
 c=c*shade;
 return saturate(mix(c,tint.rgb,tint.a));
}`,
)

/** What a blade's vertex hands its pixels: the colour, the strip's normal, the ground's normal and
 *  how much of it the pixel takes, how far the colour joined the ground's, and the vertex's clip
 *  place now and at the image before, unjittered, with whether its blade moved by itself (`moves`);
 *  the share of the fifth range's blade not yet drawn (`gone`, 0 in the others); its roughness as
 *  it lies (`rough`, `bladeRoughness`). */
const BLADE_VARY_WGSL = wgslStruct(
  'BladeVary',
  [],
  `struct BladeVary{@builtin(position) position:vec4f,@location(0) colour:vec3f,@location(1) normal:vec3f,
@location(2) @interpolate(flat) ground:vec3f,@location(3) @interpolate(flat) blend:f32,@location(4) @interpolate(flat) fade:f32,
@location(5) now:vec4f,@location(6) before:vec4f,@location(7) @interpolate(flat) moves:u32,@location(8) @interpolate(flat) gone:f32,
@location(9) @interpolate(flat) rough:f32,@location(10) @interpolate(flat) toward:vec3f}`,
)

/** @internal The tilts of a blade (`bladeTilt`) at the image before: the wind as it blew then
 *  (`Wind.prev`), the push as the field held it then (`pushPrevAt`), at its root `world`. */
export const bladeTiltBeforeWgsl = wgslFn(
  'bladeTiltBefore',
  [bladeTiltWgsl, WIND_AT_WGSL, pushPrevAtWgsl, pushBendWgsl],
  `fn bladeTiltBefore(facing:vec2f,world:vec2f,u:f32)->vec4f{
 return bladeTilt(facing,windAt(world,wind.prev),pushBend(pushPrevAt(world),draw.trample),u);
}`,
)

/** The tilts of a blade at the image before (`bladeTiltBefore`), or its tilts now `tilt` where the
 *  view's wind and its push field stand as they stood (`draw.swaying` 0: the wind's two states the
 *  same words, or both still — `windAt` then a zero of the same value —, the field not drawn again,
 *  both reads the same texture through the same window): the same tilts to the bit, read for no
 *  vertex.
 *  @internal */
export const bladeTiltThenWgsl = wgslFn(
  'bladeTiltThen',
  [bladeTiltBeforeWgsl],
  `fn bladeTiltThen(facing:vec2f,world:vec2f,u:f32,tilt:vec4f)->vec4f{
 if(draw.swaying==0u){return tilt;}
 return bladeTiltBefore(facing,world,u);
}`,
)

/**
 * The reprojection vector of a blade's surface point (`encodeOwnVector`, the velocity stage's own
 * word): its device place now (`now`, its clip position unjittered) less the one it had at the
 * image before (`before`, where its blade stood then, by the camera then), flagged as a surface's own
 * motion — never 0, the word of a pixel no blade moved on (`grassVelocity`). A point behind the
 * camera then left no trace and is put off its screen, as the stage puts it (`lastScreenMotion`).
 *  @internal */
export const bladeVectorWgsl = wgslFn(
  'bladeVector',
  [VECTOR_CODEC_WGSL],
  `fn bladeVector(now:vec4f,before:vec4f)->u32{
 let screen=now.xy/now.w;
 if(before.w<=0.0){return encodeOwnVector(vec2f(4.0),true);}
 return encodeOwnVector(screen-before.xy/before.w,true);
}`,
)

/** What a tuft's vertex hands its pixels: a blade's (`BladeVary`), and its place on the card from
 *  0 to 1 across and up (`uv`), its blades' width over the card's (`share`), and its blades' places
 *  across it at its root and how far they lean across it by its top (`centres`, `leans`:
 *  `tuftShape`). */
const TUFT_VARY_WGSL = wgslStruct(
  'TuftVary',
  [],
  `struct TuftVary{@builtin(position) position:vec4f,@location(0) colour:vec3f,@location(1) normal:vec3f,
@location(2) @interpolate(flat) ground:vec3f,@location(3) @interpolate(flat) blend:f32,@location(4) @interpolate(flat) fade:f32,
@location(5) now:vec4f,@location(6) before:vec4f,@location(7) @interpolate(flat) moves:u32,@location(8) uv:vec2f,
@location(9) @interpolate(flat) share:f32,@location(10) @interpolate(flat) centres:vec4f,@location(11) @interpolate(flat) leans:vec4f,
@location(12) @interpolate(flat) rough:f32,@location(13) @interpolate(flat) toward:vec3f}`,
)

/** A tuft's blades (`BLADE_TUFT`, four) on its card, by its root's own hash (`BLADE_TUFT_SALT`):
 *  each one's place across the card at its root, from 0 to 1 — its quarter's middle, strayed by up
 *  to a fifth of a quarter each way —, and how far it leans across by the card's top, up to 0.05
 *  each way: every blade within the card. TypeScript twin: `tuftShape`. */
const TUFT_SHAPE_WGSL = wgslStruct('TuftShape', [], 'struct TuftShape{centres:vec4f,leans:vec4f}')
/** @internal */
export const tuftShapeWgsl = wgslFn(
  'tuftShape',
  [TUFT_SHAPE_WGSL, rand4dPcg32, bladeUnitWgsl, CONSTS_WGSL],
  `fn tuftShape(root:vec2f)->TuftShape{
 let a=rand4dPcg32(vec4i(bitcast<i32>(root.x),bitcast<i32>(root.y),BLADE_TUFT_SALT,0));
 let b=rand4dPcg32(vec4i(bitcast<i32>(root.x),bitcast<i32>(root.y),BLADE_TUFT_SALT,1));
 let ua=vec4f(bladeUnit(a.x),bladeUnit(a.y),bladeUnit(a.z),bladeUnit(a.w));
 let ub=vec4f(bladeUnit(b.x),bladeUnit(b.y),bladeUnit(b.z),bladeUnit(b.w));
 return TuftShape((vec4f(0.5,1.5,2.5,3.5)+(ua-0.5)*0.4)*0.25,(ub-0.5)*0.1);
}`,
)

/** A corner of a tuft's card (`tuftCornerAt`): its place from the root in the world's metres and
 *  its place on the card from 0 to 1 across and up. */
const TUFT_CORNER_WGSL = wgslStruct('TuftCorner', [], 'struct TuftCorner{offset:vec3f,uv:vec2f}')

/** Corner `i` of a tuft's card (`BLADE_CARD_VERTICES`: three pairs, at its root, its middle and
 *  its top, the left first) on the spine `curve`, `wide` metres across along `side`, the line on
 *  the ground square to the ray. TypeScript twin: `tuftCornerAt`.
 *  @internal */
export const tuftCornerAtWgsl = wgslFn(
  'tuftCornerAt',
  [TUFT_CORNER_WGSL, BLADE_CURVE_WGSL],
  `fn tuftCornerAt(i:u32,curve:BladeCurve,side:vec2f,wide:f32)->TuftCorner{
 let t=f32(i/2u)*0.5;
 let u=f32(i&1u);
 let point=curve.p1*(2.0*(1.0-t)*t)+curve.p2*(t*t);
 return TuftCorner(point+vec3f(side.x,0.0,side.y)*((u-0.5)*wide),vec2f(u,t));
}`,
)

/** The width a blade `width` metres wide is drawn at a depth `depth`, `face` the share of its
 *  width seen across the ray (`bladeSeenFace`): its own, or `minPixels` across the ray at least —
 *  the seeding kept a blade seen thinner by the chance of its width seen (`bladeRange`), so its
 *  coverage stays. TypeScript twin: `bladeDrawnWidth`.
 *  @internal */
export const bladeDrawnWidthWgsl = wgslFn(
  'bladeDrawnWidth',
  [DRAW_UNIFORM_WGSL],
  `fn bladeDrawnWidth(width:f32,face:f32,depth:f32)->f32{return max(width,draw.minPixels*depth/(draw.focal*max(face,0.01)));}`,
)

/** The width across the ray, in metres, of a tuft's silhouettes, each a blade `width` wide seen by
 *  `face` (`bladeSeenFace`) at a depth `depth`: what the raster covers across the ray of a blade it
 *  draws, `bladeDrawnWidth · face` — its width seen, or `minPixels` —, so a tuft of `BLADE_TUFT`
 *  covers what its blades would, a variety wide or narrow, face on or by its edge. TypeScript twin:
 *  `tuftBladeWide`.
 *  @internal */
export const tuftBladeWideWgsl = wgslFn(
  'tuftBladeWide',
  [DRAW_UNIFORM_WGSL],
  `fn tuftBladeWide(width:f32,face:f32,depth:f32)->f32{return max(width*face,draw.minPixels*depth/draw.focal);}`,
)

/**
 * The share of a tuft's pixel its blades cover, at `uv` on the card, the pixel `du` of the card's
 * width across: blade `k` stands at `centres[k]` across, leaning by `leans[k]` at the top, `share`
 * of the card's width at its root, narrowing to its tip as a blade does, `1 − v^p` (`tipTaper`);
 * the pixel's row `[u − du/2, u + du/2]` overlaps each over a length, their sum over `du` the share
 * covered — the blades box filtered across the pixel, so a card whose blades are far under a pixel
 * covers on average what they would: over the card, `BLADE_TUFT · share · p / (p + 1)` of it, the
 * blades' leaf area. 1 at most. TypeScript twin: `tuftAlpha`.
 *  @internal */
export const tuftAlphaWgsl = wgslFn(
  'tuftAlpha',
  [DRAW_UNIFORM_WGSL],
  `fn tuftAlpha(uv:vec2f,du:f32,share:f32,centres:vec4f,leans:vec4f)->f32{
 let v=saturate(uv.y);
 let half=0.5*share*(1.0-pow(v,mix(4.0,1.0,draw.tipTaper)));
 let c=centres+leans*v;
 let lo=max(vec4f(uv.x-0.5*du),c-half);
 let hi=min(vec4f(uv.x+0.5*du),c+half);
 return saturate(dot(max(hi-lo,vec4f(0.0)),vec4f(1.0))/du);
}`,
)

/** What a blade's pixel writes: the base colour and metalness, the normal and roughness, the
 *  surface flags, the thin transmission and opacity, and its reprojection vector (`bladeVector`, 0
 *  where its blade stood). */
const BLADE_OUT_WGSL = wgslStruct(
  'BladeOut',
  [],
  `struct BladeOut{@location(0) base:vec4f,@location(1) normal:vec4f,@location(2) flags:u32,@location(3) thin:vec4f,@location(4) vector:u32}`,
)

/**
 * Whether the pixel `pixel` of a blade the share `gone` of which is not yet drawn is cut: where the
 * image's blue noise there falls under that share (`blueNoiseScalar`), so the blade covers
 * `1 − gone` of its pixels; one gone whole cut everywhere. The noise walks by the view's image
 * number (`graphFrame.frame`) only where a temporal pass averages it (the graph frame's `eye.w` 2,
 * as `maskNoise` reads it); bound but not averaged (1), it holds still, a pattern that does not
 * shimmer; where no noise is bound (0), the blade is cut whole from half gone. TypeScript twin:
 * `bladeDitherCut`.
 *  @internal */
export const bladeDitherCutWgsl = wgslFn(
  'bladeDitherCut',
  [graphFrameWgsl(BLADE_DRAW_BINDINGS.frame), blueNoiseWgsl(0, BLADE_DRAW_BINDINGS.noise, true)],
  `fn bladeDitherCut(pixel:vec2f,gone:f32)->bool{
 if(graphFrame.eye.w==0.0){return gone>=0.5;}
 let frame=select(0u,graphFrame.frame,graphFrame.eye.w>=1.5);
 return gone>=1.0||blueNoiseScalar(vec2u(pixel),frame)<gone;
}`,
)

/** The world's wind, read at group 0 (`Wind`). */
const WIND_UNIFORM_WGSL = wgslBlock(
  'BLADE_WIND_UNIFORM',
  [WIND_WGSL],
  `@group(0) @binding(${BLADE_DRAW_BINDINGS.wind}) var<uniform> wind:Wind;`,
)

/** The records the seeding placed, read at group 0. */
const RECORDS_WGSL = wgslBlock(
  'BLADE_DRAW_RECORDS',
  [BLADE_RECORD_WGSL],
  `@group(0) @binding(${BLADE_DRAW_BINDINGS.records}) var<storage,read> bladeRecords:array<BladeRecord>;`,
)

/**
 * The raster's program: `bladeVertex` and `bladeFragment`, or `bladeFragmentDithered` for the
 * fifth range (`BLADE_DITHER_RANGE`), its pixels cut (`bladeDitherCut`). Two overrides choose a
 * draw's range: its records from its first on (`bladeRangeBase`: `draw.ranges[BLADE_RANGE]`, the
 * one-triangle range's from 0, the fifth's from `draw.ranges[3]`) — the sixth's
 * (`BLADE_TOP_RANGE`) from the nearest's room's top down —, its blades of `BLADE_ROWS` pairs;
 * the fifth range's tint's top byte holds the share of its blade not yet drawn, handed apart
 * (`gone`), and its colour's toward the ground's by the thinning, fifteenths each (`bladeTint`).
 */
export const BLADE_DRAW_WGSL = wgslProgram(
  `override BLADE_RANGE:u32=0u;
override BLADE_ROWS:u32=6u;
// A record's blade as bladeVertex and tuftVertex both read it: its root by the eye, the ground's
// normal and the layer's weight (bladeGroundOf), its look, jitter and push, its spine now and its tilts at the image before, the way to the
// eye on the ground and its level (bladeToEye: the seeding's frame too), its depth, how far it is
// (bladeFar) and the share of its width seen across the ray (bladeSeenFace), as the seeding read it;
// the way to the eye along its ground, which its faces turn toward as it fades (canopyToward).
struct BladeRoot{rel:vec3f,groundN:vec3f,toward:vec3f,weight:f32,look:BladeLook,u:f32,push:vec2f,curve:BladeCurve,tiltBefore:vec4f,moves:bool,eye:vec3f,toEye:vec2f,depth:f32,far:f32,face:f32}
fn bladeRootOf(r:BladeRecord)->BladeRoot{
 let d=vec3f(r.rootX,r.ground,r.rootZ)-draw.eyeLocal;
 let rel=draw.axisX.xyz*d.x+draw.axisY.xyz*d.y+draw.axisZ.xyz*d.z;
 let ground=bladeGroundOf(r.normalWeight);
 let groundN=normalize(draw.normalX.xyz*ground.x+draw.normalY.xyz*ground.y+draw.normalZ.xyz*ground.z);
 let world=draw.eyeWorld.xz+rel.xz;
 let look=bladeLook(r.packed);
 let u=bladeJitter(vec2f(r.rootX,r.rootZ));
 let facing=vec2f(-sin(look.yaw),cos(look.yaw));
 let push=pushBend(pushAt(world),draw.trample);
 let tilt=bladeTilt(facing,windAt(world,wind.now),push,u);
 let tiltBefore=bladeTiltThen(facing,world,u,tilt);
 let eye=bladeToEye(rel);
 let depth=max(dot(rel,draw.forward),draw.near);
 let far=bladeFar(look.width*draw.focal/depth);
 return BladeRoot(rel,groundN,canopyToward(groundN,normalize(-rel)),ground.w,look,u,push,bladeCurve(look.height,tilt),tiltBefore,any(tiltBefore!=tilt),eye,eye.xy,depth,far,bladeSeenFace(look.yaw,eye,far));
}
@vertex fn bladeVertex(@builtin(vertex_index) i:u32,@builtin(instance_index) n:u32)->BladeVary{
 var at=draw.ranges[min(BLADE_RANGE,${BLADE_ONE_TRIANGLE_RANGE}u)]+n;
 if(BLADE_RANGE==${BLADE_ONE_TRIANGLE_RANGE}u){at=n;}
 if(BLADE_RANGE==${BLADE_TOP_RANGE}u){at=draw.ranges[1]-1u-n;}
 let r=bladeRecords[at];
 let b=bladeRootOf(r);
 let rel=b.rel;
 let look=b.look;
 let u=b.u;
 let toEye=b.toEye;
 let depth=b.depth;
 let far=b.far;
 let twist=draw.twist*3.141592653589793*select(-1.0,1.0,u>=0.5);
 let turn=mix(0.2,0.8,far);
 let width=bladeDrawnWidth(look.width,b.face,depth);
 let v=bladeVertexAt(i,BLADE_ROWS,b.curve,look.yaw,toEye,turn,twist,width);
 var before=v.offset;
 if(b.moves){before=bladeVertexAt(i,BLADE_ROWS,bladeCurve(look.height,b.tiltBefore),look.yaw,toEye,turn,twist,width).offset;}
 var tint=bladeTintOf(r.tint);
 var gone=0.0;
 if(BLADE_RANGE==${BLADE_DITHER_RANGE}u){let top=r.tint>>24u;gone=f32(top>>4u)/15.0;tint.a=f32(top&15u)/15.0;}
 var out:BladeVary;
 out.position=draw.worldToClip*vec4f(rel+v.offset,1.0);
 out.colour=bladeColour(look,tint,v.t,bladeShade(v.t,b.push,b.weight));
 out.normal=v.normal;
 out.ground=b.groundN;
 out.blend=far*BLADE_NORMAL_FAR;
 out.fade=tint.a;
 out.toward=b.toward;
 out.now=draw.viewToClip*vec4f(rel+v.offset,1.0);
 out.before=draw.beforeToClip*vec4f(rel+before,1.0);
 out.moves=select(0u,1u,b.moves);
 out.gone=gone;
 out.rough=bladeRoughness(b.push);
 return out;
}
fn bladeOutOf(colour:vec3f,normal:vec3f,ground:vec3f,toward:vec3f,blend:f32,fade:f32,rough:f32,now:vec4f,before:vec4f,moves:u32,front:bool)->BladeOut{
 let face=normalize(select(-normal,normal,front));
 // A branch, not a select, which would measure the vector of a still blade too.
 var vector=0u;
 if(moves!=0u){vector=bladeVector(now,before);}
 return BladeOut(vec4f(colour,0.0),bladeLobe(face,ground,toward,blend,fade,rough),${BLADE_SURFACE_FLAGS}u,
  vec4f(colour*draw.transmission,draw.opacity),vector);
}
fn bladeSurface(vary:BladeVary,front:bool)->BladeOut{
 return bladeOutOf(vary.colour,vary.normal,vary.ground,vary.toward,vary.blend,vary.fade,vary.rough,vary.now,vary.before,vary.moves,front);
}
@fragment fn bladeFragment(vary:BladeVary,@builtin(front_facing) front:bool)->BladeOut{
 return bladeSurface(vary,front);
}
@fragment fn bladeFragmentDithered(vary:BladeVary,@builtin(front_facing) front:bool)->BladeOut{
 if(bladeDitherCut(vary.position.xy,vary.gone)){discard;}
 return bladeSurface(vary,front);
}
@vertex fn tuftVertex(@builtin(vertex_index) i:u32,@builtin(instance_index) n:u32)->TuftVary{
 let r=bladeRecords[n];
 // The blade's root, spine, wind and push (bladeRootOf), as bladeVertex reads them.
 let b=bladeRootOf(r);
 let rel=b.rel;
 let look=b.look;
 let toEye=b.toEye;
 let side=vec2f(toEye.y,-toEye.x);
 // Its blades as wide across the ray as the raster draws a kept blade (tuftBladeWide).
 let blade=tuftBladeWide(look.width,b.face,b.depth);
 let wide=max(${BLADE_TUFT_WIDE}*look.height,${2 * BLADE_TUFT}.0*blade);
 let c=tuftCornerAt(i,b.curve,side,wide);
 var before=c.offset;
 if(b.moves){before=tuftCornerAt(i,bladeCurve(look.height,b.tiltBefore),side,wide).offset;}
 let tint=bladeTintOf(r.tint);
 let shape=tuftShape(vec2f(r.rootX,r.rootZ));
 var out:TuftVary;
 out.position=draw.worldToClip*vec4f(rel+c.offset,1.0);
 out.colour=bladeColour(look,tint,c.uv.y,bladeShade(c.uv.y,b.push,b.weight));
 out.normal=vec3f(toEye.x,0.0,toEye.y);
 out.ground=b.groundN;
 out.blend=BLADE_NORMAL_FAR;
 out.fade=tint.a;
 out.toward=b.toward;
 out.now=draw.viewToClip*vec4f(rel+c.offset,1.0);
 out.before=draw.beforeToClip*vec4f(rel+before,1.0);
 out.moves=select(0u,1u,b.moves);
 out.uv=c.uv;
 out.share=blade/wide;
 out.centres=shape.centres;
 out.leans=shape.leans;
 out.rough=bladeRoughness(b.push);
 return out;
}
@fragment fn tuftFragment(vary:TuftVary,@builtin(front_facing) front:bool)->BladeOut{
 let du=max(fwidth(vary.uv.x),1e-5);
 let alpha=tuftAlpha(vary.uv,du,vary.share,vary.centres,vary.leans);
 if(bladeDitherCut(vary.position.xy,1.0-alpha)){discard;}
 return bladeOutOf(vary.colour,vary.normal,vary.ground,vary.toward,vary.blend,vary.fade,vary.rough,vary.now,vary.before,vary.moves,front);
}`,
  [
    DRAW_UNIFORM_WGSL,
    WIND_UNIFORM_WGSL,
    groundClipmapBindings(0, BLADE_DRAW_BINDINGS.ground),
    RECORDS_WGSL,
    pushFieldBindings(BLADE_PUSH_GROUP),
    CONSTS_WGSL,
    BLADE_VARY_WGSL,
    BLADE_OUT_WGSL,
    WIND_AT_WGSL,
    pushAtWgsl,
    pushPrevAtWgsl,
    pushBendWgsl,
    bladeLookWgsl,
    bladeGroundOfWgsl,
    bladeJitterWgsl,
    bladeTiltWgsl,
    bladeTiltBeforeWgsl,
    bladeTiltThenWgsl,
    bladeCurveWgsl,
    bladeFarWgsl,
    bladeAcrossWgsl,
    bladeToEyeWgsl,
    bladeSeenFaceWgsl,
    bladeVertexAtWgsl,
    bladeVectorWgsl,
    bladeTintOfWgsl,
    bladeOcclusionWgsl,
    bladeShadeWgsl,
    bladeRoughnessWgsl,
    bladeLobeWgsl,
    canopyTowardWgsl,
    bladeColourWgsl,
    bladeDitherCutWgsl,
    TUFT_VARY_WGSL,
    tuftShapeWgsl,
    tuftCornerAtWgsl,
    tuftAlphaWgsl,
    bladeDrawnWidthWgsl,
    tuftBladeWideWgsl,
  ],
)

/** @internal The pieces a test runs on the processor, with the uniform they read. */
export const BLADE_DRAW_PARTS_WGSL = [DRAW_UNIFORM_WGSL, CONSTS_WGSL] as const
