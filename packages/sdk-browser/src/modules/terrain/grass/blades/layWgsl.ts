import { TAU } from '../../../../../../math/src/constants.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock, wgslFn } from '../../../../../../math/src/wgsl/decl.ts'
import { pixelToNdc, unprojectPoint } from '../../../../../../math/src/wgsl/projection.ts'
import { rand4dPcg32 } from '../../../../../../math/src/wgsl/sampling.ts'
import { fieldLayout, vec4Array } from '../../../../gpu/core/fieldLayout.ts'
import { madeOnce } from '../../../../gpu/core/madeOnce.ts'
import { FULLSCREEN_VERTEX } from '../../../../gpu/shader/fullscreenTriangle.ts'
import { BLADE_OCCLUSION_FLOOR, BLADE_OCCLUSION_K } from './bladeWgsl.ts'
import { groundAtWgsl, groundClipmapBindings } from './groundClipmapWgsl.ts'
import { pushAtWgsl, pushBendWgsl, pushFieldBindings } from './pushWgsl.ts'
import {
  FIRST_PERSON_SURFACE_FLAG,
  NO_MARKS_SURFACE_FLAG,
} from '../../../../materials/surface/surfaceModel.ts'
import { SURFACE_MODEL_MASK } from '../../../../materials/surface/surfaceModelWord.ts'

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
 * (`layPass.ts`). Its roughness goes toward the laid grass's by `f · b`: its blades' widened by
 * the slopes of a mat laid flat (`bladeRoughness` at a full lie), as a laid blade's is — leaves
 * pressed down cross and curl over one another, a rougher surface than the blades', never a
 * smoother one, which mirrored a low sun. Where no push is held, or
 * the variety grows none, the pixel is left as the resolve wrote it, bit for bit.
 *
 * Laid, the fine grass shows its blades (`grassLaidBlade`): streaks a blade wide and a blade long
 * along the push, in tufts of `LAY_TUFT` blades, each of a tone of its own as a blade is
 * (`colorVariation`, `bladeColour`), lit brighter along its middle than at its edges (its sheen);
 * at the push's rim a tuft lies only where the bend passes its own threshold, so the wake's edge
 * is ragged, never a line — the tufts lying, on average, by the bend itself. All of it hashed from
 * the point's place on the terrain, the push's direction and nothing else — no texture read, the
 * same wherever the eye stands and at every jitter — and, where a pixel spans more than half a
 * blade (or a tuft), faded to its mean, so no pattern finer than two pixels is left for the
 * temporal filter to flicker on. Its mean is the even laid grass's.
 *
 * Each pixel reads the scene's depth and flags and finds the opaque surface's point, as the tyre
 * marks do (`pixelToNdc`, `unprojectPoint`), the push at it (`pushAt`) and the ground under it in
 * the terrain's clipmap (`groundAt`), the point taken only on a drawn surface no body carries — as
 * the marks lay on none (`NO_MARKS_SURFACE_FLAG`), nor on what the camera's owner holds — and
 * where it lies on that ground within `LAY_SLACK`, the pixel's span and what the terrain's
 * material declares it moves its drawn surface by (`grassLayReach`, `grassLaysOn`): the walker's
 * feet, a plank or a stone on the meadow are never laid — on a terrain whose material moves its
 * surface, never one standing past what it declares.
 */

/** The bindings of the pass's group 0: its uniform, the scene's depth and surface flags, the
 *  clipmap (three). Group 1 is the push field's (`pushFieldBindings`). */
export const GRASS_LAY_BINDINGS = { lay: 0, depth: 1, flags: 2, ground: 3 } as const
/** The push field's group. */
const LAY_PUSH_GROUP = 1
/** The pass's entry points. */
export const GRASS_LAY_ENTRY = 'grassLay'
/** Where along a laid blade its colour is taken: the whole blade seen flat, its mean. */
export const LAID_HEIGHT = 0.5
/** The side of the square tiles of the terrain the eye is taken into, its local metres: the eye's
 *  place in its tile under `LAY_TILE` and the tile's index whole, so a point is found from the
 *  eye's tile's corner, metres from it, with no float32 sum of kilometres (blades of 6 mm, 7 km
 *  out, would be drawn in eighths of a blade). What the tile's corner adds to the streaks, the CPU
 *  counts exactly (`GRASS_LAY.cutWhole`, `writeLayCuts`): the streaks run on from tile to tile,
 *  the same blades from every eye, and those about the terrain's origin are its own. */
