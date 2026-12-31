import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { interleavedGradientNoise } from '../../../../math/src/wgsl/sampling.ts'
import { clipToFramebuffer } from '../../../../math/src/wgsl/projection.ts'
import { makeFinite3 } from '../../../../math/src/wgsl/integer.ts'
import { ATMOSPHERE_SLOT } from '../../../../sdk-core/src/scene/core/atmospherePack.ts'
import { FOG_MODE, FOG_SLOT } from '../../../../sdk-core/src/scene/core/fog.ts'
import { fogBlockOf } from '../fog/readWgsl.ts'
import { REFLECTION_CONSTANTS_WGSL } from './constantsWgsl.ts'
import { REFLECTION_TRACE_BINDINGS } from './trace/traceBindings.ts'
import { REFLECTION_CLAMP_WGSL } from './field.ts'
import { screenEdgeVignette } from '../../../../math/src/wgsl/projection.ts'
import {
  REFLECTION_DEPTH_BINDING,
  REFLECTION_LINEAR_DEPTH_WGSL,
  reflectionBindingsWgsl,
} from '../rays/view/viewLayout.ts'
import { hizDepthWgsl } from '../../visibility/hiz/gpu/pyramidTexture.ts'
import { reflectionPastWgsl } from './past.ts'
import { SKY_DIFFUSE_READ_WGSL } from '../atmosphere/skyReadWgsl.ts'
import { INVERSE_PI } from '../../../../math/src/wgsl/constants.ts'
import { ENVIRONMENT_IRRADIANCE_WGSL } from '../direct/environmentIrradianceWgsl.ts'

/** The height fog laid over a radiance seen along a vector from a ray's origin (`heightFogOver`), none where the scene's fog is not a height fog. */
const HEIGHT_FOG_OVER_WGSL = `fn heightFogOver(rgb:vec3f,start:vec3f,along:vec3f)->vec3f{
 if(directLights.fog[${FOG_SLOT.color}].w<${FOG_MODE.exponential - 0.5}){return rgb;}
 let over=heightFogAlong(along,start.y,directLights.atmosphere[${ATMOSPHERE_SLOT.planet}].x!=0.0);
 return rgb*over.a+over.rgb;
}`

/** The height fog laid over a radiance where the reflections' setting allows it (`reflectionFogged`). */
const REFLECTION_RAY_FOG_WGSL = `fn reflectionFogged(rgb:vec3f,start:vec3f,along:vec3f)->vec3f{
 if(!reflectionDone(REFLECTION_HEIGHT_FOG)){return rgb;}
 return heightFogOver(rgb,start,along);
}`

/**
 * THE HEIGHT FOG LAID OVER A RADIANCE (`heightFogOver`): the fog module's text and the read of the fog's own cubemap at `cubemap` and its `sampler` of group 0, over the height fog
 * alone — no fog spheres' code — lit by the sky light the program binds (`skyLightReadWgsl`). The program that lists it names the lights (`directLights`).
 */
export const heightFogOverWgsl = (cubemap: number, sampler: number) =>
  wgslBlock(
    `heightFogOverWgsl(${cubemap},${sampler})`,
    [
      REFLECTION_CONSTANTS_WGSL,
      fogBlockOf({ group: 0, cubemap, sampler, fogSphere: false, skyLight: true }),
    ],
    HEIGHT_FOG_OVER_WGSL,
  )

/**
 * THE HEIGHT FOG A RAY'S RADIANCE IS SEEN THROUGH (`reflectionFogged`): the fog module's text and the read of the fog's own cubemap at `cubemap`
 * and its `sampler` of group 0, over the height fog alone — no fog spheres' code — lit by the sky light that the reflection group binds (`skyLightReadWgsl`).
 * The program that lists it names the lights (`directLights`) and the reflection group.
 */
export const reflectionFogWgsl = (cubemap: number, sampler: number) =>
  wgslBlock(
    `reflectionFogWgsl(${cubemap},${sampler})`,
    [heightFogOverWgsl(cubemap, sampler)],
    REFLECTION_RAY_FOG_WGSL,
  )

/** The lit image a hit takes beside the cache's light (`reflectionHeld`), with the vignette weight that is its share of the hit's light
 *  (`reflectionHitVignette`), and the noise of the pixel the depth test is dithered by (`reflectionEdgeNoise`). */
