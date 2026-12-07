import { wgslBlock, wgslFn } from '../../../../math/src/wgsl/decl.ts'
import { VIEW_PRE_EXPOSED_WGSL } from '../../post/exposure/preWgsl.ts'
import { slabPerspective } from '../../../../math/src/wgsl/projection.ts'
import {
  weightedTonemap,
  weightedUntonemap,
  youngRadius,
  youngShare,
  youngTaps,
} from '../../../../math/src/wgsl/youngHistory.ts'
import { surfaceReflects } from '../../materials/surface/surfaceModel.ts'
import { PHYSICAL_SURFACE_FLAG } from '../../materials/surface/physicalLobes.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { BILATERAL_ENTRIES } from './bilateralEntries.ts'
import { FRONT_TRACED_FORMAT } from '../../lighting/reflections/frontLayer.ts'
import { FRONT_PACK_WGSL } from '../../lighting/reflections/frontPackWgsl.ts'
import {
  REFLECTION_TILES_WGSL,
  REFLECTION_TRACE_BINDINGS as B,
} from '../../lighting/reflections/trace/traceBindings.ts'
import { REFLECTING_PIXEL_WGSL } from '../../lighting/reflections/surfacesWgsl.ts'
import {
  REFLECTION_RESOLVE_WGSL,
  REFLECTION_REUSE_WGSL,
} from '../../lighting/reflections/resolveWgsl.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from '../../lighting/reflections/texelWgsl.ts'
import {
  REFLECTION_PROBES_LEFT_WGSL,
  reflectionEnvironmentLobesWgsl,
} from '../../lighting/reflections/weight.ts'
import { REFLECTION_GROUP, reflectionBindingsWgsl } from '../../lighting/rays/view/viewLayout.ts'
import { HIT_LIGHT_WGSL } from '../../lighting/rays/hit/constants.ts'
import { REFLECTION_NEIGHBOUR_EDGE_WGSL } from './neighbourEdgeWgsl.ts'

/**
 * THE YOUNG HISTORY'S LAW of a last filter, the reflections' (\`bilateralTop\`) and the traced translucency's
 * (\`translucency/denoiseWgsl.ts\`), on the engine's one law of a young history's filter (\`youngHistory.ts\`):
 * - \`reflectionYoungShare\`: how young a history of \`frames\` images is against \`law\`, the images the accumulation lets it hold
 *   (\`reflectionHistoryLaw\` of the roughness its lobe is traced with, the one the accumulation reads; at least the setting's
 *   disocclusion frames): one at none, falling as it fills, none once it holds them (\`youngShare\`) — none where the setting is zero
 *   or the law holds a single image. A \`noisy\` pixel keeps it; a quiet one only where its neighbours, weighed by the share's square
 *   over the young taps, weigh at least as much as the noise its own mean still carries, one over √(images + 1) of its samples':
 *   taps · share² · √(frames + 1) ≥ 1 — a settled history the clamp shortened by an image or two (10.6 of 12: 4 · 0.117² · 3.4 = 0.19)
 *   is no young one, its filter would move it by a few hundredths at the price of its taps;
 * - \`reflectionFilterRadius\`: the radius in pixels, the lobe's term \`lobe\` or, while the history is young, the young reach
 *   \`radius / √(frames + 1)\` (\`youngRadius\`, \`radius\` the setting's) if wider, held to the setting's; none where the pixel's
 *   answer is \`exact\` — a true mirror's one ray whose light carries no noise of its own: the trace's answer is then the mirror's image,
 *   no lobe to sample, no noise to spread, and a filter would only soften it;
 * - \`reflectionFilterTaps\`: the neighbours read, the setting's, and while young twice as many over the images held plus one, never
 *   fewer than the setting's (\`youngTaps\`).
 */