export const LAY_TILE = 64
/** Blades a tuft of laid grass holds across: the coarser streaks, seen farther than a blade. */
export const LAY_TUFT = 4
/** Directions of the push the streaks are drawn along, a turn: a push between two is drawn as
 *  the two crossfaded, each within a step (2.8°) of it — near enough that a step a tenth of a
 *  blade long along the push stays, mostly, on the blade of either. */
export const LAY_ANGLES = 128
/** The `LAY_ANGLES` directions the streaks are drawn along, `(cos, sin)` of `k · τ / LAY_ANGLES`
 *  as float32 words, written once: the shader reads them as its constant `GRASS_LAY_DIRECTION`
 *  (`grassLaidStreak`) and the CPU counts the cuts from them (`writeLayCuts`), so the columns a
 *  tile's corner adds and those a point adds from it are cut along the same line to the bit. A
 *  device's own `cos` and `sin` (2⁻¹¹ off, and only within ±π) would turn the streaks by enough to
 *  shift them some blades across the 64 m from the corner, and the pattern would jump where the eye
 *  crosses a tile's line. */
export const LAY_DIRECTIONS = /* @__PURE__ */ (() => {
  const out = new Float32Array(2 * LAY_ANGLES)
  for (let k = 0; k < LAY_ANGLES; k++) {
    const a = (k * TAU) / LAY_ANGLES
    out[2 * k] = Math.cos(a)
    out[2 * k + 1] = Math.sin(a)
  }
  return out
})()
/** How much brighter a laid blade's middle is than its mean, its edges `DIM` of it: the profile
 *  `1 − s²` across it averages ⅔, so `DIM + SHEEN · ⅔ = 1`. */
const SHEEN = 0.45
const DIM = 1 - (SHEEN * 2) / 3
/** Half the share of the bend over which a tuft lies at the rim: a tuft lies about its own
 *  threshold, spread evenly over the whole bend, from `RAGGED` below it to `RAGGED` above — less
 *  where the bend is nearer 0 or 1 than that —, the same way either side, so the tufts lie on
 *  average by the bend itself, as a pixel wider than a tuft sees it. */
const RAGGED = 0.2
/** The least sine a pixel's span on the ground is divided by: at grazing sight it spans this
 *  many times its width at most, so the streaks fade there long before they would alias. */
const GRAZING = 0.05
/** The least width and length a laid blade's streaks are drawn at, metres: a blade of none draws
 *  no streak (its mean alone), and no division by it is ever by 0. */
export const LAY_LEAST = 1e-6
/** Round 2³² over the golden ratio: a column's index times it, wrapped to 32 bits, is the share
 *  its cuts are staggered by — the fraction of the index over the golden ratio, exact for every
 *  index the column's whole count wraps to. */
const GOLDEN_WORD = 0x9e3779b9
/** How far off the ground's height, in metres of the world, a surface is still the ground laid (and
 *  the pixel's span on the ground, and the material's declared reach, beside: `grassLayReach`):
 *  the clipmap's triangles against the terrain's drawn ones, never a plank's thickness. */
export const LAY_SLACK = 0.03
/** The most share of the ground the fine grass hides: its depth stays finite. */
const FINE_MOST = 1 - 1e-6

/** The pass's uniform: from the image's clip space to the world relative to the eye
 *  (`clipToEye`, the opaque raster's projection inverted, its jitter in it); the terrain's inverse
 *  axes (`toLocalX`…, the columns of its matrix's inverse linear part); the eye in the terrain's
 *  local metres — its x and z in its tile (`LAY_TILE`), the tile's index in `eyeTile.xy` — and in
 *  the world; the drawn size; the laid colour (`a`, then `b`); the wake
 *  (`bladeTrample`); the cover — `groundCover`, the leaf area, the weights it grows at —; the laid
 *  blades — their mean width and length in the terrain's metres, `colorVariation`
 *  (`grassLaidBlade`) —; how far off the ground a surface is still the ground — `LAY_SLACK` in the
 *  terrain's metres up, and the most its material moves its drawn surface, in its metres
 *  (`layDrawnReach`, `grassLayReach`) —; then, for each
 *  of the `LAY_ANGLES` directions, the columns across a blade (`x`), across a tuft (`y`) and the
 *  blades along (`z`) the eye's tile's corner lies on (`writeLayCuts`): their whole count, wrapped
 *  to 32 bits as the shader's signed sums wrap (`cutWhole`), and its fraction (`cutPart`). */
