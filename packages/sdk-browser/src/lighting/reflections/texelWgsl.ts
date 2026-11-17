import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { HALF_MAX } from '../../../../math/src/wgsl/constants.ts'
import { lowHalf } from '../../../../math/src/wgsl/integer.ts'
import { REFLECTION_CONSTANTS_WGSL } from './constantsWgsl.ts'
import {
  REFLECTION_GROUP,
  REFLECTION_LINEAR_DEPTH_WGSL,
  reflectionBindingsWgsl,
  reflectionLightViewWgsl,
} from '../rays/view/viewLayout.ts'
import { luminance } from '../../../../math/src/wgsl/color.ts'
import { weightedTonemap } from '../../../../math/src/wgsl/youngHistory.ts'
import { slabPerspective } from '../../../../math/src/wgsl/projection.ts'

/**
 * THE TEXELS OF THE REFLECTIONS' TEXTURES (`grids.ts`), two words each. A texel holds the radiance of the lobe a pixel traces — its top layer's,
 * the clear coat's where it carries one, the base's elsewhere, one lobe a pixel, the sharpest it
 * shows — as three halves, `x` and the low half of `y`, held from zero to the halves' range (`texelWords`): a light, never negative, so
 * the blue half's sign bit (15 of `y`) is no part of it — `texelRadiance` reads the blue without it; the high
 * half of `y` differs by kind:
 *
 * - a FRESH texel, the trace's (`freshPack`) and the resolve's: the hit's distance as a half (bits
 *   0–14, held at `REFLECTION_DISTANCE_MAX`; a ray that met nothing is told at the longest ray) under a valid bit (15, the half's sign, a
 *   distance never negative), zero where the pixel casts or resolves nothing; in the blue half's sign bit, whether its light is that of
 *   a surface that moves by itself (`freshMoves`): the trace's where its ray took the lit image at a surface whose vector says so
 *   (`reflectionMover`, `rayLightWgsl.ts`), the meshes' fields stage's where its hit lies in the box of a placement that moved
 *   (`reflectionMoverHolds`, `moversWgsl.ts`), the resolve's where any texel it weighs for the pixel is — the light a pixel borrows from its
 *   neighbours' rays is theirs, not its own ray's, and the accumulation drops a history that reflected a mover where the mover's light
 *   left it (`temporalPixel`); in the red half's sign bit, a resolved pixel's alone, whether a ray it weighs went through a place a mover
 *   left this image (`resolvedLeft`, `reflectionThroughLeft`), which the accumulation reads round each pixel (`temporalLeftAround`); in the
 *   green half's sign bit, a resolved pixel's alone, whether its light is its own ray's alone (`resolvedOwn`, `resolveOwnRay`), which the
 *   accumulation and the last filter treat as a pixel of a block of one; a traced texel's ray
 *   beside it, in the layers of `REFLECTION_RAY_FORMAT`: the depth of the block's pixel the ray generation picked and the ray's direction and its cone angle
 *   (`surfaceRays`, `surfacesWgsl.ts`);
 * - a HISTORY texel, four words (`REFLECTION_HISTORY_FORMAT`), the temporal accumulation's
 *   (`historyPack`): the radiance's two words, the high half of `y` its surface's linear depth as a
 *   half — within 0.05 % of itself, under the history's distance threshold
 *   (`REFLECTION_HISTORY_DISTANCE`), zero where none, as the clear writes it: it carries the surface
 *   it was resolved on into the next image, whose depth no longer holds it —, `z` the second moment of
 *   its luminance in the denoiser's space (`historyMoment`, an `f32`'s bits), `w` how many images it averages, not
 *   rounded to a whole image, as a half in its low half (`historyCount`, the history's images at most, a settled mirror's up to the
 *   setting's for each turn of the noise, `temporalRestImages`: within a sixteenth of an image at 96) — the half's sign bit, a count
 *   never negative, whether what it reflected moved by itself (`historyMover`: its hit followed on the screen, `temporalHitMotion`, or a
 *   texel its resolve weighed, `freshMoves`, or the history it kept was told so: the mark lasts while the history does) —, and in its high half how many images in a row it stood settled (`historySettled`,
 *   `temporalPixel`), held at 65535.
 *
 * THE DENOISER'S SPACE: every mean of radiance — the resolve's, the accumulation's, the last pass's — is
 * taken on `reflectionDenoised` radiance, c / (1 + L(c)·e / the tonemap range), L the
 * luminance and e the image's pre-exposure — the young history's tonemap (`weightedTonemap`) at that scale —, and turned back by
 * `reflectionLinear`: under the range a radiance is itself, past it it weighs as the
 * range, so one sample of a headlight in a lobe's tail is a bright sample, not a thousandfold one that
 * lights a block.
 *
 * THE LAW OF A HISTORY (`reflectionHistoryLaw`): the images a history of a lobe of roughness `rough` holds where it does not follow what a
 * mirror shows, the setting's — two lerped up to it by the roughness over `REFLECTION_MIRROR_ROUGHNESS` (`reflectionMaxFrames`) where its
 * pixel holds its own ray (`full`: its surface traces a ray a pixel, or its light is its own ray's, `resolvedOwn`). The accumulation's and
 * the last filters' one law: the roughness the lobe is traced with.
 *
 * THE FOOTPRINT OF A LOBE (`reflectionLobeFootprint`): the pixels a lobe of roughness `rough` spreads over on the screen where its ray met the
 * scene `hit` metres on, from a pixel `depth` deep: the hit's distance times the tangent of the lobe's half angle (`reflectionLobeTangent`)
 * over the size of a pixel where the reflection seems to lie, at the depth plus the hit's distance under a perspective, anywhere under an
 * orthographic projection. The last filter's radius (`bilateralFootprint`) and the marking of the blocks whose pixels cast their own rays
 * (`reflectionOwnWanted`) read it.
 */