export const REFLECTION_YOUNG_FILTER_WGSL = wgslBlock(
  'REFLECTION_YOUNG_FILTER_WGSL',
  [
    reflectionBindingsWgsl(REFLECTION_GROUP),
    REFLECTION_TEXEL_WGSL,
    youngShare,
    youngRadius,
    youngTaps,
  ],
  `fn reflectionFilterTaps(share:f32,frames:f32)->u32{
 let least=reflectionView.taps.y;
 return select(least,youngTaps(f32(2u*least),f32(least),frames),share>0.0);
}
fn reflectionYoungShare(frames:f32,law:f32,noisy:bool)->f32{
 if(!(u32(law)>1u&&reflectionView.spread.w>0.0)){return 0.0;}
 let share=youngShare(frames,max(reflectionView.spread.w,law));
 let weighs=f32(reflectionFilterTaps(share,frames))*share*share*sqrt(frames+1.0)>=1.0;
 return select(0.0,share,noisy||weighs);
}
fn reflectionFilterRadius(lobe:f32,exact:bool,share:f32,frames:f32)->f32{
 if(exact){return 0.0;}
 return min(max(lobe,select(0.0,youngRadius(reflectionView.spread.y,frames),share>0.0)),reflectionView.spread.y);
}`,
)

/** Whether the hit shading draws a share of its light from the image's noise (`bilateralHitNoisy`): where the module lights its hits
 *  (`BILATERAL_HIT_NOISY_LIT`, the trace's lit modules), it runs and casts its shadow rays to points of the sources the noise draws (soft
 *  shadows, `rtSample`) or sends its paths on past a first bounce along normals the noise draws — a true mirror's one ray then carries
 *  per-image noise: its answer is not exact; in a module whose hits the imprints light, never (the default, which the lit one replaces): the
 *  module holds no word of the hit shading it does not run. */
const BILATERAL_HIT_NOISY = wgslFn(
  'bilateralHitNoisy',
  [],
  'fn bilateralHitNoisy()->bool{return false;}',
  {
    weak: true,
  },
)
export const BILATERAL_HIT_NOISY_LIT = wgslFn(
  'bilateralHitNoisy',
  [HIT_LIGHT_WGSL],
  'fn bilateralHitNoisy()->bool{return hitLightOn()&&(hitLightShadowMode()==2u||hitLightBounces()>1u);}',
)