export const GRASS_LAY = fieldLayout('GrassLay', [
  ['clipToEye', 'mat4x4f'],
  ['toLocalX', 'vec4f'],
  ['toLocalY', 'vec4f'],
  ['toLocalZ', 'vec4f'],
  ['eyeLocal', 'vec4f'],
  ['eyeTile', 'vec4f'],
  ['eyeWorld', 'vec4f'],
  ['viewport', 'vec4f'],
  ['colour', 'vec4f'],
  ['trample', 'vec4f'],
  ['cover', 'vec4f'],
  ['blade', 'vec4f'],
  ['ground', 'vec4f'],
  ['cutWhole', { wgsl: `array<vec4i,${LAY_ANGLES}>`, words: 4 * LAY_ANGLES, align: 4 }],
  ['cutPart', vec4Array(LAY_ANGLES)],
] as const)

/** The pass's uniform, `lay`: the laid blades read their direction's cuts in it
 *  (`grassLaidBlade`). */
const LAY_UNIFORM = wgslBlock(
  'GRASS_LAY_UNIFORM',
  [],
  `${GRASS_LAY.wgsl}
@group(0) @binding(${GRASS_LAY_BINDINGS.lay}) var<uniform> lay:GrassLay;`,
)

const CONSTS = wgslBlock(
  'GRASS_LAY_CONSTS',
  [],
  `const GRASS_LAY_K=${BLADE_OCCLUSION_K};
const GRASS_LAY_FLOOR=${BLADE_OCCLUSION_FLOOR};
const GRASS_LAY_FINE_MOST=${FINE_MOST};
const GRASS_LAY_TUFT=${LAY_TUFT}.0;
const GRASS_LAY_ANGLES=${LAY_ANGLES}.0;
const GRASS_LAY_SHEEN=${SHEEN};
const GRASS_LAY_DIM=${DIM};
const GRASS_LAY_RAGGED=${RAGGED};
const GRASS_LAY_GRAZING=${GRAZING};
const GRASS_LAY_LEAST=${LAY_LEAST};
const GRASS_LAY_TILE=${LAY_TILE}.0;`,
)

/** A float32 word written as its exact value, the shortest decimal its double reads back as: the
 *  device rounds it to that very float32, and a run in doubles (`shaderRun`) reads the same word,
 *  where nine digits (`wgslF32`) name it only once rounded to a float32. */
const exactWord = (word: number) => {
  const text = String(word)
  return /[.e]/.test(text) ? text : `${text}.0`
}
/** `LAY_DIRECTIONS`, the shader's constant table, each word written exactly (`exactWord`). */
const DIRECTIONS = wgslBlock(
  'GRASS_LAY_DIRECTIONS',
  [],
  `const GRASS_LAY_DIRECTION=array<vec2f,${LAY_ANGLES}>(${Array.from(
    { length: LAY_ANGLES },
    (_, k) =>
      `vec2f(${exactWord(LAY_DIRECTIONS[2 * k]!)},${exactWord(LAY_DIRECTIONS[2 * k + 1]!)})`,
  ).join(',')});`,
)

/**
 * The streak a laid blade (or tuft) of `size` — wide, long — draws at the point `q` (the terrain's
 * local metres from the eye's tile's corner, `LAY_TILE`), lying along the `m`-th of `LAY_ANGLES`
 * directions (`LAY_DIRECTIONS`, read from its table, never a device's `cos`): the columns across
 * it one blade wide, each cut along into blades one long, staggered by the golden ratio column to
 * column (`GOLDEN_WORD`). `whole` and `part` are what the corner adds
 * to the columns and to the cuts (`GRASS_LAY.cutWhole`, `cutPart`): the count whole, wrapped as
 * the blades' indices are, and its fraction — so the indices a blade is hashed by are the
 * terrain's own, whatever tile the eye stands in, and never a float32 of kilometres over a blade.
 * `x` and `y` the blade's two hashed shares (its tone, its threshold to lie), `z` its profile
 * across, `1 − s²` from its edge (0) to its middle (1). `salt` tells blades from tufts.
 */
export const grassLaidStreakWgsl = wgslFn(
  'grassLaidStreak',
  [DIRECTIONS, rand4dPcg32],
  `fn grassLaidStreak(q:vec2f,m:i32,size:vec2f,whole:vec2i,part:vec2f,salt:i32)->vec3f{
 let d=GRASS_LAY_DIRECTION[m];
 let v=part.x+(q.y*d.x-q.x*d.y)/size.x;
 let i=whole.x+i32(floor(v));
 let u=whole.y+i32(floor(part.y+dot(q,d)/size.y+f32((bitcast<u32>(i)*${GOLDEN_WORD}u)>>8u)/16777216.0));
 let h=rand4dPcg32(vec4i(i,u,m,salt));
 let s=2.0*fract(v)-1.0;
 return vec3f(f32(h.x>>8u)/16777216.0,f32(h.y>>8u)/16777216.0,1.0-s*s);
}`,
)