export const REFLECTION_TEXEL_WGSL = wgslBlock(
  'REFLECTION_TEXEL_WGSL',
  [
    HALF_MAX,
    lowHalf,
    luminance,
    weightedTonemap,
    slabPerspective,
    REFLECTION_CONSTANTS_WGSL,
    REFLECTION_LINEAR_DEPTH_WGSL,
    reflectionBindingsWgsl(REFLECTION_GROUP),
    reflectionLightViewWgsl(REFLECTION_GROUP),
  ],
  `/** The bit of \`y\` that tells a fresh texel's light is a mover's (\`freshMoves\`): the blue half's sign, which no light sets. */
const REFLECTION_FRESH_MOVER:u32=0x8000u;
/** The bit of \`x\` that tells a resolved pixel weighed a ray that went through a place a mover left (\`resolvedLeft\`): the red half's sign. */
const REFLECTION_RESOLVED_LEFT:u32=0x8000u;
/** The bit of \`x\` that tells a resolved pixel's light is its own ray's alone (\`resolvedOwn\`): the green half's sign. */
const REFLECTION_RESOLVED_OWN:u32=0x80000000u;
fn texelRadiance(t:vec2u)->vec3f{return vec3f(unpack2x16float(t.x&~(REFLECTION_RESOLVED_LEFT|REFLECTION_RESOLVED_OWN)),unpack2x16float(t.y&~REFLECTION_FRESH_MOVER).x);}
/** A texel's words: the radiance \`r\`, held from zero to the halves' range, the red's, the green's and the blue's sign bits clear whatever
 *  zero the hold gives, and the high half \`high\`. */
fn texelWords(r:vec3f,high:u32)->vec4u{
 let c=clamp(r,vec3f(0.0),vec3f(HALF_MAX));
 return vec4u(pack2x16float(c.xy)&~(REFLECTION_RESOLVED_LEFT|REFLECTION_RESOLVED_OWN),(lowHalf(pack2x16float(vec2f(c.z,0.0)))&~REFLECTION_FRESH_MOVER)|(high<<16u),0u,0u);
}
fn resolvedLeft(t:vec2u)->bool{return (t.x&REFLECTION_RESOLVED_LEFT)!=0u;}
fn resolvedOwn(t:vec2u)->bool{return (t.x&REFLECTION_RESOLVED_OWN)!=0u;}
fn texelHalf(x:f32)->u32{return lowHalf(pack2x16float(vec2f(min(x,HALF_MAX),0.0)));}
fn texelHalfOf(w:u32)->f32{return unpack2x16float(lowHalf(w)).x;}
const REFLECTION_FRESH_VALID:u32=0x8000u;
/** A fresh texel: its light \`r\`, its hit \`hit\` metres on, whether that light is a mover's (\`moves\`). */
fn freshPack(r:vec3f,hit:f32,moves:bool)->vec4u{
 let w=texelWords(r,texelHalf(min(hit,REFLECTION_DISTANCE_MAX))|REFLECTION_FRESH_VALID);
 return vec4u(w.x,w.y|select(0u,REFLECTION_FRESH_MOVER,moves),0u,0u);
}
fn freshValid(t:vec2u)->bool{return ((t.y>>16u)&REFLECTION_FRESH_VALID)!=0u;}
fn freshMoves(t:vec2u)->bool{return (t.y&REFLECTION_FRESH_MOVER)!=0u;}
fn freshHit(t:vec2u)->f32{return texelHalfOf((t.y>>16u)&0x7fffu);}
fn historyPack(r:vec3f,depth:f32,moment:f32,count:f32,mover:bool,settled:u32)->vec4u{
 let w=texelWords(r,texelHalf(depth));
 return vec4u(w.xy,bitcast<u32>(moment),(texelHalf(count)&0x7fffu)|select(0u,0x8000u,mover)|(min(settled,0xffffu)<<16u));
}
/** Whether a history texel holds one: a surface's depth, never zero; a fresh history counts no image
 *  yet, and holds. */
fn historyValid(t:vec4u)->bool{return (t.y>>16u)!=0u;}
fn historyDepth(t:vec4u)->f32{return unpack2x16float(t.y>>16u).x;}
fn historyMoment(t:vec4u)->f32{return bitcast<f32>(t.z);}
fn historyCount(t:vec4u)->f32{return texelHalfOf(t.w&0x7fffu);}
fn historyMover(t:vec4u)->bool{return (t.w&0x8000u)!=0u;}
fn historySettled(t:vec4u)->u32{return t.w>>16u;}
fn reflectionToneScale()->f32{return select(0.0,view.preExposure.x/reflectionView.denoise.w,reflectionView.denoise.w>0.0);}
fn reflectionDenoised(c:vec3f)->vec3f{return weightedTonemap(c,reflectionToneScale());}
/** A radiance \`d\` of the denoiser's space turned back, the space holding no luminance past \`most\`, the brightest its rays bring
 *  back: a radiance of \`most\` lies at t = most·s / (1 + most·s) of the space's pole (s the tone scale), and a value at or past it — a
 *  resample's lobes may overshoot the brightest texel they weigh — turns back to a luminance of \`most\` exactly, its colour kept, never
 *  divided by the pole: the bound holds by construction, whatever reads it. */
fn reflectionLinearUnder(d:vec3f,most:f32)->vec3f{
 let s=reflectionToneScale();
 let t=luminance(d)*s;
 let top=most*s/(1.0+most*s);
 let k=select(1.0,top/t,t>top);
 return d*k/(1.0-t*k);
}
/** A radiance of the reflections' denoiser turned back under the ceiling of their rays (\`ReflectionView.light.x\`, \`reflectionClampRay\`). */
fn reflectionLinear(d:vec3f)->vec3f{return reflectionLinearUnder(d,reflectionView.light.x);}
/** The images a history of a lobe of roughness \`rough\` holds at most where it does not follow what a mirror shows (\`temporalMostImages\`):
 *  the setting's \`frames\`, lerped down to two as the roughness falls under \`REFLECTION_MIRROR_ROUGHNESS\` — never past the setting's: a
 *  setting of one image holds one. */
fn reflectionMaxFrames(frames:f32,rough:f32)->f32{return mix(min(2.0,frames),frames,saturate(rough/REFLECTION_MIRROR_ROUGHNESS));}
fn reflectionHistoryLaw(rough:f32,full:bool)->f32{
 let most=reflectionView.denoise.x;
 return select(most,reflectionMaxFrames(most,rough),full);
}
/** The tangent of the half angle of a lobe of roughness \`r\`: the reference's angle that holds three quarters of the lobe's energy,
 *  r² · 0.75 / 0.25. */
fn reflectionLobeTangent(r:f32)->f32{return 3.0*r*r;}
/** The pixels a lobe of roughness \`rough\` spreads over where its ray met the scene \`hit\` metres on from a pixel \`depth\` deep (the file's
 *  THE FOOTPRINT OF A LOBE). */
fn reflectionLobeFootprint(rough:f32,depth:f32,hit:f32)->f32{
 let perspective=slabPerspective(reflectionView.slab);
 return hit*reflectionLobeTangent(rough)/(reflectionView.slab.x*select(1.0,depth+hit,perspective));
}
/** The radius, in pixels, of the disc of neighbours whose rays the resolve reads for a pixel of a lobe of roughness \`rough\`
 *  (\`resolvePixel\`): past a mirror, the blocks' mean side times the setting's radius, widening with the roughness up to an eighth of one,
 *  where the reconstruction runs and the disc is wider than a block's longer side; none elsewhere. */
fn reflectionReuseRadius(rough:f32)->f32{
 if(!(rough>REFLECTION_MIRROR_ROUGHNESS)||!reflectionDone(REFLECTION_RECONSTRUCTION)){return 0.0;}
 let block=vec2f(reflectionBlock());
 let radius=0.5*(block.x+block.y)*reflectionView.spread.x*saturate(rough*8.0);
 return select(0.0,radius,radius>max(block.x,block.y));
}`,
)