const REFLECTION_RAY_HELD_WGSL = `/** Whether the light the ray's answer took from the lit image is that of a surface that moves by itself (\`reflectionMovesAt\`), which
 *  its fresh texel carries (\`freshPack\`): set by each read of the lit image a ray takes — a read that gives a light is taken, at its
 *  weight's share —, the last one taken being the answer's (\`reflectionLitHolds\`, \`reflectionSeenAnswer\`). One ray a thread: it
 *  starts each ray false. */
var<private> reflectionMover:bool=false;
/** Whether the light of a ray's answer, \`hit\` whether it met something, is a mover's (\`freshPack\`'s \`moves\`): the lit image it last
 *  took was (\`reflectionMover\`). The sky, the background and a light no lit image gave never are. */
fn reflectionAnswerMoves(hit:bool)->bool{return hit&&reflectionMover;}
/** The draw of the pixel \`coord\`: what shares a transition out between neighbours, so that no seam shows where one ends. It turns with
 *  \`ReflectionView.temporal.y\`, which stands still where nothing averages the image. */
fn reflectionPixelNoise(coord:vec2u)->f32{
 return interleavedGradientNoise(vec2f(coord)+vec2f(0.5),f32(reflectionView.temporal.y));
}
/** That draw against which a hit is taken or left whole, near the image's border or at the edge of the held thickness: the accumulation
 *  averages it. The middle of it on a layer whose rays nothing averages, where it would show as grain (\`REFLECTION_TEMPORAL\`: the
 *  water's, its denoising off). */
fn reflectionEdgeNoise(coord:vec2u)->f32{
 if(!reflectionDone(REFLECTION_TEMPORAL)){return 0.5;}
 return reflectionPixelNoise(coord);
}
/** The last lit image at texel, one point of its level 0, in the units of a ray's radiance: a channel that is not finite or is negative reads as black. */
fn reflectionLitAt(texel:vec2i)->vec3f{
 return max(makeFinite3(textureLoad(reflectionImage,texel,0).rgb),vec3f(0.0))*reflectionView.radiance.w;
}
fn reflectionHitVignette(S:vec2f,Q:vec2f)->f32{
 return min(screenEdgeVignette(S/view.viewport.xy*2.0-1.0),screenEdgeVignette(Q/reflectionView.radiance.xy*2.0-1.0));
}
fn reflectionHeld(at:vec3f,N:vec3f,noise:f32)->vec4f{
 if(!reflectionDone(REFLECTION_SCENE_COLOR)){return vec4f(0.0);}
 return reflectionLitHolds(at,N,noise);
}
/** Whether the opaque surfaces of the screen show the point at, its face N, this image (shown), and past the fade of its borders (whole); where it falls there and the depth under it. */
struct ReflectionOnScreen{S:vec3f,z:f32,shown:bool,whole:bool,}
fn reflectionOnScreen(at:vec3f,N:vec3f)->ReflectionOnScreen{
 var on=ReflectionOnScreen(vec3f(0.0),0.0,false,false);
 let size=view.viewport.xy;
 if(reflectionView.traced.x==0u){return on;}
 let clip=reflectionView.viewProj*vec4f(at,1.0);
 if(clip.w<=0.0){return on;}
 let S=clipToFramebuffer(clip,size);
 if(any(S.xy<vec2f(0.0))||any(S.xy>=size)){return on;}
 let cell=vec2i(S.xy);
 on.S=S;
 on.z=hizOpaqueDepth(cell);
 let depth=surfaceLinearDepth(worldAt(vec2f(cell)+vec2f(0.5),on.z));
 on.shown=abs(reflectionLinearDepth(clip)-depth)<reflectionView.light.y*max(depth,0.00001)&&dot(viewToEye(at),N)>=reflectionView.light.z;
 on.whole=on.shown&&screenEdgeVignette(S.xy/size*2.0-1.0)>=1.0;
 return on;
}
fn reflectionLitHolds(at:vec3f,N:vec3f,noise:f32)->vec4f{
 let none=vec4f(0.0);
 let on=reflectionOnScreen(at,N);
 if(!on.shown){return none;}
 let S=on.S;
 let z=on.z;
 // Where the surface the hit lands on stood in the last image, and whether that image showed it there.
 let past=reflectionPast(worldAt(S.xy,z),S.xy,z);
 if(!past.valid){return none;}
 let weight=reflectionHitVignette(S.xy,past.pixel);
 if(!(weight>0.0)){return none;}
 // The hit's surface at the texel taken level: its slope is the march's alone (no plane is read for a scene hit), a share of a hundredth
 // holding a surface turned to within some three degrees of the ray its own across half a texel.
 let shown=reflectionPastShown(past,noise,reflectionView.light.y,vec2f(0.0));
 if(!shown.shown){return none;}
 reflectionMover=reflectionMovesAt(S.xy);
 return vec4f(reflectionLitAt(shown.texel),weight);
}`