/**
 * The fine grass laid at the point `rest` of the terrain (its local metres from the eye's tile's
 * corner, `LAY_TILE`) under a push of direction `dir` bending it by `b`, of blades `size` — their
 * mean width and length, `colorVariation`, the pixel's span on the ground in metres —: `x` the tone
 * of its blade and tuft (the variation, even on average), `y` its sheen (1 on average), `z` the
 * share its tuft lies by, from 0 to 1 about the tuft's threshold, `b` on average (`RAGGED`). Each
 * scale faded to its mean as the pixel spans from half of it to all of it, and wholly where the
 * blades have no width or no length; the two directions about `dir` crossfaded (`LAY_ANGLES`),
 * each with what the corner adds to its streaks (`lay.cutWhole`, `lay.cutPart`).
 */
export const grassLaidBladeWgsl = wgslFn(
  'grassLaidBlade',
  [CONSTS, LAY_UNIFORM, grassLaidStreakWgsl],
  `fn grassLaidBlade(rest:vec2f,dir:vec2f,size:vec4f,b:f32)->vec4f{
 let a=atan2(dir.y,dir.x)*(GRASS_LAY_ANGLES/6.283185307179586);
 let k=floor(a);
 let one=max(size.xy,vec2f(GRASS_LAY_LEAST));
 let tuft=vec2f(one.x*GRASS_LAY_TUFT,one.y);
 let some=size.x>0.0&&size.y>0.0;
 let eb=select(0.0,saturate(2.0-2.0*size.w/one.x),some);
 let et=select(0.0,saturate(2.0-2.0*size.w/tuft.x),some);
 var seen:array<vec4f,2>;
 for(var n=0;n<2;n++){
  let m=(i32(k)+n)&${LAY_ANGLES - 1};
  let whole=lay.cutWhole[m];
  let part=lay.cutPart[m];
  let blade=grassLaidStreak(rest,m,one,whole.xz,part.xz,0);
  let clump=grassLaidStreak(rest,m,tuft,whole.yz,part.yz,1);
  let tone=size.z*(eb*(2.0*blade.x-1.0)+0.5*et*(2.0*clump.x-1.0));
  let sheen=mix(1.0,GRASS_LAY_DIM+GRASS_LAY_SHEEN*blade.z,eb)*mix(1.0,GRASS_LAY_DIM+GRASS_LAY_SHEEN*clump.z,et);
  let x=(b-clump.y)/max(2.0*min(GRASS_LAY_RAGGED,min(b,1.0-b)),GRASS_LAY_LEAST)+0.5;
  seen[n]=vec4f(tone,sheen,mix(b,smoothstep(0.0,1.0,x),et),0.0);
 }
 return seen[0]+(a-k)*(seen[1]-seen[0]);
}`,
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

/** The span on the ground of a pixel whose point lies `rel` from the eye and whose next pixel's
 *  lies `step` from it, the ground's unit normal there `n`, all in one frame — the terrain's
 *  metres, where the laid blades are drawn —: the step over the sine the eye sees the ground at,
 *  against the ground's own normal, never under `GRAZING`. */
export const grassLaySpanWgsl = wgslFn(
  'grassLaySpan',
  [CONSTS],
  `fn grassLaySpan(rel:vec3f,step:vec3f,n:vec3f)->f32{
 return length(step)/max(abs(dot(normalize(rel),n)),GRASS_LAY_GRAZING);
}`,
)

/** How far off the ground's height, in the terrain's metres, a surface is still the ground under
 *  `ground` — `LAY_SLACK`, then the most the terrain's material moves its drawn surface
 *  (`layDrawnReach`) — at a pixel of span `span` on a ground of unit normal `n`: the slack and the
 *  span, and the reach over the normal's up. A drawn point moved by `δ` off the clipmap's surface
 *  stands off its height there by `δ.y − ∇h · δ.xz`, at most `|δ| · √(1 + |∇h|²) = |δ| / n.y`
 *  (Cauchy–Schwarz), the slope never counted past `GRAZING`. */
export const grassLayReachWgsl = wgslFn(
  'grassLayReach',
  [CONSTS],
  `fn grassLayReach(ground:vec2f,span:f32,n:vec3f)->f32{
 return ground.x+span+ground.y/max(abs(n.y),GRASS_LAY_GRAZING);
}`,
)

/** Whether the fine grass is laid on a pixel of surface flags `flags` standing `off` above the
 *  ground under it: a surface drawn with a model that takes marks — no body that moves carries it, no
 *  blade — and is not what the camera's owner holds, within `reach` of the ground. */
export const grassLaysOnWgsl = wgslFn(
  'grassLaysOn',
  [],
  `fn grassLaysOn(flags:u32,off:f32,reach:f32)->bool{
 return (flags&${SURFACE_MODEL_MASK}u)!=0u&&(flags&${NO_MARKS_SURFACE_FLAG | FIRST_PERSON_SURFACE_FLAG}u)==0u&&abs(off)<=reach;
}`,
)

const SCENE = `@group(0) @binding(${GRASS_LAY_BINDINGS.depth}) var layDepth:texture_depth_2d;
@group(0) @binding(${GRASS_LAY_BINDINGS.flags}) var layFlags:texture_2d<u32>;
struct GrassLayOut{@location(0) base:vec4f,@location(1) rough:vec4f,}`

/** The fragment stage: the pixel's surface found, the push and the ground read there, the shares
 *  laid (`grassLayShares`), on the ground's own surface (`grassLaysOn`), drawn as the laid blades
 *  there (`grassLaidBlade`: the bend each lies by, its sheen, its tone `1 + v · (1.1, 1, 0.7)` as
 *  `bladeColour` tones a blade, `b` by its green) and handed to the blend — the colour `k · a` and `1 + k · b`, the roughness's share —; a pixel
 *  it lays nothing discarded. The pixel's span on the ground, in the terrain's metres as the
 *  blades are: the next pixel's point at its depth, over the sine the eye sees the ground at
 *  (`grassLaySpan`). */
const FRAGMENT = `@fragment fn ${GRASS_LAY_ENTRY}(@builtin(position) at:vec4f)->GrassLayOut{
 let z=textureLoad(layDepth,vec2i(at.xy),0);
 if(z<=0.0){discard;}
 let rel=unprojectPoint(lay.clipToEye,vec3f(pixelToNdc(at.xy,lay.viewport.xy),z));
 let push=pushAt(lay.eyeWorld.xz+rel.xz);
 if(!(dot(push,push)>0.0)){discard;}
 let toLocal=mat3x3f(lay.toLocalX.xyz,lay.toLocalY.xyz,lay.toLocalZ.xyz);
 let local=toLocal*rel;
 let rest=lay.eyeLocal.xyz+local;
 let p=vec3f(lay.eyeTile.x*GRASS_LAY_TILE+rest.x,rest.y,lay.eyeTile.y*GRASS_LAY_TILE+rest.z);
 let ground=groundAt(p.xz);
 if(ground.hole){discard;}
 let side=unprojectPoint(lay.clipToEye,vec3f(pixelToNdc(at.xy+vec2f(1.0,0.0),lay.viewport.xy),z));
 let span=grassLaySpan(local,toLocal*(side-rel),ground.normal);
 if(!grassLaysOn(textureLoad(layFlags,vec2i(at.xy),0).x,p.y-ground.height,grassLayReach(lay.ground.xy,span,ground.normal))){discard;}
 let k=grassLayShares(push,lay.trample,lay.cover,ground.weight);
 if(!(k.y>0.0)){discard;}
 let dir=(toLocal*vec3f(push.x,0.0,push.y)).xz;
 let b=min(length(pushBend(push,lay.trample)),1.0);
 let laid=grassLaidBlade(rest.xz,dir,vec4f(lay.blade.xyz,span),b);
 let r=laid.z/b;
 let c=k.x*r*laid.y;
 let tone=max(1.0+laid.x*vec3f(1.1,1.0,0.7),vec3f(0.0));
 return GrassLayOut(vec4f(c*lay.colour.rgb*tone,1.0+c*lay.colour.w*tone.g),vec4f(0.0,0.0,0.0,k.y*r));
}`

/** The pass's program, made on the first ask: the full-screen triangle and `grassLay`. */
export const grassLayWgsl = madeOnce(() =>
  wgslProgram(`${SCENE}\n${FRAGMENT}`, [
    FULLSCREEN_VERTEX,
    CONSTS,
    LAY_UNIFORM,
    groundClipmapBindings(0, GRASS_LAY_BINDINGS.ground),
    pushFieldBindings(LAY_PUSH_GROUP),
    pixelToNdc,
    unprojectPoint,
    pushAtWgsl,
    groundAtWgsl,
    grassLaySharesWgsl,
    grassLaidBladeWgsl,
    grassLaySpanWgsl,
    grassLayReachWgsl,
    grassLaysOnWgsl,
    pushBendWgsl,
  ]),
)