/**
 * THE LAST PASS, a thread a pixel, over each of two lists the classification writes (`tiles.ts`): the
 * resolve tiles (`bilateralOpaque`, `bilateralFront`) and the clear ones (`clearOpaque`, `clearFront`),
 * whose kernel first empties the resolved pixel and the history, before any resolve reads them — the
 * constants alone there, and none where the tile already holds them empty (`REFLECTION_EMPTY_TILES_WGSL`). A pixel whose lobe traces nothing reflects
 * the environment through its lobes (`bilateralField`), at every pixel: a rough lobe's reflection is
 * so blurred that a smooth one answers it, the same every image — no history, no filter.
 * The opaque surface leaves the environment (`reflectionEnvironment`, the sky light's cube) through its base lobe alone, the one rough light both of its lobes share, to the opaque resolve, which samples it where it blends
 * the rest of each lobe with the view probes' (`resolvedIndirect`, `REFLECTION_PROBES_LEFT`);
 * the front's, which the forward fragments read as it is, the environment through its base lobe for the rest of both lobes.
 *
 * A pixel no ray answers reflects as one with no history, whatever history it hands on at rest (`temporalHeld`).
 * A pixel with a history (`bilateralIn`, this image's accumulation, a texel a pixel) reads its own, and
 * where it is young or still noisy, the spatial filter, on the young history's law (`REFLECTION_YOUNG_FILTER_WGSL`): its share young,
 * one at no image, falling as its history fills, none once it holds the images the accumulation's law holds for the roughness its lobe
 * is traced with (`reflectionHistoryLaw`), a quiet pixel's only while its neighbours outweigh its own mean's noise (`reflectionYoungShare`); its spread, the
 * standard deviation of its luminance the history's second moment gives (`historyMoment`), as a history of the setting's images carries
 * it — one settled past them at rest (`temporalRestImages`) over √(images / setting) less: its mean, not its samples, is shown. It filters where that spread passes half its
 * luminance (at least 0.1) — a converged pixel whose rays still meet the sky one image and a building the next — or while young, over
 * a radius of a pixel or more (`bilateralRadius`): the footprint on the screen of the lobe it traces, the hit's distance times the
 * tangent of the lobe's half angle over the size of a pixel where the reflection seems to lie (`bilateralFootprint`), or, while young,
 * the filter's radius over √(images + 1) if wider, held to the filter's radius — so a young pixel is never shown raw, the reach
 * narrowing as its history fills and gone once it holds its images, a settled pixel whose lobe spans under a pixel keeps its own —,
 * none for a true mirror (a roughness of zero) whose hit's light carries no noise of the image (`bilateralHitNoisy`), its one ray its reflection; the filter's taps, twice as many over the images plus
 * one while young, never fewer than the setting's (`reflectionFilterTaps`), inside the view (a neighbour is the pixel plus the tap's
 * offset and a half, cut to a whole number toward zero). Each neighbour is weighed by its edge (`edgeWeight`): 2 to the minus the depth
 * weight scale times the square of its distance from the pixel's plane over the pixel's depth, times the square of one minus the angle
 * between the two normals over the half angle of the pixel's lobe (the angle whose tangent is three times the square of its roughness,
 * plus 0.01 radian, four times as wide as the history is young, held between 0.01 radian and a right angle), the angle read to within
 * 0.009 radian (`fastAcos`); by its luminance against the pixel's, exp2(−|L − Lₙ| / spread), which goes to one as the history is
 * young; and, for a quiet pixel, by the square of its share young, so the neighbours fade out as its own images grow. The samples are
 * tonemapped once more by the share, L / (1 + share · L) (`weightedTonemap`), to keep one firefly of a new pixel from its neighbours,
 * and the mean is turned back.
 * A converged, quiet pixel keeps its own, reading nothing more. The same rule for every pixel, in the denoiser's space
 * (`reflectionDenoised`).
 *
 * What the history holds is the ray of the lobe the pixel traces (`reflectingPixelAt`'s top): under a clear coat,
 * the coat's. A coated pixel's layers are answered apart (`bilateralShares`): its coat is the ray whole, whatever the coat's roughness, and the base lobe
 * under it the rough light alone, the environment, or for the opaque surface the view probes, whatever the base lobe's roughness; a bare lobe answers the share its roughness gives it.
 *
 * It writes the surface's answer: the opaque one the ray's answer and the environment, before any weight, into the
 * reflection target the resolve reads, which blends the rest of the base lobe with the view probes' and weighs the whole on the pixel's own
 * reflectance, normal, roughness and lobes (`reflectionShare`) — a surface's texture detail is the pixel's; the front one writes the blend where the forward fragments read it,
 * one load (`forwardTrace`). A pixel that does not reflect writes nothing, and nothing reads it.
 */