/** The sky light's diffuse light at the normal N that leaks onto a hit whatever hides it (reflectionSkylightLeak, ReflectionView.leak, none by default). */
export const REFLECTION_SKYLIGHT_LEAK_WGSL = wgslBlock(
  'REFLECTION_SKYLIGHT_LEAK_WGSL',
  [SKY_DIFFUSE_READ_WGSL],
  `fn reflectionSkylightLeak(N:vec3f)->vec3f{
 let leak=reflectionView.leak.xyz*reflectionView.leak.w;
 if(all(leak<=vec3f(0.0))||!skyLit()){return vec3f(0.0);}
 return skyLightDiffuse(N)*leak;
}`,
)

/** What a hit shows (`reflectionSeenAt`), with the sky light leaking onto it (`reflectionSkylightLeak`) and the cone it is read with
 *  (`reflectionHitSpread`). */
const REFLECTION_RAY_SEEN_WGSL = `/** The point a ray's radiance is read from, the surface it leaves (reflectionSeenAt). */
var<private> reflectionOrigin:vec3f;
/** What a surface shows given the light radiance the cache gave it, fogged along the ray, and the lit image held (\`reflectionHeld\`),
 *  which the screen fogged already, blended by the lit image's weight — its vignette near the screen's border, none where it does not
 *  hold the point —, the leaking added to either: never a coin toss between the two, which left a field of dots near the border. */
fn reflectionSeenFrom(radiance:vec3f,held:vec4f,at:vec3f,N:vec3f)->vec3f{
 let leak=reflectionSkylightLeak(N);
 let cached=reflectionFogged(radiance+leak,reflectionOrigin,at-reflectionOrigin);
 return reflectionClampRay(mix(cached,held.rgb+leak,saturate(held.w)));
}
fn reflectionSeenAt(radiance:vec3f,at:vec3f,N:vec3f,coord:vec2u)->vec3f{
 return reflectionSeenFrom(radiance,reflectionHeld(at,N,reflectionEdgeNoise(coord)),at,N);
}
/** The light a surface no imprint lights is taken to give, its face N: what a surface of the average albedo (ReflectionView.leak.w, the one the
 *  leaking sky light is reflected by) reflects of the light every surface takes whatever hides it, the deferred lighting's own two terms — the
 *  environment's irradiance over π (\`environmentIrradiance\`, the law the deferred lighting and the imprints read) and the sky light's diffuse light
 *  where one shines. In a room no sky lights, an ambient or a sky over a ground lights it: a hit whose imprint is not there yet, or that the field
 *  holds and no imprint covers, shows that, never black. None only where neither lights the world. */
fn reflectionUncardedLight(N:vec3f)->vec3f{
 var light=environmentIrradiance(N)*INVERSE_PI;
 if(skyLit()){light+=skyLightDiffuse(N);}
 return light*reflectionView.leak.w;
}
/** What a surface no imprint lights shows, at at, its face N, for the pixel coord: the lit image where it holds the point, by its weight, the screen traced,
 *  whatever the setting of a hit's lit image; beside it its light taken (reflectionUncardedLight), seen as an imprint's is (reflectionSeenFrom). Never black where a sky or an environment lights the world. */
fn reflectionUncarded(at:vec3f,N:vec3f,coord:vec2u)->vec3f{
 var held=vec4f(0.0);
 if(reflectionDone(REFLECTION_SCREEN_TRACES)){held=reflectionLitHolds(at,N,reflectionEdgeNoise(coord));}
 return reflectionSeenFrom(reflectionUncardedLight(N),held,at,N);
}
fn reflectionHitSpread(cone:f32)->f32{
 // A cone at or past a right angle spreads over the whole hemisphere: its tangent is held at the greatest f32 angle below a
 // right angle (a footprint far wider than any page, the coarsest read), never let to wrap negative or to infinity.
 return tan(min(reflectionView.eyeSpread+cone,1.5707963));
}`

/**
 * WHAT A RAY BRINGS BACK, once it has found its surface: the radiance it carries, fogged along its length, and the lit
 * image where that agrees with the depth, held to the ceiling of a ray (`reflectionClampRay`, `field.ts`).
 *
 * `reflectionFogged`: a radiance `rgb` seen
 * through the height fog along `along`, the vector from the ray's origin `start` to what it lit — the sky's over the
 * longest of its length and `ReflectionView.light.w` —, where the settings turn it on and the scene's fog is a height
 * fog; the fog module's one law (`heightFogAlong`), read from the origin's height, its colour tinted by the fog's own cubemap along the ray where it has one and the sky light does not light the fog. `reflectionHeld`: the lit image
 * the view holds, in the units of a ray's radiance (the last image's exposure taken out), where a hit at `at`, its face turned to the ray `N`, agrees with it — the depth the image drew
 * there within `ReflectionView.light.y` of its own, its face looking at the eye within the cosine `light.z` — and, as a
 * weight, the vignette (`screenEdgeVignette`) of the hit in this image and in the last, the smaller of the two (`reflectionHitVignette`): the share of the hit's light it gives; zero
 * elsewhere. `reflectionEdgeNoise`: the interleaved gradient noise of the pixel `coord` at the frame index modulo eight, which dithers the depth a hit is told shown by, a half on a layer that does not accumulate its rays. `reflectionSkylightLeak`: the sky light's diffuse light at the normal `N` of what a ray reaches — the zero vector for a ray
 * that reaches the sky, whose zero normal gives the cube's constant term — that leaks onto it whatever hides it (`ReflectionView.leak`, none by default). `reflectionSeenAt` (`reflectionSeenFrom` where the caller holds the lit image already, as the scene stage does to mark the hits to light again): what a surface
 * the march met shows — the light the surface atlas's final lighting gives it at `at`, its face `N`, and the leaking, fogged along the
 * ray from the surface it left (`reflectionOrigin`) — blended with the lit image where it agrees (`reflectionHeld`) by its weight,
 * which the screen already fogged and is not fogged again; the leaking is added to either, and the sum held to the ceiling of a ray. `reflectionUncarded`: what a surface no imprint lights
 * shows, never black where a sky or an environment lights the world — the lit image where it holds the point, whatever the setting of a hit's
 * lit image, else the light every surface takes whatever hides it at its face, the environment's irradiance over π (an ambient, a sky over a
 * ground: `directLights.environment`) and the sky light's diffuse light, reflected by the average albedo (`reflectionUncardedLight`, the
 * leaking's albedo), seen as an imprint's light is: the cheapest light the trace already binds that follows the surface's face, where the imprint-less
 * hit was black, a hole in the reflection of every mesh no imprint covers there — in a room no sky lights, every one. The lit image is read where the surface the hit lands
 * on stood in the last image (`reflectionPast`, `past.ts`), and only where the depth the last image kept there is the depth that surface is
 * expected at, within `light.y` of it — there, or at the nearest pixel beside it that does (`reflectionPastShown`). `reflectionHitSpread`: the tangent of the half angle of the cone a hit is read with, the
 * pixel's angle at the eye (none under an orthographic projection) and the ray's cone angle `cone`, in radians. `stored`: how the depth the last image kept is
 * bound (`reflectionPastWgsl`).
 */
export const reflectionRayLightWgsl = (group: number, stored = false) =>
  wgslBlock(
    `reflectionRayLightWgsl(${group},${stored})`,
    [
      reflectionBindingsWgsl(group),
      hizDepthWgsl(group, REFLECTION_DEPTH_BINDING),
      REFLECTION_CONSTANTS_WGSL,
      screenEdgeVignette,
      REFLECTION_CLAMP_WGSL,
      REFLECTION_LINEAR_DEPTH_WGSL,
      makeFinite3,
      reflectionPastWgsl(group, stored),
      REFLECTION_SKYLIGHT_LEAK_WGSL,
      INVERSE_PI,
      ENVIRONMENT_IRRADIANCE_WGSL,
      clipToFramebuffer,
      interleavedGradientNoise,
      // The sky light that lights the fog is read on the cube the reflection group already binds (`skyLightReadWgsl`); the fog's own cubemap, which tints it while the sky
      // light does not light it, is the trace's group 0 (`REFLECTION_TRACE_BINDINGS.fogCubemap`).
      reflectionFogWgsl(REFLECTION_TRACE_BINDINGS.fogCubemap, REFLECTION_TRACE_BINDINGS.fogSampler),
    ],
    [REFLECTION_RAY_HELD_WGSL, REFLECTION_RAY_SEEN_WGSL].join('\n'),
  )