export const REFLECTION_BILATERAL_WGSL = wgslBlock(
  'REFLECTION_BILATERAL_WGSL',
  [
    REFLECTION_TILES_WGSL,
    REFLECTING_PIXEL_WGSL,
    REFLECTION_TEXEL_WGSL,
    REFLECTION_REUSE_WGSL,
    slabPerspective,
    REFLECTION_YOUNG_FILTER_WGSL,
    BILATERAL_HIT_NOISY,
    weightedTonemap,
    weightedUntonemap,
    REFLECTION_NEIGHBOUR_EDGE_WGSL,
    // The resolved pixels and the history, as the resolve and the accumulation declare them.
    REFLECTION_RESOLVE_WGSL,
    REFLECTION_TEMPORAL_WGSL,
    reflectionEnvironmentLobesWgsl(true),
    FRONT_PACK_WGSL,
    VIEW_PRE_EXPOSED_WGSL,
    surfaceReflects,
    REFLECTION_PROBES_LEFT_WGSL,
  ],
  `@group(0) @binding(${B.bilateralIn}) var bilateralIn:texture_2d<u32>;
@group(0) @binding(${B.target}) var reflectionOut:texture_storage_2d_array<${HDR_FORMAT},write>;
@group(0) @binding(${B.frontTarget}) var frontOut:texture_storage_2d<${FRONT_TRACED_FORMAT},write>;
/** The footprint on the screen, in pixels, of the lobe the pixel \`own\` at \`coord\` traces, \`depth\` its linear depth, at the hit's distance (the
 *  resolved pixel's, \`temporalIn\`, \`hit\` where it was read already, negative where not: \`reflectionLobeFootprint\`). Under a perspective it stays
 *  under the lobe's tangent over a pixel's size at a unit depth whatever the hit: a lobe narrower than that reads no hit, its footprint none. */
fn bilateralFootprint(coord:vec2i,own:ReflectingPixel,depth:f32,hit:f32)->f32{
 if(slabPerspective(reflectionView.slab)&&reflectionLobeTangent(own.top)<reflectionView.slab.x){return 0.0;}
 if(hit<0.0){return reflectionLobeFootprint(own.top,depth,freshHit(textureLoad(temporalIn,coord,0).xy));}
 return reflectionLobeFootprint(own.top,depth,hit);
}
/** How young the history of \`frames\` images of the pixel at \`coord\`, of roughness \`rough\`, is (x, \`reflectionYoungShare\`): by the law of a pixel that holds its own ray
 *  (\`reflectionHistoryLaw\`) where the surface traces a ray a pixel or the resolved pixel's light is its own ray's (\`resolvedOwn\`), else by a block's. The resolved pixel is read only
 *  where the block's law finds the history young — the other law is never the longer —, its hit handed on to the filter's footprint (y, \`bilateralFootprint\`; negative where not read). */
fn bilateralShare(coord:vec2i,rough:f32,frames:f32,noisy:bool)->vec2f{
 let full=all(reflectionBlock()==vec2u(1u));
 var share=reflectionYoungShare(frames,reflectionHistoryLaw(rough,full),noisy);
 if(full||!(share>0.0)){return vec2f(share,-1.0);}
 let resolved=textureLoad(temporalIn,coord,0).xy;
 if(resolvedOwn(resolved)){share=reflectionYoungShare(frames,reflectionHistoryLaw(rough,true),noisy);}
 return vec2f(share,freshHit(resolved));
}
/** The radius in pixels of the filter of the pixel \`own\` at \`coord\`, \`depth\` its linear depth, its history \`frames\` images long and \`share\`
 *  young (\`reflectionYoungShare\`), \`hit\` its resolved hit where read (\`bilateralShare\`): its lobe's footprint (\`bilateralFootprint\`) by the one
 *  rule of a last filter's radius (\`reflectionFilterRadius\`); a mirror's footprint is not read, its radius none where its hit's light carries no
 *  noise (\`bilateralHitNoisy\`), the young reach while young where it does. */
fn bilateralRadius(coord:vec2i,own:ReflectingPixel,depth:f32,share:f32,frames:f32,hit:f32)->f32{
 var lobe=0.0;
 if(own.top>0.0){lobe=bilateralFootprint(coord,own,depth,hit);}
 return reflectionFilterRadius(lobe,!(own.top>0.0)&&!bilateralHitNoisy(),share,frames);
}
/** What the lobe the pixel \`own\` at \`coord\` of the surface \`layer\` traces reflects of its history \`held\`, and, while that is young or noisy, of its neighbours' (the spatial filter). */
fn bilateralTop(coord:vec2i,own:ReflectingPixel,held:vec4u,layer:u32)->vec3f{
 let frames=historyCount(held);
 let mine=reflectionDenoised(texelRadiance(held.xy));
 let lum=luminance(mine);
 let deviation=sqrt(max(historyMoment(held)-lum*lum,0.0));
 // Noisy: its samples' spread past half its light, as a history of the setting's images carries it; one settled past them at rest
 // (\`temporalPixel\`) carries it over √(images / setting) less — its mean, not its samples, is what is shown.
 let noisy=deviation*sqrt(min(1.0,reflectionView.denoise.x/max(frames,1.0)))/max(lum,0.1)>0.5;
 // How young the history is against the images the accumulation lets it hold: one at none, nothing once it holds them; the resolved hit, where read.
 let law=bilateralShare(coord,own.top,frames,noisy);
 let share=law.x;
 let young=share>0.0;
 // A converged, quiet pixel keeps its own before any more is read; a pixel whose radius stays under a pixel keeps it too.
 if(!(reflectionDone(REFLECTION_BILATERAL)&&(noisy||young))){return texelRadiance(held.xy);}
 // The pixel's point, its depth read here, where a filter may run: the opaque surface's last pass reads none before (\`reflectingSurfaceAt\`).
 let P=surfacePointAt(layer,coord);
 let depth=surfaceLinearDepth(P);
 let radius=bilateralRadius(coord,own,depth,share,frames,law.y);
 if(!(radius>=1.0)){return texelRadiance(held.xy);}
 let taps=reflectionFilterTaps(share,frames);
 // The lobe's half angle, a normal weighs nothing past it: widened four times as the history is young.
 let halfAngle=reflectionLobeHalfAngle(own.top,share);
 // A quiet young pixel's neighbours weigh the square of its share, fading out as its own images grow; a noisy one's, whole.
 let reach=select(share*share,1.0,noisy);
 let size=vec2i(reflectionViewport());
 // A 2 × 2 seed, the same taps for the four pixels of a block, so their reads stay coherent.
 let seed=reflectionReuseSeed(coord%vec2i(2));
 var sum=weightedTonemap(mine,share);
 var total=1.0;
 for(var k=0u;k<taps;k++){
  let tap=vec2i(vec2f(coord)+radius*reflectionReuseTap(k,taps,seed)+vec2f(0.5));
  if(any(tap<vec2i(0))||any(tap>=size)){continue;}
  let n=textureLoad(bilateralIn,tap,0);
  if(!historyValid(n)){continue;}
  // Its edge on the pixel's surface (\`reflectionNeighbourEdge\`): depth and normal, the neighbour's distance from the pixel's plane over
  // the pixel's depth and the angle between the two normals over the lobe's half angle; none where it holds no surface's normal — the
  // front surface absent there this image, its history handed on for the next image (\`temporalHeld\`), its depth none. A neighbour that
  // weighs nothing is read no further: it added nothing.
  let edge=reflectionNeighbourEdge(tap,layer,P,own.N,depth,halfAngle);
  if(!(edge>0.0)){continue;}
  let theirs=reflectionDenoised(texelRadiance(n.xy));
  // Luminance weight: a neighbour as far from the pixel as its own spread weighs half, whole as the history is young, where the
  // history's spread says nothing yet.
  let near=mix(exp2(-abs(lum-luminance(theirs))/max(deviation,0.001)),1.0,share);
  let w=edge*near*reach;
  sum+=w*weightedTonemap(theirs,share);
  total+=w;
 }
 return reflectionLinear(weightedUntonemap(sum/total,share));
}
/** The pixel \`coord\` of flags \`flags\` of the opaque surface as its last pass reads it before it filters (\`bilateralOpaque\`):
 *  \`reflectingPixelAt\`'s normal, roughness, lobe and flags, and of the lobes' state what its shares and its write read (\`hasCoat\`: on where
 *  the flags carry lobes, the coat's weight, \`packedCoat\` — as \`lobesAt\` sets them, a cloth's texel holding no coat), nothing else
 *  decoded and no depth read: its point and view none, read where a filter runs (\`bilateralTop\`). */
fn reflectingSurfaceAt(coord:vec2i,flags:u32)->ReflectingPixel{
 let normal=surfaceNormalAt(coord);
 let w=surfaceLobeWordsAt(coord,flags);
 lobes.on=(flags&${PHYSICAL_SURFACE_FLAG}u)!=0u;
 lobes.coat=packedCoat(w).x;
 let raw=surfaceTopOf(w,normal);
 return ReflectingPixel(vec3f(0.0),normalize(normal.xyz),vec3f(0.0),normal.a,raw.xyz,reflectionSmoothed(raw.w),0.0,flags);
}
/** What a pixel reflects, for the last pass: the ray its lobe traces, denoised (\`ray\`); the environment through its base lobe (\`field\`), the
 *  rough light of both its lobes; and the share of each lobe the ray answers (\`share\`, the base's and the coat's: a bare lobe's \`reflectionTraceShare\` of its roughness, the
 *  fade to the lobe's rough light; a coated pixel's coat whole and its base lobe none), the environment answering the rest. */
struct BilateralSeen{ray:vec3f,field:vec3f,share:vec2f,}
/** Whether this pixel's opaque answer left its base lobe's rough light to the opaque resolve. */
var<private> bilateralProbesLeft:bool=false;
/** What the front surface's lobes reflect of the environment alone: the radiance around the scene through its base lobe, the rough light of both its lobes
 *  (the opaque surface's is sampled by the resolve, which lays it over the view probes'). */
fn bilateralEnvironment(own:ReflectingPixel,layer:u32)->vec3f{
 if(layer==1u){return reflectionEnvironmentOf(own.N,own.V,own.rough).base;}
 return vec3f(0.0);
}
/** The shares of \`own\`'s lobes a ray answers: a bare pixel's base lobe, by its roughness; a pixel that carries a clear coat has the ray answer its coat whole and
 *  its base lobe, under the coat, not at all, the rough light being the base lobe's alone. */
fn bilateralShares(own:ReflectingPixel)->vec2f{
 if(lobes.on&&lobes.coat>0.0){return vec2f(0.0,1.0);}
 return vec2f(reflectionTraceShare(lobeAlpha(reflectionSmoothed(own.rough)),own.flags),0.0);
}
/** What the pixel \`own\` of the surface \`layer\` reflects of the environment alone, no ray answering it: its lobes' rough light is, for the opaque
 *  surface, the view probes' the opaque resolve reads (\`REFLECTION_PROBES_LEFT\`); for the front one, which the forward fragments read as it is,
 *  the environment. */
fn bilateralField(own:ReflectingPixel,layer:u32)->BilateralSeen{
 if(layer==0u){bilateralProbesLeft=true;}
 return BilateralSeen(vec3f(0.0),bilateralEnvironment(own,layer),vec2f(0.0));
}
/** What the pixel \`own\` at \`coord\` reflects: the ray its lobe traces from its history where it holds one, with the environment and the
 *  shares; the environment alone where it does not. */
fn bilateralSeen(coord:vec2i,own:ReflectingPixel,layer:u32)->BilateralSeen{
 let held=textureLoad(bilateralIn,coord,0);
 if(!historyValid(held)){return bilateralField(own,layer);}
 let share=bilateralShares(own);
 // A pixel no ray answers this image, whose history was handed on at rest for the next image that traces (\`temporalHeld\`), reflects as one with none.
 if(!(share.x>0.0||share.y>0.0)){return bilateralField(own,layer);}
 // The environment is read only where something reads it: the share of a lobe the ray leaves to it, for the forward fragments (the opaque resolve samples its own);
 // a bare pixel a ray answers whole needs none.
 var field=vec3f(0.0);
 if(layer==1u&&(share.x<1.0||share.y<1.0)){field=bilateralEnvironment(own,layer);}
 return BilateralSeen(bilateralTop(coord,own,held,layer),field,share);
}
/** What each lobe reflects, the ray's share of it and the environment's through the base lobe for the rest: share · ray + (1 − share) · environment. */
fn bilateralBlended(seen:BilateralSeen)->Reflected{
 return Reflected(mix(seen.field,seen.ray,seen.share.x),mix(seen.field,seen.ray,seen.share.y));
}
${BILATERAL_ENTRIES}`,
)
